"""Roda todas as fontes, junta com os dados anteriores e valida.

Regras (logica-cupons-dell.md):
- fonte que falha mantém a coleta anterior dela (marcada como "preço de coleta anterior");
- ids estáveis; item já conhecido só recebe preço novo (specs conferidas são mantidas);
- item novo passa por enrich; gerações antigas (Intel ≤12ª, DDR3, Windows 10) ficam de fora;
- validação final: ≥30 produtos e ids únicos, senão nada muda.
"""
import asyncio
import copy
import logging
import re
import time
from datetime import date

from . import amazon, cupons as cupons_mod, dell, games, kabum, links_cupons, vtex, zoom
from .enrich import enriquecer
from .http import Http
from .util import agora, texto_data

log = logging.getLogger('coleta')

FONTES = [
    ('Dell.com', dell, lambda n: not re.match(r'(kabum|amazon|vtex|zb)-', n['id'])),
    ('KaBuM!', kabum, lambda n: n['id'].startswith('kabum-')),
    ('Amazon', amazon, lambda n: n['id'].startswith('amazon-')),
    ('iByte/WAZ/Webcontinental', vtex, lambda n: n['id'].startswith('vtex-')),
    ('Zoom/Buscapé', zoom, lambda n: n['id'].startswith('zb-')),
]
CAMPOS_PRECO = ['preco', 'precoNum', 'precoDe', 'precoDeNum', 'descontoPct', 'precoPrazo']
LIMITE_FONTE = 210  # segundos
MAX_PRODUTOS = 1500  # acima disso, saem primeiro os anúncios com menos informação


def _velho(n):
    """Modelos antigos ficam de fora. Notebook: Intel ≤12ª, Ryzen ≤5000, Celeron/Pentium/Athlon.
    Desktop: o que a extração marcou como 'antiga' (Intel ≤11ª, Ryzen ≤3000). Apple M1 continua (ainda é vendido)."""
    t = n.get('nome', '') + ' ' + ' '.join(str(v) for v in (n.get('specs') or {}).values())
    if re.search(r'DDR3\b|Windows\s*(7|8|10)\b|\bW(7|8|10)\b', t, re.I):
        return True
    if (n.get('cpuFamilia') or '').startswith('Apple'):
        return False
    if n.get('cpuGeracao') == 'antiga':
        return True
    return n.get('tipo') in ('Notebook', 'All-in-one') and bool(re.search(r'Ryzen\s*[3579][\s\-]*[1-5]\d{3}[A-Z]?\b', t, re.I))


def _sem_dados(n):
    """Anúncio sem preço plausível ou sem nenhum dado de hardware: não dá para avaliar."""
    p = n.get('precoNum')
    return (p is not None and p < 400) or (not n.get('cpuFamilia') and not n.get('ramGB'))


def _pontos_info(n):
    """Quanto o anúncio informa (usado só para escolher quem fica quando passa do limite)."""
    return sum(1 for k in ('cpuFamilia', 'ramGB', 'armazGB', 'gpuModelo', 'precoNum', 'imagem') if n.get(k))


DIAS_SEM_CONFIRMACAO = 45   # cupom sem validade, visto só num post antigo: depois disso deixa de contar como ativo


def _visto_em(c):
    """Data mais recente em que o cupom foi visto na fonte ("Visto em 08/10/2026 13:37" nos cupons de posts), ou None."""
    datas = []
    for t in (c.get('validade'), c.get('status'), c.get('descricao'), c.get('condicoes')):
        for d, m, y in re.findall(r'visto\s+em\s+(\d{1,2})/(\d{1,2})/(\d{4})', t or '', re.I):
            try:
                datas.append(date(int(y), int(m), int(d)))
            except ValueError:
                pass
    return max(datas) if datas else None


