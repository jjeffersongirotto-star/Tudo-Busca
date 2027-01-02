"""Coleta das seções que não são computadores (Games: consoles e acessórios; itens em categorias.ITENS).

Cada loja tem uma função buscar(http, termo) que devolve anúncios "crus"
({id, loja, vendedor, nome, url, preco, precoDe, prazo, imagem, specs}) ou None se a loja recusou/não respondeu.
A classificação (é mesmo um controle de PS5? original ou compatível?) fica em categorias.py.

Regras (iguais às dos computadores):
- loja que não responde mantém os anúncios da coleta anterior, marcados "preço de coleta anterior";
- loja que responde substitui os seus anúncios (oferta de marketplace é passageira);
- nada é inventado: sem preço na loja, o anúncio não entra.
"""
import asyncio
import json
import logging
import re
import time
from urllib.parse import quote, unquote

from . import kabum as kabum_mod, zoom as zoom_mod
from .categorias import ITENS, classificar_item
from .util import aplicar_preco, imagem_ok, next_data, num

log = logging.getLogger('coleta')
LIMITE_LOJA = 120        # segundos por loja
MAX_POR_LOJA = 60        # anúncios por loja E POR ITEM (os mais baratos dos originais + os mais baratos dos compatíveis)
MAX_ZOOM = 120           # Zoom/Buscapé mostra ofertas de várias lojas (Magalu, Casas Bahia, Amazon…): limite maior
BUSCAS_POR_LOJA = 3      # buscas de uma loja em andamento ao mesmo tempo. O cliente HTTP já só deixa 3 pedidos por site,
                         # então não fica mais lento; sem este limite dezenas de buscas ficavam esperando a vez segurando a
                         # página anterior (2-3 MB cada, mais o JSON dela) e a coleta passava dos 512 MB do Render gratuito.
# itens com limite próprio (ITENS[item]['max_loja']): TVs = 120 em todas as lojas


def _slug(t):
    return re.sub(r'[^a-z0-9]+', '-', t.lower()).strip('-')


# ---------------------------------------------------------------- KaBuM!
KABUM_PAGINAS = 3   # páginas de 100 produtos por busca (para quando a página não traz produto novo)


async def kabum(http, termo):
    out, vistos, algum = [], set(), False
    for pagina in range(1, KABUM_PAGINAS + 1):
        html = await http.get(f'https://www.kabum.com.br/busca/{_slug(termo)}?page_number={pagina}&page_size=100&facet_filters=&sort=most_searched',
                              tentativas=2)
        nd = next_data(html) if html else None
        html = None   # solta a página (2-3 MB) antes do próximo pedido
        if not nd:
            break
        algum = True
        antes = len(vistos)
        prods, nd = kabum_mod._produtos(nd), None
        for p in prods:
            code = str(p.get('code') or '')
            if not code or code in vistos:
                continue
            vistos.add(code)
            if p.get('available') is False:
                continue
            por, prazo, de = kabum_mod._precos(p)
            if not por:
                continue
            sel = p.get('seller') if isinstance(p.get('seller'), dict) else {}
            img = ''
            for k in ('image', 'thumbnail', 'imageUrl', 'images', 'photos'):
                v = p.get(k)
                v = v[0] if isinstance(v, list) and v else v
                v = (v.get('url') or v.get('src') or v.get('g') or v.get('m')) if isinstance(v, dict) else v
                if imagem_ok(v):
                    img = imagem_ok(v)
                    break
            out.append({'id': 'kabum-' + code, 'loja': 'KaBuM!', 'vendedor': p.get('sellerName') or sel.get('name') or '',
                        'nome': (p.get('name') or '').strip(), 'url': f'https://www.kabum.com.br/produto/{code}',
                        'preco': por, 'precoDe': de, 'prazo': prazo, 'sufixo': ' à vista', 'imagem': img})
        if len(vistos) == antes or len(vistos) - antes < 100:   # página sem produto novo ou incompleta: acabou a busca
            break
    return out if algum else None


# ---------------------------------------------------------------- Zoom / Buscapé (mostram Amazon, Magalu, Fast Shop…)
ZOOM_PAGINAS = 8   # o comparador junta ofertas de várias lojas: lê até 8 páginas de cada busca


