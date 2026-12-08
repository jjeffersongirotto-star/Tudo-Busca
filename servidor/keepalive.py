"""Ping periódico na URL pública para o Render não dormir — só nas janelas de atualização.

O plano gratuito do Render tem 750 h/mês para a conta toda; ficar acordado 24 h gasta quase tudo.
Por isso o servidor só se mantém acordado nas janelas (horário de Brasília) de KEEPALIVE_JANELAS,
padrão 8-9, 12-13, 16-17 e 20-21. O workflow manter-acordado.yml acorda o servidor no começo de cada
janela; aqui o servidor se mantém acordado até o fim dela e roda uma coleta. Fora das janelas não pinga:
o Render dorme ~15 min depois do último acesso (o ⟳ do app acorda de novo, demora até 1 min).

O ping precisa sair e voltar pela URL pública (não por localhost), para o
proxy do Render contar como tráfego e manter o serviço acordado.
Só liga no Render (env RENDER) ou com KEEPALIVE=1; KEEPALIVE=0 desliga.
"""
import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger('servidor')

URL_PADRAO = 'https://tudo-busca.onrender.com'
CAMINHO = '/api/status'


def ativo(env=None):
    env = os.environ if env is None else env
    k = str(env.get('KEEPALIVE', '')).strip()
    if k == '0':
        return False
    if k == '1':
        return True
    return bool(env.get('RENDER'))


def url_status(env=None):
    env = os.environ if env is None else env
    base = (env.get('RENDER_EXTERNAL_URL') or URL_PADRAO).rstrip('/')
    return f'{base}{CAMINHO}'


BRASILIA = timezone(timedelta(hours=-3))   # sem horário de verão desde 2019
JANELAS_PADRAO = '8-9,12-13,16-17,20-21'


def janelas(env=None):
    """[(hora_inicio, hora_fim), ...] de KEEPALIVE_JANELAS ('8-9,12-13'); entradas inválidas são ignoradas."""
    env = os.environ if env is None else env
    out = []
    for parte in str(env.get('KEEPALIVE_JANELAS') or JANELAS_PADRAO).split(','):
        try:
            a, b = (int(x) for x in parte.strip().split('-'))
        except ValueError:
            continue
        if 0 <= a < b <= 24:
            out.append((a, b))
    return out


def janela_atual(agora=None, env=None):
    """A janela (início, fim) em que o horário de Brasília está, ou None."""
    agora = (agora or datetime.now(timezone.utc)).astimezone(BRASILIA)
    for a, b in janelas(env):
        if a <= agora.hour < b:
            return (a, b)
    return None


def _int_env(nome, padrao, env=None):
    env = os.environ if env is None else env
    try:
        return max(1, int(env.get(nome, str(padrao))))
    except (TypeError, ValueError):
        return padrao


async def _pingar(ao_abrir=None):
    espera = _int_env('KEEPALIVE_ESPERA', 60)
    intervalo = _int_env('KEEPALIVE_INTERVALO', 600)
    await asyncio.sleep(espera)
    url = url_status()
    log.info('keepalive: ping em %s a cada %ss só nas janelas %s (Brasília)', url, intervalo, janelas())
    ultima = None   # (dia, janela) em que já rodou a coleta
    while True:
        j = janela_atual()
        if j:
            chave = (datetime.now(BRASILIA).date(), j)
            if ao_abrir and chave != ultima:
                ultima = chave
                log.info('keepalive: janela %02d-%02dh aberta, atualizando ofertas e cupons', *j)
                try:
                    ao_abrir()
                except Exception as e:
                    log.warning('keepalive: atualização da janela falhou: %s', e)
            try:
                async with httpx.AsyncClient(timeout=30, follow_redirects=True,
                                            headers={'User-Agent': 'tudo-busca-keepalive'}) as c:
                    r = await c.get(url)
                log.info('keepalive: %s → HTTP %s', url, r.status_code)
            except Exception as e:
                log.warning('keepalive falhou: %s', e)
        await asyncio.sleep(intervalo)


def iniciar(loop=None, ao_abrir=None):
    """Agenda o ping em segundo plano. Não bloqueia e não levanta exceção.
    ao_abrir(): chamada uma vez por janela (no 1º ciclo dentro dela), para atualizar os dados."""
    try:
        if not ativo():
            log.info('keepalive: desligado (só roda no Render, ou com KEEPALIVE=1)')
            return None
        loop = loop or asyncio.get_running_loop()
        return loop.create_task(_pingar(ao_abrir))
    except Exception as e:
        log.warning('keepalive não iniciou: %s', e)
        return None