def _cupons(cupons, hoje):
    """Cupom com validade vencida deixa de aparecer (ativo=false). Cupom sem validade que a coleta não reconfirma (veio de um
    post no X/Telegram, sem "coletado") e cuja última vez visto foi há mais de DIAS_SEM_CONFIRMACAO dias também sai."""
    out = []
    for c in cupons:
        c = dict(c)
        val = (c.get('validade') or '').strip()
        textos = [] if re.match(r'n[ãa]o', val, re.I) else [val]
        # sem validade no campo: "Válido até 30/11/2026" no texto do cupom
        if not textos or not re.search(r'\d{1,2}/\d{1,2}', val):
            textos += [m.group(0) for t in (c.get('descricao'), c.get('regras'), c.get('condicoes'))
                       for m in [re.search(r'v[áa]lid[oa]s?\s+at[ée]\s+(?:o\s+dia\s+)?[\d/]+', t or '', re.I)] if m]
        datas = []
        for t in textos:
            for d, m, y in re.findall(r'(?:at[ée]\s*(?:o\s+dia\s+)?|^)(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?(?![\d/])', t, re.I):
                d, m = int(d), int(m)
                if not (1 <= d <= 31 and 1 <= m <= 12):
                    continue
                # "Até 30/11" sem ano: deste ano; se isso já passou há mais de 2 meses, é do ano que vem
                if y:
                    y = int(y) + (2000 if len(y) == 2 else 0)
                else:
                    y = hoje.year
                    try:
                        if (date(hoje.year, hoje.month, hoje.day) - date(y, m, d)).days > 61:
                            y += 1
                    except ValueError:   # 31/02…
                        continue
                datas.append((y, m, d))
        if datas and c.get('ativo') is not False:
            y, mth, d = max(datas)  # várias fontes: vale a validade mais longa
            if (y, mth, d) < (hoje.year, hoje.month, hoje.day):
                c['ativo'] = False
                c['status'] = f'Provavelmente expirado – validade {d:02d}/{mth:02d}/{y} já passou'
        elif not datas and not c.get('coletado') and c.get('ativo') is not False:
            visto = _visto_em(c)
            if visto and (date(hoje.year, hoje.month, hoje.day) - visto).days > DIAS_SEM_CONFIRMACAO:
                c['ativo'] = False
                c['status'] = (f'Sem confirmação recente – visto pela última vez em {visto:%d/%m/%Y} num post, sem validade informada; '
                               'provavelmente expirou')
        out.append(c)
    return out


# Categorias que a página pode pedir (o card selecionado). "todas" = como antes (tudo de uma vez).
CATEGORIAS = ('computadores', 'games', 'pecas', 'todas')   # pecas = Computadores › Acessórios (SSD, memória, placa-mãe…)
# lojas cujos cupons interessam a cada categoria (iguais a lojasCupom de SECOES no cupons-dell.html)
LOJAS_CUPOM = {
    'computadores': ['Dell.com', 'KaBuM!', 'Amazon', 'Magazine Luiza', 'Casas Bahia', 'Mercado Livre', 'Fast Shop', 'Lenovo', 'Samsung', 'Acer', 'Asus',
                     'Positivo', 'Pichau', 'Terabyte', 'iByte', 'Carrefour', 'Ponto', 'Extra', 'Americanas', 'Avell', 'Webcontinental', 'HP', 'Multilaser',
                     'Vaio', 'Microsoft', 'Kalunga', 'Submarino', 'Shoptime'],
    'games': ['KaBuM!', 'Amazon', 'AliExpress', 'Shopee', 'Temu', 'Magazine Luiza', 'Mercado Livre', 'Casas Bahia', 'Fast Shop', 'Americanas', 'Carrefour',
              'Extra', 'Ponto', 'Pichau', 'Terabyte', 'Webcontinental', 'iByte', 'Submarino', 'Shoptime',
              'LG', 'TCL', 'Philco', 'Sony', 'Hisense', 'Britânia', 'Havan', 'Gazin', 'Colombo', 'Zema'],
}
LOJAS_CUPOM['pecas'] = LOJAS_CUPOM['computadores']
# seções "outras" (fora os computadores) que cada categoria coleta
SECOES_OUTRAS = {'games': ('games',), 'pecas': ('pecas',), 'todas': ('games', 'pecas'), 'computadores': ()}


def _secoes_ts(dados):
    """Data da última coleta de cada categoria (dados antigos não têm: usa a data geral para as categorias presentes)."""
    ts = dict(dados.get('atualizacaoPorSecao') or {})
    geral = dados.get('ultimaAtualizacao')
    for n in dados.get('produtos') or dados.get('notebooks') or []:
        ts.setdefault(n.get('secao', 'computadores'), geral)
    return {k: v for k, v in ts.items() if v}


