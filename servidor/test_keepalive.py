"""Testes do ping que mantém o Render acordado (não sobe o servidor)."""
import unittest
from datetime import datetime, timezone

import keepalive


class TesteKeepalive(unittest.TestCase):
    def test_desligado_local_sem_env(self):
        self.assertFalse(keepalive.ativo({}))

    def test_ligado_no_render(self):
        self.assertTrue(keepalive.ativo({'RENDER': 'true'}))

    def test_keepalive_0_vence_o_render(self):
        self.assertFalse(keepalive.ativo({'RENDER': 'true', 'KEEPALIVE': '0'}))

    def test_keepalive_1_liga_local(self):
        self.assertTrue(keepalive.ativo({'KEEPALIVE': '1'}))

    def test_url_padrao(self):
        self.assertEqual(keepalive.url_status({}), 'https://tudo-busca.onrender.com/api/status')

    def test_url_do_render(self):
        self.assertEqual(
            keepalive.url_status({'RENDER_EXTERNAL_URL': 'https://tudo-busca.onrender.com/'}),
            'https://tudo-busca.onrender.com/api/status',
        )

    def test_intervalo_padrao_e_invalido(self):
        self.assertEqual(keepalive._int_env('KEEPALIVE_INTERVALO', 600, {}), 600)
        self.assertEqual(keepalive._int_env('KEEPALIVE_INTERVALO', 600, {'KEEPALIVE_INTERVALO': 'abc'}), 600)
        self.assertEqual(keepalive._int_env('KEEPALIVE_ESPERA', 60, {'KEEPALIVE_ESPERA': '45'}), 45)

    def test_janelas_padrao(self):
        self.assertEqual(keepalive.janelas({}), [(8, 9), (12, 13), (16, 17), (20, 21)])
        self.assertEqual(keepalive.janelas({'KEEPALIVE_JANELAS': '7-8, x, 9-5'}), [(7, 8)])

    def test_janela_em_horario_de_brasilia(self):
        utc = lambda h, m=0: datetime(2026, 12, 8, h, m, tzinfo=timezone.utc)
        self.assertEqual(keepalive.janela_atual(utc(11, 0), {}), (8, 9))     # 8:00 Brasília
        self.assertEqual(keepalive.janela_atual(utc(11, 59), {}), (8, 9))
        self.assertIsNone(keepalive.janela_atual(utc(12, 0), {}))            # 9:00
        self.assertEqual(keepalive.janela_atual(utc(23, 30), {}), (20, 21))  # 20:30
        self.assertIsNone(keepalive.janela_atual(utc(3, 0), {}))             # meia-noite


if __name__ == '__main__':
    unittest.main()
