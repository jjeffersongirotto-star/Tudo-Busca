"""Servidor do Buscador de Cupons e Notebooks.

GET  /              página (cupons-dell.html)
GET  /api/dados     dados atuais (JSON)
POST /api/atualizar?categoria=computadores|games  coleta nova só da categoria do card escolhido
                    (sem categoria = todas; uma coleta por vez, as outras esperam na fila; 5 min mínimos por categoria)
GET  /api/status?categoria=…  andamento da coleta dessa categoria (+ resumo de todas em "categorias")
GET  /api/versao    versão da página no servidor e do app (Android/Windows) mais novo publicado no GitHub
GET  /baixar        baixa a página (com dados embutidos) para usar como arquivo
"""
import asyncio
import ctypes
import gc
import json
import logging
import os
import re
import time
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

import httpx

import versao as versao_app
import keepalive
from coleta import orquestrador
from coleta.banco import Banco

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
logging.getLogger('httpx').setLevel(logging.WARNING)
log = logging.getLogger('servidor')

RAIZ = Path(__file__).resolve().parent.parent
REPO = 'jjeffersongirotto-star/Tudo-Busca'
SEMENTE = RAIZ / 'dados' / 'dados.json'
PASTA = Path(os.environ.get('PASTA_DADOS', '/tmp/tudo-busca'))
ATUAL = PASTA / 'dados.json'
PAGINA = RAIZ / 'cupons-dell.html'
BANCO = Banco(PASTA / 'banco.json', semente=RAIZ / 'dados' / 'banco.json')
INTERVALO_MIN = int(os.environ.get('INTERVALO_MIN_SEGUNDOS', '300'))

app = FastAPI(title='Tudo-Busca', docs_url=None, redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['GET', 'POST'], allow_headers=['*'])

CATEGORIAS = orquestrador.CATEGORIAS
estados = {c: {'estado': 'parado', 'inicio': None, 'fim': None, 'fontes': {}, 'resumo': None, 'erro': None} for c in CATEGORIAS}
_trava = asyncio.Lock()   # uma coleta por vez (todas gravam o mesmo arquivo); as outras esperam na fila


def _cat(c):
    return c if c in CATEGORIAS else 'todas'


