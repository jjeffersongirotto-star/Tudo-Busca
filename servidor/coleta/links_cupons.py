"""Produtos de cada cupom: abre o link do cupom no Méliuz (redirecionar2/oferta/ID → página da campanha na loja) e
anota os códigos dos produtos que aparecem lá. Na KaBuM! quase todo cupom é de UM produto ou de uma campanha
("produtos participantes, acesse o link"): com a lista, o app mostra o cupom só nesses produtos, como confirmado.

Campos gravados no cupom:
  linkDestino   URL final (sem parâmetros de rastreio)
  linkTipo      'produtos' (lista de produtos), 'site' (página inicial/loja toda) ou 'desconhecido'
  produtosLink  códigos dos produtos da página (só quando linkTipo == 'produtos')
  linkParcial   a campanha tem mais produtos do que os lidos (fora da lista não quer dizer que não vale)
  linkVisto     data (AAAA-MM-DD) em que o link foi conferido; refeito uma vez por dia
"""
import asyncio
import logging
import re
from urllib.parse import unquote, urlparse, urlunparse

from .util import next_data, percorrer

log = logging.getLogger('coleta')

LOJAS_COM_LINK = {'KaBuM!': 'kabum.com.br'}
MAX_POR_COLETA = 45       # links conferidos por coleta (os outros ficam para a próxima)
MAX_PRODUTOS = 400
MAX_PAGINAS = 6
VERSAO = 2               # muda quando a leitura melhora: os links já conferidos são refeitos
_PRODUTO = re.compile(r'/produto/(\d+)')


def _limpa(url):
    p = urlparse(url)
    return urlunparse((p.scheme, p.netloc, p.path, '', '', ''))


def _url_da_loja(html, dominio):
    """Link para a loja dentro de uma página intermediária (redirecionamento por JS/meta refresh ou de afiliado)."""
    for bruto in (html, unquote(html), unquote(unquote(html))):
        m = re.search(r'https?://(?:www\.)?' + re.escape(dominio) + r'[^\s"\'<>\\]*', bruto)
        if m:
            return m.group(0)
    return ''


def _codigos(nd):
    """Códigos dos produtos no __NEXT_DATA__ (dicts com 'code' e preço, como na busca)."""
    vistos = []
    for d in percorrer(nd):
        if 'code' in d and d.get('name') and ('priceWithDiscount' in d or 'price' in d):
            c = str(d['code'])
            if c.isdigit() and c not in vistos:
                vistos.append(c)
    return vistos


async def _abrir(http, url):
    """(url final, html) seguindo redirecionamentos; (None, None) se falhar."""
    try:
        async with http._sem(url):
            r = await http.cli.get(url)
        return str(r.url), (r.text if r.status_code in (200, 206) else '')
    except Exception as e:  # rede, timeout
        log.info('link de cupom %s: %s', url[:100], type(e).__name__)
        return None, None


async def _resolver(http, c, dominio):
    final, html = await _abrir(http, c['link'])
    if final is None:
        return None
    # página intermediária (Méliuz/afiliado) que leva à loja: segue o link para a loja que estiver nela
    if dominio not in urlparse(final).netloc:
        alvo = _url_da_loja(unquote(final), dominio) or _url_da_loja(html or '', dominio)
        if not alvo:
            return {'linkDestino': _limpa(final), 'linkTipo': 'desconhecido'}
        final, html = await _abrir(http, alvo)
        if final is None:
            return None
    caminho = urlparse(final).path.rstrip('/')
    out = {'linkDestino': _limpa(final)}
    m = _PRODUTO.search(caminho)
    if m:
        return {**out, 'linkTipo': 'produtos', 'produtosLink': [m.group(1)]}
    if caminho in ('', '/cupons', '/cupom'):
        return {**out, 'linkTipo': 'site'}
    cods = _da_pagina(html)
    if not cods:
        return {**out, 'linkTipo': 'desconhecido'}
    # campanha com mais de uma página (a 1ª traz 60 produtos): lê as seguintes até acabar
    parcial = False
    if len(cods) >= 40:
        base = _limpa(final)
        for pg in range(2, MAX_PAGINAS + 1):
            _, h = await _abrir(http, f'{base}?page_number={pg}&page_size=60')
            novos = [c for c in _da_pagina(h or '') if c not in cods]
            if h is None or not novos:
                break
            cods += novos
            if len(cods) >= MAX_PRODUTOS:
                break
        else:
            parcial = True
        parcial = parcial or len(cods) >= MAX_PRODUTOS
    r = {**out, 'linkTipo': 'produtos', 'produtosLink': cods[:MAX_PRODUTOS]}
    return {**r, 'linkParcial': True} if parcial else r


def _da_pagina(html):
    nd = next_data(html or '')
    cods = _codigos(nd) if nd else []
    return cods or list(dict.fromkeys(re.findall(r'/produto/(\d+)', html or '')))   # sem JSON: códigos nos links


async def vincular(http, cupons, hoje_iso):
    """Confere os links dos cupons ativos (uma vez por dia por cupom). Altera os cupons; devolve um resumo."""
    fila = [c for c in cupons if c.get('ativo') is not False and c.get('link') and c.get('loja') in LOJAS_COM_LINK
            and (c.get('linkVisto') != hoje_iso or c.get('linkV') != VERSAO)]
    fila.sort(key=lambda c: c.get('linkVisto') or '')   # nunca conferidos primeiro
    fila = fila[:MAX_POR_COLETA]
    res = await asyncio.gather(*(_resolver(http, c, LOJAS_COM_LINK[c['loja']]) for c in fila))
    resumo = {}
    for c, r in zip(fila, res):
        if r is None:
            continue
        for k in ('linkDestino', 'linkTipo', 'produtosLink', 'linkParcial'):
            c.pop(k, None)
        c.update(r)
        c['linkVisto'] = hoje_iso
        c['linkV'] = VERSAO
        resumo[r['linkTipo']] = resumo.get(r['linkTipo'], 0) + 1
        log.info('link do cupom %s %s → %s (%s, %d produtos)', c['loja'], c.get('codigo'), r['linkDestino'][:90], r['linkTipo'],
                 len(r.get('produtosLink') or []))
    return {'conferidos': len(fila), **resumo}