async def zoom(http, termo):
    vistos, algum = {}, False
    for site in zoom_mod.SITES:
        for pagina in range(1, ZOOM_PAGINAS + 1):
            html = await http.get(f'https://{site}/search?q={quote(termo)}' + (f'&page={pagina}' if pagina > 1 else ''))
            nd = next_data(html) if html else None
            html = None   # solta a página antes do próximo pedido
            if not nd:
                break
            algum = True
            antes = len(vistos)
            hits, nd = zoom_mod._hits(nd), None
            for h in hits:
                best = h.get('bestOffer') if isinstance(h.get('bestOffer'), dict) else {}
                oid = str(best.get('id') or re.sub(r'\D', '', str(h.get('objectId') or h.get('objectID') or '')))
                if not oid:
                    continue
                loja_v = best.get('merchantName') or ''
                url = h.get('url') or h.get('link') or ''
                if url.startswith('/'):
                    url = 'https://' + site + url
                vistos.setdefault(oid, {'id': 'zb-' + oid, 'loja': f'Zoom/Buscapé ({loja_v})' if loja_v else 'Zoom/Buscapé', 'vendedor': loja_v,
                                        'nome': (h.get('name') or h.get('title') or '').strip(), 'url': url or f'https://www.zoom.com.br/lead?oid={oid}',
                                        'preco': zoom_mod._preco(h), 'imagem': imagem_ok(h.get('image') or h.get('thumbnail')),
                                        'specs': {'Comparadores': 'Zoom e Buscapé (mesma oferta nos dois sites)'}})
            if len(vistos) == antes:   # página sem oferta nova (fim da busca, ou o site ignorou a página): para
                break
    return list(vistos.values()) if algum else None


# ---------------------------------------------------------------- AliExpress (busca pública; dados em window._dida_config_._init_data_)
async def aliexpress(http, termo):
    html = await http.get(f'https://pt.aliexpress.com/w/wholesale-{_slug(termo)}.html', tentativas=2)
    if not html:
        return None
    i = html.find('"itemList"')
    j = html.find('"content":', i) if i >= 0 else -1
    if j < 0:
        log.info('AliExpress: página sem lista de produtos (%d bytes; provável verificação anti-robô)', len(html))
        return None
    try:
        lista, _ = json.JSONDecoder().raw_decode(html[j + 10:])
    except ValueError:
        return None
    out = []
    for a in lista:
        pid = str(a.get('productId') or '')
        pr = (a.get('prices') or {}).get('salePrice') or {}
        por = num(pr.get('minPrice'))
        nome = ((a.get('title') or {}).get('displayTitle') or '').strip()
        if not pid or not por or not nome:
            continue
        desc = pr.get('discount')
        de = round(por / (1 - desc / 100), 2) if isinstance(desc, (int, float)) and 0 < desc < 95 else None
        cdi = {}
        try:
            cdi = json.loads(unquote(((a.get('trace') or {}).get('pdpParams') or {}).get('pdp_cdi') or '{}'))
        except ValueError:
            pass
        envio = {'CN': 'China', 'BR': 'Brasil'}.get(cdi.get('shipFrom'), cdi.get('shipFrom') or '')
        specs = {'Preço': 'Preço com desconto mostrado na busca do AliExpress (pode depender de cupom/novo usuário; confira no carrinho)'}
        if envio:
            specs['Envio de'] = envio
        if (a.get('trade') or {}).get('tradeDesc'):
            specs['Vendidos'] = a['trade']['tradeDesc'].replace('  ', ' ')
        if (a.get('evaluation') or {}).get('starRating'):
            specs['Avaliação'] = f"{a['evaluation']['starRating']} de 5"
        out.append({'id': 'ali-' + pid, 'loja': 'AliExpress', 'vendedor': '', 'nome': nome, 'url': f'https://pt.aliexpress.com/item/{pid}.html',
                    'preco': por, 'precoDe': de, 'imagem': imagem_ok((a.get('image') or {}).get('imgUrl')), 'specs': specs})
    return out