def carregar():
    for p in (ATUAL, SEMENTE):
        try:
            return json.loads(p.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
    raise RuntimeError('sem dados')


def salvar(d):
    PASTA.mkdir(parents=True, exist_ok=True)
    tmp = ATUAL.with_suffix('.tmp')
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
    tmp.replace(ATUAL)


# ---- Coleta agendada no GitHub (ramo dados-coleta): o servidor puxa ao ligar e antes de cada ⟳ ----
COLETA_GITHUB = f'https://raw.githubusercontent.com/{REPO}/dados-coleta'
_sinc = {'em': 0.0}


def _quando(d):
    try:
        return datetime.fromisoformat(str((d or {}).get('ultimaAtualizacao') or ''))
    except ValueError:
        return None


async def sincronizar_github(forcar=False):
    """Se a coleta agendada do GitHub for mais nova que os dados do servidor, passa a usá-la (é dela que vêm KaBuM! e
    Amazon, que recusam o Render); o banco de dados do GitHub é juntado ao do servidor. No máximo a cada 10 min.
    Quem chama precisa estar com a _trava: a sincronização grava BANCO e dados.json, como a coleta."""
    if not forcar and time.time() - _sinc['em'] < 600:
        return
    try:
        async with httpx.AsyncClient(timeout=20, headers={'User-Agent': 'tudo-busca'}) as c:
            t = f'?t={int(time.time() // 300)}'
            rd, rb = await asyncio.gather(c.get(f'{COLETA_GITHUB}/dados.json{t}'), c.get(f'{COLETA_GITHUB}/banco.json{t}'))
        # ler e juntar ~12 MB de JSON é trabalho pesado: fica numa thread, para o servidor seguir respondendo
        await asyncio.to_thread(_adotar_github, rd, rb)
        _sinc['em'] = time.time()   # só conta como feita se deu certo: se falhou, a próxima coleta tenta de novo
    except Exception as e:  # sem GitHub, segue com o que tem
        log.warning('sincronização com a coleta do GitHub falhou: %s', e)
    finally:
        liberar_memoria()


async def sincronizar_ao_ligar():
    """Sincronização de quando o servidor liga. Fica na mesma fila (_trava) das coletas: uma coleta disparada logo ao acordar
    (keepalive ou ⟳) espera ela terminar e parte dos dados e do banco já trazidos do GitHub, em vez de rodar junto e
    gravar por cima (antes as duas mexiam no BANCO e no dados.json ao mesmo tempo, em threads diferentes)."""
    async with _trava:
        # uma coleta que pegou a trava antes já sincronizou há pouco: não baixa e junta os ~12 MB de novo
        if time.time() - _sinc['em'] < 600:
            log.info('sincronização ao ligar pulada: já feita há %.0f s', time.time() - _sinc['em'])
            return
        await sincronizar_github(forcar=True)


def _adotar_github(rd, rb):
    if rb.status_code == 200:
        n = BANCO.mesclar(rb.json())
        if n:
            BANCO.salvar()
        log.info('banco do GitHub juntado: %d produtos novos/atualizados (%s)', n, BANCO.resumo())
    if rd.status_code != 200:
        log.info('coleta do GitHub ainda não publicada (HTTP %s)', rd.status_code)
        return
    gh = rd.json()
    try:
        atual = carregar()
    except RuntimeError:
        atual = None
    qg, qa = _quando(gh), _quando(atual)
    if gh.get('produtos') and qg and (qa is None or qg > qa):
        salvar(gh)
        log.info('dados da coleta do GitHub adotados (%s; os do servidor eram de %s)', qg, qa)


def liberar_memoria():
    """Devolve ao sistema a memória que sobrou de uma coleta (o Python guarda para reusar; no Render gratuito o limite
    é 512 MB e o que fica guardado soma com a próxima coleta)."""
    gc.collect()
    try:
        ctypes.CDLL('libc.so.6').malloc_trim(0)
    except (OSError, AttributeError):
        pass


def _coletar_em_thread(categoria, estado):
    """A coleta roda numa thread com o próprio loop: o processamento (milhares de produtos, páginas de vários MB) não
    trava o loop principal, que continua respondendo ao /healthz do Render (sem resposta em 5 s o Render reinicia)."""
    novo, resumo = asyncio.run(orquestrador.executar(carregar(), estado, banco=BANCO, categoria=categoria))
    salvar(novo)
    BANCO.salvar()
    return resumo


async def coletar(categoria='todas'):
    estado = estados[categoria]
    estado.update(estado='rodando', fila=_trava.locked(), inicio=time.time(), fim=None, resumo=None, erro=None, fontes={})
    async with _trava:
        estado.update(fila=False, inicio=time.time())
        await sincronizar_github()  # parte da coleta agendada mais recente (KaBuM!/Amazon vêm dela)
        try:
            resumo = await asyncio.to_thread(_coletar_em_thread, categoria, estado)
            estado.update(estado='concluido', resumo={k: v for k, v in resumo.items() if k != 'idsNovos'})
            log.info('coleta (%s) concluída: %s', categoria, {k: v for k, v in resumo.items() if k not in ('fontes', 'idsNovos')})
        except Exception as e:
            log.exception('coleta (%s) falhou', categoria)
            estado.update(estado='erro', erro=str(e)[:300])
        finally:
            estado['fim'] = time.time()
            liberar_memoria()


def _status(categoria='todas'):
    e = estados[categoria]
    s = {k: e.get(k) for k in ('estado', 'inicio', 'fim', 'fontes', 'resumo', 'erro', 'fila')}
    s['fontes'] = dict(s['fontes'] or {})   # cópia: a coleta roda em outra thread e pode acrescentar fontes enquanto isso
    s['categoria'] = categoria
    s['agora'] = time.time()
    s['categorias'] = {c: {'estado': v['estado'], 'fim': v['fim']} for c, v in estados.items()}
    return s


@app.get('/')
def pagina():
    return FileResponse(PAGINA, media_type='text/html; charset=utf-8', headers={'Cache-Control': 'no-cache'})


WEB = RAIZ / 'web'


@app.get('/manifest.webmanifest')
def manifesto():
    return FileResponse(WEB / 'manifest.webmanifest', media_type='application/manifest+json')


@app.get('/sw.js')
def service_worker():
    return FileResponse(WEB / 'sw.js', media_type='application/javascript', headers={'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/'})


@app.get('/icones/{nome}')
def icone(nome: str):
    arq = (WEB / 'icones' / nome).resolve()
    if arq.parent != (WEB / 'icones').resolve() or not arq.exists() or arq.suffix != '.png':
        return JSONResponse({'erro': 'não encontrado'}, status_code=404)
    return FileResponse(arq, media_type='image/png', headers={'Cache-Control': 'public, max-age=604800'})


NOVO = RAIZ / 'web-novo'   # app novo (Expo, exportado por `npm run export:web` em app/)
_TIPOS = {'.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html; charset=utf-8',
          '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'}


def _versao_novo():
    try:
        return json.loads((NOVO / 'versao.json').read_text(encoding='utf-8')).get('versao')
    except (OSError, ValueError):
        return None


@app.get('/novo')
@app.get('/novo/{caminho:path}')
def app_novo(caminho: str = ''):
    """App novo na web: arquivos do build; qualquer outra rota cai no index.html (o expo-router resolve no navegador)."""
    raiz = NOVO.resolve()
    if caminho:
        arq = (NOVO / caminho).resolve()
        if arq.is_relative_to(raiz) and arq.is_file():
            fixo = '/_expo/static/' in '/' + caminho or caminho.startswith('assets/')   # nomes com hash: podem ficar em cache
            return FileResponse(arq, media_type=_TIPOS.get(arq.suffix.lower()),
                                headers={'Cache-Control': 'public, max-age=31536000, immutable' if fixo else 'no-cache'})
    indice = NOVO / 'index.html'
    if not indice.exists():
        return JSONResponse({'erro': 'app novo ainda não publicado'}, status_code=404)
    return FileResponse(indice, media_type='text/html; charset=utf-8', headers={'Cache-Control': 'no-cache'})


RELEASES = f'https://github.com/{REPO}/releases/latest'
_release = {'em': 0.0, 'dados': None}


async def _app_mais_novo():
    """Último Release dos apps no GitHub (guardado por 15 min; sem resposta, devolve o último conhecido ou None)."""
    if _release['dados'] is not None and time.time() - _release['em'] < 900:
        return _release['dados']
    try:
        tag, pagina = await _tag_latest_sem_api()
        j = {'html_url': pagina}
        if not tag:  # plano B: API (limite de 60 consultas/hora por endereço)
            async with httpx.AsyncClient(timeout=8, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'tudo-busca'}) as c:
                r = await c.get(f'https://api.github.com/repos/{REPO}/releases/latest')
                r.raise_for_status()
                j = r.json()
            tag = j.get('tag_name', '')
        _release.update(em=time.time(), dados={
            'versao': tag.split('-v', 1)[-1] if '-v' in tag else tag.lstrip('v'), 'tag': tag, 'pagina': j.get('html_url') or RELEASES,
            'android': f'{RELEASES}/download/Tudo-Busca-Android.apk', 'windows': f'{RELEASES}/download/Tudo-Busca-Instalador-Windows.exe'})
    except Exception as e:  # GitHub fora do ar ou limite de acessos: a busca segue normalmente
        log.warning('release do GitHub indisponível: %s', e)
        _release['em'] = time.time() - 600   # tenta de novo em ~5 min
    return _release['dados']