async def executar(dados, status=None, banco=None, categoria='todas'):
    """Retorna (dados_novos, resumo). status: dict atualizado durante a coleta (para a página mostrar progresso).
    banco: Banco de dados de produtos (completa o que falta e aprende com a coleta).
    categoria: 'computadores', 'games' ou 'todas' — só a categoria pedida é coletada; as outras ficam como estavam."""
    status = status if status is not None else {}
    categoria = categoria if categoria in CATEGORIAS else 'todas'
    secoes_outras = SECOES_OUTRAS[categoria]
    fazer_pc, fazer_games = categoria in ('todas', 'computadores'), bool(secoes_outras)
    rotulo = {'games': 'Games', 'pecas': 'Peças'}.get(categoria, 'Games/peças')
    lojas_cupom = None if categoria == 'todas' else set(LOJAS_CUPOM[categoria])
    inicio = time.time()
    todos_ant = dados.get('produtos') or dados.get('notebooks') or []
    # computadores (seção original, sem o campo "secao") e as outras seções (games…) seguem caminhos separados
    ant = {n['id']: n for n in todos_ant if n.get('secao', 'computadores') == 'computadores'}
    ant_outros_todos = [n for n in todos_ant if n.get('secao', 'computadores') != 'computadores']
    ant_outros = [n for n in ant_outros_todos if n.get('secao') in secoes_outras]
    fora = [n for n in ant_outros_todos if n.get('secao') not in secoes_outras]   # seções não pedidas: ficam como estavam
    data_ant = (dados.get('ultimaAtualizacaoTexto') or '').split(' às')[0]
    status['fontes'] = {nome: {'estado': 'aguardando'} for nome, _, _ in FONTES} if fazer_pc else {}
    if fazer_games:
        status['fontes'].update({f'{rotulo}: {nome}': {'estado': 'aguardando'} for nome, _, _ in games.LOJAS})
    http = Http()

    async def rodar(nome, mod, filtro):
        status['fontes'][nome] = {'estado': 'buscando'}
        t0 = time.time()
        try:
            itens, msg = await asyncio.wait_for(mod.coletar(http, [a for a in ant.values() if filtro(a)]), LIMITE_FONTE)
        except asyncio.TimeoutError:
            itens, msg = None, 'demorou demais'
        except Exception as e:  # um erro numa fonte não derruba as outras
            log.exception('fonte %s', nome)
            itens, msg = None, f'erro: {type(e).__name__}'
        status['fontes'][nome] = {'estado': 'ok' if itens is not None else 'falhou', 'msg': msg,
                                  'itens': len([i for i in itens or [] if not i.get('removido')]), 'segundos': round(time.time() - t0)}
        log.info('fonte %-26s %s (%s) em %ds', nome, status['fontes'][nome]['estado'], msg, time.time() - t0)
        return itens

    async def rodar_cupons():
        status['fontes']['Cupons'] = {'estado': 'buscando'}
        try:
            r, info = await asyncio.wait_for(cupons_mod.coletar(http, lojas_cupom), LIMITE_FONTE)
        except Exception as e:
            log.exception('cupons')
            r, info = None, f'erro: {type(e).__name__}'
        if r:
            # produtos da página de cada cupom (link do Méliuz): reaproveita o que já foi conferido hoje
            antes = {(c.get('loja'), c.get('codigo')): c for c in dados.get('cupons', [])}
            for c in r:
                a = antes.get((c['loja'], c['codigo']))
                if a and a.get('link') == c.get('link'):
                    c.update({k: a[k] for k in cupons_mod.CAMPOS_LINK if k in a})
            try:
                rl = await asyncio.wait_for(links_cupons.vincular(http, r, agora().strftime('%Y-%m-%d')), 120)
                status['fontes']['Links de cupons'] = {'estado': 'ok', 'itens': rl.get('produtos', 0), 'msg': ', '.join(f'{k}: {v}' for k, v in rl.items())}
            except Exception as e:
                log.warning('links de cupons: %s', type(e).__name__)
        status['fontes']['Cupons'] = {'estado': 'ok' if r is not None else 'falhou', 'itens': len(r or []),
                                      'msg': info if isinstance(info, str) else ', '.join(f"{k}: {v['cupons']}" for k, v in info.items())}
        return r

    async def rodar_games():
        try:
            return await games.coletar(http, ant_outros, status, agora().strftime('%d/%m/%Y'), data_ant, secoes_outras, rotulo)
        except Exception:
            log.exception('games')
            return None, {}

    async def nada():
        return None, {}

    try:
        *resultados, cupons_novos, (outros, resumo_games) = await asyncio.gather(
            *(rodar(n, m, f) for n, m, f in (FONTES if fazer_pc else [])), rodar_cupons(), rodar_games() if fazer_games else nada())
    finally:
        await http.fechar()
    if outros is None:  # games/peças não coletados agora (outra categoria) ou a coleta quebrou: fica tudo como estava
        outros = ant_outros
    outros = outros + fora

    if (not fazer_pc or all(r is None for r in resultados)) and cupons_novos is None and not any(v.get('estado') == 'ok' for v in resumo_games.values()):
        raise RuntimeError('nenhuma loja respondeu; os dados anteriores foram mantidos')
    hoje = agora()
    novos, removidos, atualizados, antigos, final = [], [], 0, 0, {}
    for (nome, _, filtro), itens in zip(FONTES if fazer_pc else [], resultados):
        da_fonte = {i: a for i, a in ant.items() if filtro(a)}
        recebidos = {}
        for it in itens or []:
            if it.get('removido'):
                if it['id'] in da_fonte:
                    removidos.append(it['id'])
                recebidos[it['id']] = None
                continue
            if it['id'] in ant:
                n = copy.deepcopy(ant[it['id']])
                for k in CAMPOS_PRECO:
                    if k in it:
                        n[k] = it[k]
                    elif k in ('precoDe', 'precoPrazo'):
                        n[k] = ''
                    elif k in ('precoDeNum', 'descontoPct'):
                        n[k] = None
                for k in ('url', 'vendedor', 'loja', 'imagem'):
                    if it.get(k):
                        n[k] = it[k]
                n.pop('precoAntigo', None)
                (n.get('specs') or {}).pop('Fonte do preço', None)
                atualizados += 1
            else:
                n = enriquecer(it)
                if _velho(n) or _sem_dados(n):
                    continue
                novos.append(n['id'])
            recebidos[n['id']] = n
        for i, a in da_fonte.items():  # não veio nesta coleta: fica o anterior, marcado
            if i not in recebidos:
                n = copy.deepcopy(a)
                n['precoAntigo'] = True
                n.setdefault('specs', {})['Fonte do preço'] = f'Preço da coleta de {data_ant}: {nome} não respondeu nesta atualização.'
                recebidos[i] = n
                antigos += 1
        for i, n in recebidos.items():
            if n is not None:
                final[i] = n

    produtos = list(final.values()) if fazer_pc else list(ant.values())   # computadores não pedidos: ficam como estavam
    completados = 0
    if banco is not None and fazer_pc:
        data = hoje.strftime('%Y-%m-%d')
        for n in produtos:
            antes = n.get('cpuPerfil')
            if banco.completar(n):
                completados += 1
                for k in ('cpuPerfil', 'procFamilia', 'placaVideo'):  # recalcula o que depende do que foi completado
                    if n.get(k) in (None, '', 'Não informado'):
                        n.pop(k, None)
                enriquecer(n)
            banco.aprender(n, data)
    if len(produtos) > MAX_PRODUTOS:
        produtos.sort(key=lambda n: (n['id'] in ant, _pontos_info(n)), reverse=True)
        produtos = produtos[:MAX_PRODUTOS]
    if fazer_pc and (len(produtos) < 30 or len({n['id'] for n in produtos}) != len(produtos)):
        raise RuntimeError(f'validação falhou: {len(produtos)} produtos')
    # outras seções (games…): histórico de preço no banco (menor preço já visto)
    ids_pc = {n['id'] for n in produtos}
    outros = [n for n in outros if n['id'] not in ids_pc]
    if banco is not None and fazer_games:
        data = hoje.strftime('%Y-%m-%d')
        for n in outros:
            if not n.get('precoAntigo'):
                banco.aprender(n, data, modelos=False)
            menor, quando = banco.historico(n['id'])
            if menor:
                n['menorPrecoVisto'] = menor
                n['menorPrecoData'] = quando
    novos_outros = [n['id'] for n in outros if n['id'] not in {a['id'] for a in ant_outros_todos}]
    out = dict(dados)
    out.pop('notebooks', None)
    out['produtos'] = produtos + outros
    lista_cupons = dados.get('cupons', [])
    if cupons_novos is not None:
        lista_cupons = cupons_mod.juntar(lista_cupons, cupons_novos, hoje.strftime('%d/%m/%Y'), lojas_cupom)
    out['cupons'] = _cupons(lista_cupons, hoje)
    out['ultimaAtualizacao'] = hoje.isoformat(timespec='seconds')
    out['ultimaAtualizacaoTexto'] = texto_data(hoje)
    ts = _secoes_ts(dados)
    for s in (('computadores', 'games', 'pecas') if categoria == 'todas' else (categoria,)):
        ts[s] = out['ultimaAtualizacao']
    out['atualizacaoPorSecao'] = ts
    por_tipo = {}
    for n in produtos:
        por_tipo[n.get('tipo') or 'Notebook'] = por_tipo.get(n.get('tipo') or 'Notebook', 0) + 1
    por_secao = {'computadores': len(produtos)}
    for n in outros:
        por_secao[n['secao']] = por_secao.get(n['secao'], 0) + 1
    resumo = {'categoria': categoria, 'produtos': len(produtos), 'porTipo': por_tipo, 'porSecao': por_secao, 'games': resumo_games, 'novosGames': len(novos_outros), 'novos': len(novos), 'removidos': len(removidos), 'precosAtualizados': atualizados,
              'precosAnteriores': antigos, 'completadosPeloBanco': completados,
              'banco': banco.resumo() if banco is not None else None, 'cupons': sum(1 for c in out['cupons'] if c.get('ativo') is not False),
              'segundos': round(time.time() - inicio), 'fontes': status['fontes'], 'idsNovos': novos + novos_outros}
    return out, resumo