# ---------------------------------------------------------------- Shopee (API pública de busca; costuma exigir verificação)
async def shopee(http, termo):
    url = (f'https://shopee.com.br/api/v4/search/search_items?by=relevancy&keyword={quote(termo)}&limit=60&newest=0&order=desc'
           f'&page_type=search&scenario=PAGE_GLOBAL_SEARCH&version=2')
    d = await http.get(url, json=True, tentativas=1, headers={'Referer': f'https://shopee.com.br/search?keyword={quote(termo)}',
                                                              'X-Requested-With': 'XMLHttpRequest', 'X-API-SOURCE': 'pc'})
    itens = (d or {}).get('items') if isinstance(d, dict) else None
    if not itens:
        return None
    out = []
    for it in itens:
        b = it.get('item_basic') or it
        por = (b.get('price_min') or b.get('price') or 0) / 100000
        de = (b.get('price_before_discount') or 0) / 100000
        if not por or not b.get('itemid'):
            continue
        out.append({'id': f"shopee-{b.get('shopid')}-{b['itemid']}", 'loja': 'Shopee', 'vendedor': '', 'nome': b.get('name', ''),
                    'url': f"https://shopee.com.br/product/{b.get('shopid')}/{b['itemid']}", 'preco': por, 'precoDe': de or None,
                    'imagem': f"https://down-br.img.susercontent.com/file/{b['image']}" if b.get('image') else ''})
    return out


# ---------------------------------------------------------------- Temu (página de busca; costuma responder só com desafio em JavaScript)
async def temu(http, termo):
    html = await http.get(f'https://www.temu.com/br/search_result.html?search_key={quote(termo)}', tentativas=1)
    if not html:
        return None
    m = re.search(r'window\.rawData\s*=\s*(\{.*?\});\s*</script>', html, re.S)
    if not m:
        return None  # desafio anti-robô (página só com script)
    try:
        raw = json.loads(m.group(1))
    except ValueError:
        return None
    from .util import percorrer
    out = []
    for d in percorrer(raw):
        gid = d.get('goodsId') or d.get('goods_id')
        nome = d.get('title') or d.get('goodsName')
        pi = d.get('priceInfo') if isinstance(d.get('priceInfo'), dict) else {}
        por = num(pi.get('price') or d.get('price'))
        if gid and nome and por:
            por = por / 100 if por > 5000 else por
            out.append({'id': f'temu-{gid}', 'loja': 'Temu', 'vendedor': '', 'nome': nome, 'url': f'https://www.temu.com/br/g-{gid}.html',
                        'preco': por, 'imagem': imagem_ok(d.get('thumbUrl') or d.get('imageUrl'))})
    return out or None


# ---------------------------------------------------------------- Mercado Livre (lista pública; costuma pedir verificação)
async def mercadolivre(http, termo):
    html = await http.get(f'https://lista.mercadolivre.com.br/{_slug(termo)}', tentativas=1)
    if not html or 'suspicious-traffic' in html[:3000] or 'bot-interceptor' in html:
        return None
    out = []
    # os textos vêm de um JSON dentro do HTML: "(?:[^"\\]|\\.)" aceita aspas escapadas (\") e o texto é desescapado
    # depois (\u002F → /, \" → "); sem isso os links saíam com "\u002F" e nomes como 'Switch Neon 6.2\' ficavam cortados
    for m in re.finditer(r'"polycard":\{"unique_id":"[^"]*","metadata":\{"id":"(MLB\d+)".*?"url":"((?:[^"\\]|\\.)+)".*?'
                         r'"text":"((?:[^"\\]|\\.){10,200})".*?"current_price":\{"value":([\d.]+)', html, re.S):
        mid, url, nome, por = m.groups()
        url, nome = _limpar_json(url), _limpar_json(nome)
        out.append({'id': 'ml-' + mid, 'loja': 'Mercado Livre', 'vendedor': '', 'nome': nome, 'url': 'https://' + url.lstrip('/') if not url.startswith('http') else url,
                    'preco': float(por)})
    return out or None


def _limpar_json(t):
    """Desfaz os escapes de um texto tirado de dentro de um JSON (\\u002F, \\/, \\", \\\\…). Também conserta textos já
    gravados com o escape (anúncios do Mercado Livre de coletas anteriores). Texto sem barra invertida volta igual."""
    if not t or '\\' not in t:
        return t
    try:
        t = json.loads('"' + t + '"')
    except ValueError:   # escape incompleto (texto cortado): troca só os \uXXXX e \/ que dá para ler
        t = re.sub(r'\\u([0-9a-fA-F]{4})', lambda m: chr(int(m.group(1), 16)), t)
        t = re.sub(r'\\([/"\\])', r'\1', t).rstrip('\\')
    return _sem_surrogate_solto(t)


