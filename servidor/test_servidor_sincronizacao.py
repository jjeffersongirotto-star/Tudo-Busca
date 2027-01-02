"""A sincronização com o GitHub ao ligar e a coleta nunca rodam ao mesmo tempo (as duas gravam o BANCO e o dados.json)."""
import asyncio
import os
import tempfile
import threading
import time
import unittest

os.environ.setdefault('PASTA_DADOS', tempfile.mkdtemp(prefix='tudo-busca-teste-'))

import app as servidor  # noqa: E402
from coleta.banco import Banco  # noqa: E402


class TesteSincronizacao(unittest.TestCase):
    def setUp(self):
        self.orig = (servidor.sincronizar_github, servidor._coletar_em_thread, servidor.liberar_memoria, dict(servidor._sinc))
        servidor.liberar_memoria = lambda: None

    def tearDown(self):
        servidor.sincronizar_github, servidor._coletar_em_thread, servidor.liberar_memoria, sinc = self.orig
        servidor._sinc.clear()
        servidor._sinc.update(sinc)

    def test_coleta_espera_a_sincronizacao_de_quando_liga(self):
        eventos = []

        async def sinc_lenta(forcar=False):
            eventos.append(('sinc-inicio', forcar))
            await asyncio.sleep(0.2)
            eventos.append(('sinc-fim', forcar))

        def coleta_falsa(categoria, estado):
            eventos.append(('coleta', categoria))
            return {}

        servidor.sincronizar_github = sinc_lenta
        servidor._coletar_em_thread = coleta_falsa

        async def cenario():
            servidor._trava = asyncio.Lock()   # trava do loop deste teste
            t1 = asyncio.create_task(servidor.sincronizar_ao_ligar())
            await asyncio.sleep(0.01)          # o keepalive/⟳ dispara a coleta enquanto a sincronização ainda roda
            t2 = asyncio.create_task(servidor.coletar('games'))
            await asyncio.gather(t1, t2)
        asyncio.run(cenario())
        nomes = [e[0] for e in eventos]
        self.assertLess(nomes.index('sinc-fim'), nomes.index('coleta'), eventos)
        self.assertEqual(eventos[0], ('sinc-inicio', True))

    def test_ao_ligar_pula_se_uma_coleta_acabou_de_sincronizar(self):
        chamadas = []

        async def sinc(forcar=False):
            chamadas.append(forcar)
        servidor.sincronizar_github = sinc

        async def cenario():
            servidor._trava = asyncio.Lock()
            await servidor.sincronizar_ao_ligar()
        servidor._sinc['em'] = time.time() - 60      # coleta sincronizou há 1 min
        asyncio.run(cenario())
        self.assertEqual(chamadas, [])
        servidor._sinc['em'] = time.time() - 700     # há mais de 10 min: sincroniza (forçada)
        asyncio.run(cenario())
        self.assertEqual(chamadas, [True])

    def test_sincronizacao_que_falha_nao_conta_como_feita(self):
        class Falha:
            def __init__(self, *a, **k):
                raise OSError('sem rede')
        orig = servidor.httpx.AsyncClient
        servidor.httpx.AsyncClient = Falha
        try:
            servidor._sinc['em'] = 0.0
            asyncio.run(self.orig[0](forcar=True))
            self.assertEqual(servidor._sinc['em'], 0.0)   # a próxima coleta tenta de novo
        finally:
            servidor.httpx.AsyncClient = orig


class TesteBancoTravado(unittest.TestCase):
    def test_mesclar_espera_quem_esta_usando_o_banco(self):
        with tempfile.TemporaryDirectory() as t:
            b = Banco(os.path.join(t, 'banco.json'))
            fim = []
            with b._trava:   # outra thread (a coleta) está salvando
                th = threading.Thread(target=lambda: fim.append(b.mesclar({'produtos': {'x': {'nome': 'X', 'vistoUltimo': '2027-01-01'}}})))
                th.start()
                time.sleep(0.1)
                self.assertEqual(fim, [])   # esperou
            th.join(2)
            self.assertEqual(fim, [1])
            b.salvar()
            self.assertEqual(Banco(os.path.join(t, 'banco.json')).resumo()['produtos'], 1)


if __name__ == '__main__':
    unittest.main()