if __name__ == '__main__':  # teste: python -m coleta.orquestrador ../dados/dados.json
    import json
    import sys
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    logging.getLogger('httpx').setLevel(logging.WARNING)
    from .banco import Banco
    d = json.load(open(sys.argv[1], encoding='utf-8'))
    caminho_banco = sys.argv[1].replace('dados.json', 'banco.json')
    banco = Banco(caminho_banco)
    novo, r = asyncio.run(executar(d, banco=banco))
    banco.salvar()
    print('banco:', banco.resumo())
    print(json.dumps(r, ensure_ascii=False, indent=1))
    antes = {n['id']: n for n in (d.get('produtos') or d.get('notebooks'))}
    import collections
    jogos = [n for n in novo['produtos'] if n.get('secao') == 'games']
    print('GAMES por loja:', dict(collections.Counter(n['loja'].split(' (')[0] for n in jogos)))
    for n in sorted([n for n in jogos if n.get('original')], key=lambda n: n['precoNum'])[:8]:
        print('  GAME', n['preco'], '|', n['modelo'], '|', n['loja'], '|', n['nome'][:70], '|', n['url'])
    mud = [(n['id'], antes[n['id']].get('preco'), n.get('preco')) for n in novo['produtos'] if n['id'] in antes and antes[n['id']].get('precoNum') != n.get('precoNum')]
    import collections as _c
    ativos = [c for c in novo['cupons'] if c.get('ativo') is not False]
    print('CUPONS ativos por loja:', dict(_c.Counter(c.get('loja') for c in ativos)))
    for c in [c for c in ativos if c.get('coletado')][:25]:
        print('  CUPOM', c['loja'], '|', c['codigo'], '|', c.get('desconto'), '|', c.get('validade'), '|', (c.get('descricao') or '')[:90], '|', c.get('fonte'))
    print('removidos:', [i for i in antes if i not in {n['id'] for n in novo['produtos']}])
    print('preços que mudaram:', len(mud))
    for m in mud[:15]:
        print('  ', m)
    import collections
    print('por loja:', dict(collections.Counter(n.get('loja', '').split(' (')[0] for n in novo['produtos'])))
    print('por marca:', dict(collections.Counter(n.get('marca', '') for n in novo['produtos']).most_common(25)))
    vistos_t = collections.Counter()
    for n in novo['produtos']:
        if n['id'] in r['idsNovos'] and vistos_t[n.get('tipo')] < 4:
            vistos_t[n.get('tipo')] += 1
            print('NOVO', {k: n.get(k) for k in ('id', 'tipo', 'marca', 'loja', 'nome', 'preco', 'cpuModelo', 'cpuPerfil', 'gpuModelo', 'ramGB', 'armazGB', 'linha', 'imagem')})
    imgs = {n['id']: n['imagem'] for n in novo['produtos'] if n.get('imagem')}
    print('IMAGENS', len(imgs), 'de', len(novo['produtos']))
    import os
    if os.environ.get('SAIDA_IMAGENS'):
        json.dump(imgs, open(os.environ['SAIDA_IMAGENS'], 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    if len(sys.argv) > 2:
        json.dump(novo, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