def _sem_surrogate_solto(t):
    """Emoji escapado vem em dois pedaços (\\uD83D\\uDE00): junta o par num caractere só e descarta metade solta (texto
    cortado no meio do emoji). Um surrogate solto no texto faz o json.dump/salvar quebrar com UnicodeEncodeError."""
    if not re.search('[\ud800-\udfff]', t):
        return t
    return t.encode('utf-16-le', 'surrogatepass').decode('utf-16-le', 'ignore')


# ---------------------------------------------------------------- lojas VTEX que vendem games (API pública de catálogo)
VTEX = {'iByte': 'www.ibyte.com.br', 'Webcontinental': 'www.webcontinental.com.br', 'Lojas MM': 'www.lojasmm.com',
        # lojas com o mesmo catálogo público (VTEX). Testadas em 27/11/2026 a partir do GitHub Actions e retiradas:
        # Carrefour e Gazin (HTTP 403, bloqueiam), Havan e Colombo (404, sem esse catálogo), Zema e Eletrozema (não respondem: travavam a coleta)
        'WAZ': 'www.waz.com.br', 'Philco': 'www.philco.com.br'}


async def vtex(http, termo):
    out, algum = [], False
    # todas as lojas ao mesmo tempo (uma por vez estourava o tempo limite com muitas lojas)
    # até 150 resultados por loja (3 blocos de 50, todos ao mesmo tempo)
    pedidos = [(loja, host, ini) for loja, host in VTEX.items() for ini in (0, 50, 100)]
    respostas = await asyncio.gather(*(http.get(f'https://{host}/api/catalog_system/pub/products/search?ft={quote(termo)}&_from={ini}&_to={ini + 49}',
                                                json=True, tentativas=1) for _, host, ini in pedidos), return_exceptions=True)
    for (loja, host, _), lista in zip(pedidos, respostas):
        if not isinstance(lista, list):
            continue
        algum = True
        for p in lista:
            item = (p.get('items') or [{}])[0]
            vend = sorted(item.get('sellers') or [], key=lambda s: not s.get('sellerDefault'))
            o = next((s.get('commertialOffer') for s in vend if (s.get('commertialOffer') or {}).get('AvailableQuantity', 0) > 0), None)
            if not o or not num(o.get('Price')):
                continue
            link = p.get('link') or ''
            if link.startswith('/'):
                link = 'https://' + host + link
            out.append({'id': f"vtex-{_slug(loja).replace('-', '')}-{p.get('productId')}", 'loja': loja, 'vendedor': '',
                        'nome': (p.get('productName') or '').strip(), 'url': link, 'preco': num(o.get('Price')), 'precoDe': num(o.get('ListPrice')),
                        'imagem': imagem_ok(((item.get('images') or [{}])[0]).get('imageUrl'))})
    return out if algum else None


LOJAS = [  # (nome mostrado no andamento, função, prefixo do id do anúncio)
    ('KaBuM!', kabum, 'kabum-'),
    ('Zoom/Buscapé', zoom, 'zb-'),
    ('AliExpress', aliexpress, 'ali-'),
    ('Shopee', shopee, 'shopee-'),
    ('Temu', temu, 'temu-'),
    ('Mercado Livre', mercadolivre, 'ml-'),
    ('Lojas VTEX (iByte, Webcontinental, MM, WAZ, Philco)', vtex, 'vtex-'),
]