async def _tag_latest_sem_api():
    """Tag do Release "latest" pelo redirecionamento de github.com/.../releases/latest (não conta no limite da API)."""
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=False, headers={'User-Agent': 'tudo-busca'}) as c:
            r = await c.get(RELEASES)
        destino = r.headers.get('location', '')
        m = re.search(r'/releases/tag/([^/?#]+)$', destino)
        return (m.group(1), destino) if m else ('', '')
    except Exception as e:
        log.warning('redirecionamento do release latest indisponível: %s', e)
        return '', ''


NATIVO_JSON = RAIZ / 'dados' / 'nativo.json'
NATIVO_MINIMO = RAIZ / 'dados' / 'nativo-minimo.json'


def nativo_minimo():
    """Versão mínima do APK (dados/nativo-minimo.json): abaixo dela o app pausa a busca. Os apps até 2.0.4 leem
    o campo "nativo" como "trava", então ele recebe a mínima; a mais nova vai em "nativoNovo" (só sugestão)."""
    try:
        v = str(json.loads(NATIVO_MINIMO.read_text(encoding='utf-8')).get('versao', ''))
    except (OSError, ValueError):
        return None
    return {'versao': v, 'android': None, 'pagina': f'https://github.com/{REPO}/releases'} if re.fullmatch(r'\d+\.\d+\.\d+', v) else None