def _montar(raw, item, cfg, hoje_txt):
    """Anúncio cru → produto da página (ou None se não for do item)."""
    item, info = classificar_item(item, raw['nome'], raw.get('preco'), raw.get('url', ''))
    if info is None:
        return None
    cfg = ITENS[item]   # a carcaça de controle muda de item (vai para os acessórios)
    n = {'id': f"g-{item}-{raw['id']}", 'secao': cfg['secao'], 'sub': cfg['sub'], 'item': item, 'tipo': cfg['nome'],
         'loja': raw['loja'], 'vendedor': raw.get('vendedor') or '', 'nome': raw['nome'], 'url': raw['url'], 'imagem': raw.get('imagem') or '',
         'modelo': info['modelo'], 'marca': info['marca'], 'original': info['original'], 'kit': info['kit'], 'edicao': info['edicao']}
    if cfg.get('grupo') == 'modelo':  # nota de oferta compara com o mesmo modelo/tipo, oficial ou não (consoles, outros acessórios)
        n['grupo'] = info['modelo']
    n.update(info.get('campos') or {})   # campos próprios do item (TVs: polegadas, resolução, painel, Hz…)
    aplicar_preco(n, raw['preco'], raw.get('precoDe'), raw.get('prazo'), sufixo=raw.get('sufixo', ''))
    specs = {'Anúncio (título)': raw['nome'], 'Loja': raw['loja']}
    if raw.get('vendedor'):
        specs['Vendedor'] = raw['vendedor']
    specs['Modelo identificado'] = info['modelo'] + (' · ' + info['edicao'] if info['edicao'] else '')
    c = info.get('campos') or {}
    if 'tvPainel' in c:   # TVs: o que o título diz (o que não aparecer no título fica "não informado")
        specs['Tela'] = f"{c['telaPol']}\" · {c.get('tvRes') or 'resolução não informada'} · {c['tvPainel']}"
        specs['Taxa de atualização'] = f"{c['tvHz']} Hz" if c.get('tvHz') else 'não informada no anúncio'
        specs['Recursos para games'] = ', '.join(c.get('tvGame') or []) or 'não informados no anúncio'
        if c.get('tvSistema'):
            specs['Sistema'] = c['tvSistema']
    specs['Marca'] = info['marca']
    if info['kit']:
        specs['Kit'] = 'Anúncio com outro item junto (jogo, base, cabo…)'
    specs.update(raw.get('specs') or {})
    specs['Coletado em'] = hoje_txt
    n['specs'] = specs
    return n


def _revisar(a):
    """Anúncio mantido da coleta anterior (a loja não respondeu agora) passa de novo pela classificação atual: assim as
    correções (escapes do Mercado Livre, móveis "Painel TV", console destravado/recondicionado, painel QNED…) valem
    também para o que já estava publicado. Devolve o anúncio revisado ou None se ele não é mais do item."""
    item = a.get('item')
    if item not in ITENS:
        return a
    a = dict(a)
    a['nome'], a['url'] = _limpar_json(a.get('nome') or ''), _limpar_json(a.get('url') or '')
    novo_item, info = classificar_item(item, a['nome'], a.get('precoNum'), a['url'])
    if info is None:
        return None
    cfg = ITENS[novo_item]
    if novo_item != item:
        a['id'] = f"g-{novo_item}-" + a['id'][len(f'g-{item}-'):]
        a.update(item=novo_item, secao=cfg['secao'], sub=cfg['sub'], tipo=cfg['nome'])
    a.update(modelo=info['modelo'], marca=info['marca'], original=info['original'], kit=info['kit'], edicao=info['edicao'])
    if cfg.get('grupo') == 'modelo':
        a['grupo'] = info['modelo']
    else:
        a.pop('grupo', None)
    c = info.get('campos') or {}
    a.update(c)
    specs = dict(a.get('specs') or {})
    if 'Anúncio (título)' in specs:
        specs['Anúncio (título)'] = a['nome']
    specs['Modelo identificado'] = info['modelo'] + (' · ' + info['edicao'] if info['edicao'] else '')
    if 'tvPainel' in c:
        specs['Tela'] = f"{c['telaPol']}\" · {c.get('tvRes') or 'resolução não informada'} · {c['tvPainel']}"
    specs['Marca'] = info['marca']
    a['specs'] = specs
    return a


def _cortar(lista, maximo=MAX_POR_LOJA):
    """Limita por loja: guarda os mais baratos de cada modelo (para não lotar a página com anúncios genéricos)."""
    if len(lista) <= maximo:
        return lista
    orig = sorted([n for n in lista if n['original']], key=lambda n: n['precoNum'])
    comp = sorted([n for n in lista if not n['original']], key=lambda n: n['precoNum'])
    k = max(maximo - len(orig), maximo // 3)
    return (orig[:maximo - min(k, len(comp))] + comp[:k])[:maximo]


async def coletar(http, anteriores, status, hoje_txt, data_ant, secoes=('games', 'pecas'), rotulo='Games'):
    """anteriores: produtos das seções pedidas da coleta anterior. secoes: quais itens buscar (games e/ou pecas).
    Retorna (produtos, resumo por loja)."""
    itens = {k: c for k, c in ITENS.items() if c['secao'] in secoes}
    resumo = {}
    final = []

    async def uma(nome, fn, prefixo):
        st = status.setdefault('fontes', {})
        st[f'{rotulo}: {nome}'] = {'estado': 'buscando'}
        t0 = time.time()
        achados, respondeu = {}, False
        vez = asyncio.Semaphore(BUSCAS_POR_LOJA)

        async def busca(item, cfg, termo):
            """Uma busca, com o próprio tempo limite: uma busca lenta não derruba as outras da loja."""
            try:
                async with vez:   # o tempo limite conta a partir de quando a busca começa de fato
                    return item, cfg, await asyncio.wait_for(fn(http, termo), LIMITE_LOJA)
            except asyncio.TimeoutError:
                log.warning('games %s: "%s" demorou demais', nome, termo)
            except Exception:
                log.exception('games %s: "%s"', nome, termo)
            return item, cfg, None

        tarefas = [(item, cfg, termo) for item, cfg in itens.items() for termo in cfg['termos']]
        if fn in (shopee, temu, mercadolivre) and tarefas:
            # costumam recusar: tenta a primeira busca e só continua se ela passar (evita bloqueio maior)
            primeira = await busca(*tarefas[0])
            resultados = [primeira] + (list(await asyncio.gather(*(busca(*t) for t in tarefas[1:]))) if primeira[2] is not None else [])
        else:
            # várias buscas ao mesmo tempo; o cliente HTTP limita a 3 pedidos simultâneos por site (não sobrecarrega a loja)
            resultados = await asyncio.gather(*(busca(*t) for t in tarefas))
        for item, cfg, r in resultados:
            if r is None:
                continue
            respondeu = True
            for raw in r:
                n = _montar(raw, item, cfg, hoje_txt)
                if n and (n['id'] not in achados or n['precoNum'] < achados[n['id']]['precoNum']):
                    achados[n['id']] = n
        lista = None
        if respondeu:  # o limite vale para cada item (senão os acessórios baratos tiram os consoles da lista)
            por_item = {}
            for n in achados.values():
                por_item.setdefault(n['item'], []).append(n)
            lista = [n for it, l in por_item.items()
                     for n in _cortar(l, max(ITENS[it].get('max_loja', MAX_POR_LOJA), MAX_ZOOM if fn is zoom else 0))]
        msg = (f'{len(lista)} anúncios' if lista else 'respondeu, mas sem anúncios do item') if respondeu else 'loja recusou a busca (proteção anti-robô) ou não respondeu'
        st[f'{rotulo}: {nome}'] = {'estado': 'ok' if respondeu else 'falhou', 'msg': msg, 'itens': len(lista or []), 'segundos': round(time.time() - t0)}
        log.info('games %-24s %s (%s) em %ds', nome, 'ok' if respondeu else 'falhou', msg, time.time() - t0)
        return nome, prefixo, lista

    res = await asyncio.gather(*(uma(*l) for l in LOJAS))
    for nome, prefixo, lista in res:
        dela = [a for a in anteriores if a['id'].startswith(f"g-{a.get('item', '')}-{prefixo}")]
        if lista is None:
            for a in dela:  # loja não respondeu: fica a coleta anterior, marcada (e revista pela classificação atual)
                a = _revisar(a)
                if a is None:
                    continue
                a['precoAntigo'] = True
                a['specs'] = dict(a.get('specs') or {}, **{'Fonte do preço': f'Preço da coleta de {data_ant}: {nome} não respondeu nesta atualização.'})
                final.append(a)
            resumo[nome] = {'estado': 'falhou', 'itens': 0, 'mantidos': len(dela)}
        else:
            final.extend(lista)
            resumo[nome] = {'estado': 'ok', 'itens': len(lista)}
    # o mesmo anúncio pode vir de duas buscas: fica um só
    unicos = {}
    for n in final:
        unicos.setdefault(n['id'], n)
    return list(unicos.values()), resumo