NATIVO_RAW = f'https://raw.githubusercontent.com/{REPO}/main/dados/nativo.json'


def ler_nativo_json(j):
    """Valida o conteúdo de dados/nativo.json ({versao, tag, android, pagina}); None se inválido."""
    if not isinstance(j, dict) or not re.fullmatch(r'\d+\.\d+\.\d+', str(j.get('versao', ''))):
        return None
    return {'versao': j['versao'], 'tag': j.get('tag') or f"nativo-v{j['versao']}", 'android': j.get('android'),
            'pagina': j.get('pagina') or f'https://github.com/{REPO}/releases'}


_nativo = {'em': 0.0, 'dados': None}


async def _nativo_mais_novo():
    """Último APK do app novo (Releases com tag nativo-v2.0.N; não são o 'latest', que segue sendo o app antigo). Cache de 15 min.
    1º dados/nativo.json pelo raw.githubusercontent.com (gravado pelo workflow do APK; sem o limite da API, que o Render
    estoura por usar endereço compartilhado); 2º API de Releases; 3º a cópia de dados/nativo.json publicada com o servidor."""
    if _nativo['dados'] is not None and time.time() - _nativo['em'] < 900:
        return _nativo['dados']
    try:
        async with httpx.AsyncClient(timeout=8, headers={'User-Agent': 'tudo-busca', 'Cache-Control': 'no-cache'}) as c:
            r = await c.get(NATIVO_RAW, params={'t': int(time.time() // 300)})
            r.raise_for_status()
        d = ler_nativo_json(r.json())
        if d:
            _nativo.update(em=time.time(), dados=d)
            return d
    except Exception as e:
        log.warning('dados/nativo.json (raw) indisponível: %s', e)
    try:
        async with httpx.AsyncClient(timeout=8, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'tudo-busca'}) as c:
            r = await c.get(f'https://api.github.com/repos/{REPO}/releases', params={'per_page': 30})
            r.raise_for_status()
        rel = next((j for j in r.json() if str(j.get('tag_name', '')).startswith('nativo-v') and not j.get('draft')), None)
        if rel:
            apk = next((a.get('browser_download_url') for a in rel.get('assets') or [] if str(a.get('name', '')).endswith('.apk')), None)
            _nativo['dados'] = {'versao': rel['tag_name'][len('nativo-v'):], 'tag': rel['tag_name'], 'android': apk,
                                'pagina': rel.get('html_url') or f'https://github.com/{REPO}/releases'}
        _nativo['em'] = time.time()
    except Exception as e:
        log.warning('releases do app nativo indisponíveis: %s', e)
        _nativo['em'] = time.time() - 600
        if _nativo['dados'] is None:
            try:
                _nativo['dados'] = ler_nativo_json(json.loads(NATIVO_JSON.read_text(encoding='utf-8')))
            except (OSError, ValueError):
                pass
    return _nativo['dados']


# ---- Atualizações OTA do app Android (protocolo expo-updates): só o código novo, sem baixar o APK inteiro ----
OTA_RAW = f'https://raw.githubusercontent.com/{REPO}/app-ota/manifest.json'
_ota = {'em': 0.0, 'manifesto': None}


async def _manifesto_ota():
    """Manifesto publicado pelo workflow app-ota.yml no ramo app-ota (guardado por 2 min)."""
    if _ota['manifesto'] is not None and time.time() - _ota['em'] < 120:
        return _ota['manifesto']
    try:
        async with httpx.AsyncClient(timeout=10, headers={'User-Agent': 'tudo-busca'}) as c:
            r = await c.get(OTA_RAW, params={'t': int(time.time() // 120)})
        if r.status_code == 200:
            _ota['manifesto'] = r.json()
        _ota['em'] = time.time()
    except Exception as e:
        log.warning('manifesto OTA indisponível: %s', e)
        _ota['em'] = time.time() - 60
    return _ota['manifesto']


@app.get('/api/ota/manifest')
async def ota_manifesto(request: Request):
    """O app pergunta (ao abrir) se há código novo para a sua versão nativa (runtime). 204 = nada novo."""
    cab = {'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0'}
    if request.headers.get('expo-platform', 'android') != 'android':
        return Response(status_code=204, headers=cab)
    m = await _manifesto_ota()
    runtime = request.headers.get('expo-runtime-version')
    if not m or (runtime and str(m.get('runtimeVersion')) != runtime) or request.headers.get('expo-current-update-id') == m.get('id'):
        return Response(status_code=204, headers=cab)
    return JSONResponse(m, headers=cab)


@app.get('/api/versao')
async def versao():
    novo, minimo = await _nativo_mais_novo(), nativo_minimo()
    if minimo and novo:  # quem estiver abaixo da mínima baixa direto a mais nova
        minimo.update(android=novo.get('android'), pagina=novo.get('pagina'))
    return JSONResponse({'versao': versao_app.gravada(PAGINA.read_text(encoding='utf-8')), 'app': await _app_mais_novo(),
                         'novo': _versao_novo(), 'nativo': minimo, 'nativoNovo': novo, 'baixar': '/baixar'},
                        headers={'Cache-Control': 'no-store'})


@app.get('/baixar')
def baixar():
    return FileResponse(PAGINA, media_type='text/html; charset=utf-8', filename='tudo-busca.html', headers={'Cache-Control': 'no-cache'})


@app.get('/api/dados')
def dados():
    return JSONResponse(carregar(), headers={'Cache-Control': 'no-store'})


@app.get('/api/status')
def status(categoria: str = Query('todas')):
    return JSONResponse(_status(_cat(categoria)), headers={'Cache-Control': 'no-store'})


@app.post('/api/atualizar')
async def atualizar(categoria: str = Query('todas')):
    """Coleta só a categoria do card escolhido (computadores ou games); as outras ficam como estavam."""
    categoria = _cat(categoria)
    estado = estados[categoria]
    if estado['estado'] == 'rodando':
        return _status(categoria)
    if estado['fim'] and estado['estado'] == 'concluido' and time.time() - estado['fim'] < INTERVALO_MIN:
        s = _status(categoria)
        s['recente'] = True  # coleta dessa categoria feita há pouco: devolve a mesma, sem incomodar as lojas de novo
        return s
    estado['estado'] = 'rodando'
    asyncio.get_running_loop().create_task(coletar(categoria))
    return _status(categoria)


@app.get('/api/banco')
def banco_resumo():
    """Quantos produtos e modelos o banco de dados já conhece."""
    return BANCO.resumo()


@app.get('/healthz')
def saude():
    return {'ok': True}


@app.on_event('startup')
async def iniciar():
    # nas janelas de atualização (8-9, 12-13, 16-17, 20-21 de Brasília) fica acordado e roda uma coleta
    keepalive.iniciar(ao_abrir=lambda: asyncio.get_running_loop().create_task(coletar()))
    asyncio.get_running_loop().create_task(sincronizar_ao_ligar())  # recupera dados e banco da coleta do GitHub
    if os.environ.get('COLETAR_AO_INICIAR') == '1':
        asyncio.get_running_loop().create_task(coletar())
