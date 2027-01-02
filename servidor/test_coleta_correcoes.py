"""Testes das correções da coleta (jan/2027): escapes do Mercado Livre, móveis "Painel TV", console destravado/caixa aberta,
painel QNED/OLED/Nano grudado no modelo, carcaça de controle, cupom de post antigo e a trava de publicação.
Os títulos e endereços são de anúncios reais do ramo dados-coleta (01/01/2027)."""
import asyncio
import json
import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from coleta import games
from coleta.categorias import classificar, classificar_item
from coleta.checar_publicacao import checar, main as checar_main
from coleta.pecas import RUIM as RUIM_PECAS
from coleta.orquestrador import _cupons
from coleta.tvs import classificar_tv


class TesteMercadoLivre(unittest.TestCase):
    def test_desfaz_escapes_de_url_e_nome(self):
        self.assertEqual(games._limpar_json(r'https://www.mercadolivre.com.br\u002Fplaystation-5\u002Fp\u002FMLB57083347'),
                         'https://www.mercadolivre.com.br/playstation-5/p/MLB57083347')
        self.assertEqual(games._limpar_json(r'Ps5 Playstation 5 Leitor De Mídia Física + Jogo Fifa\u002F Fc 26'),
                         'Ps5 Playstation 5 Leitor De Mídia Física + Jogo Fifa/ Fc 26')
        self.assertEqual(games._limpar_json(r'Switch Neon 6.2\" \/ azul'), 'Switch Neon 6.2" / azul')
        self.assertEqual(games._limpar_json('Texto sem escape'), 'Texto sem escape')

    def test_texto_ja_gravado_cortado_no_escape(self):
        # coletas antigas gravaram 'Nintendo Switch Neon 6.2\' (o regex parava no \" do JSON)
        self.assertEqual(games._limpar_json('Nintendo Switch Neon 6.2\\'), 'Nintendo Switch Neon 6.2')

    def test_emoji_escapado_e_surrogate_solto(self):
        casos = {
            r'Switch \uD83D\uDE00 novo': 'Switch \U0001F600 novo',            # par completo (caminho normal)
            'Switch \\uD83D\\uDE00 cortado\\': 'Switch \U0001F600 cortado',   # par completo no plano B (escape cortado)
            'Switch \\uD83D cortado\\': 'Switch  cortado',                    # metade solta no plano B: some
            r'Switch \uDE00 solto': 'Switch  solto',                          # metade solta no caminho normal: some
        }
        for entrada, esperado in casos.items():
            saida = games._limpar_json(entrada)
            self.assertEqual(saida, esperado, entrada)
            json.dumps({'nome': saida}, ensure_ascii=False).encode('utf-8')   # não pode dar UnicodeEncodeError

    def test_leitor_da_pagina(self):
        html = ('<script>{"polycard":{"unique_id":"x","metadata":{"id":"MLB123","product_id":"MLB9"},'
                r'"url":"www.mercadolivre.com.br\u002Fnintendo-switch-neon\u002Fp\u002FMLB2013743055","components":[{"type":"title",'
                r'"title":{"text":"Nintendo Switch Neon 6.2\" 32GB c\u002F Joy-Con"}},{"price":{"current_price":{"value":2063.5}}}]}}</script>')

        class Http:
            async def get(self, *a, **k):
                return html
        r = asyncio.run(games.mercadolivre(Http(), 'nintendo switch'))
        self.assertEqual(r[0]['url'], 'https://www.mercadolivre.com.br/nintendo-switch-neon/p/MLB2013743055')
        self.assertEqual(r[0]['nome'], 'Nintendo Switch Neon 6.2" 32GB c/ Joy-Con')
        self.assertEqual(r[0]['preco'], 2063.5)


class TesteTVs(unittest.TestCase):
    def test_moveis_painel_nao_sao_tv(self):
        for n in ['Painel Tv 50 Polegadas Conrado Cinamomo Off-white', 'Painel Jaspe Para Tv 65 Polegadas Off White Nature Ripado',
                  'Painel Suspenso Para Tv Até 65 Polegadas Zeus Naturalle Off White',
                  'Painel de TV Sala de Reunião MDF 120CM Cinza Sagrado F5 Office para TV Até 50 Polegadas',
                  'Rack Para Tv 55 Polegadas Branco', 'Estante Home Para Tv 65 Polegadas', 'Suporte Articulado Tv 32 a 75 Polegadas']:
            self.assertIsNone(classificar_tv(n), n)

    def test_painel_da_tela_continua_tv(self):
        for n in ['Smart Tv Toshiba QLED 4k 55 " Com Painel Antirreflexo, Processador De Ai Zr, Som Aprimorado Por Ai, Modo Game 55m450ss Bivolt',
                  'Smart tv tela painel led 43 tronos', 'Smart TV LG 55" 4K painel IPS webOS', 'Smart TV 50" painel VA 4K Samsung']:
            self.assertIsNotNone(classificar_tv(n), n)

    def test_tipo_de_tela_grudado_no_modelo(self):
        painel = lambda n: classificar_tv(n)['campos']['tvPainel']
        self.assertEqual(painel('Smart TV 4K 55 LG QNED73 Portal de Games Processador AI &alpha;7 Ger8 4K Super Upscaling'), 'QNED')
        self.assertEqual(painel('Smart TV LG 50QNED70BSA 50" 4K'), 'QNED')
        self.assertEqual(painel('Smart TV LG 50QNED70BSA 50" QNED Mini LED 4K Ultra HD'), 'Mini LED')
        self.assertEqual(painel('Smart TV LG 55" OLED55C4 4K 120Hz'), 'OLED')
        self.assertEqual(painel('Smart TV LG 43NANO80 43" 4K'), 'NanoCell')
        self.assertEqual(painel('Smart TV 43 HiQLED 4K Hisense 43Q6QVV HDR10+'), 'QLED')
        self.assertEqual(painel('Smart Tv Samsung 50" Crystal UHD 4K'), 'LED')
        self.assertEqual(painel('Smart TV Samsung 55" Neo QLED 4K'), 'Mini LED')
        self.assertEqual(painel('Smart TV Philco 32" HD LED'), 'LED')


class TesteConsoles(unittest.TestCase):
    def test_destravado_caixa_aberta_nao_entram(self):
        for item, n in [('console-ps5', 'Playstation 5 Pro 2tb Destravado + Gta Vi Novo'),
                        ('console-ps5', 'Console PlayStation 5 Slim com Mídia Física, 1 TB, 2 Jogos e Controle DualSense (Novo com caixa aberta)'),
                        ('console-switch', 'Nintendo Switch Desbloqueado'),
                        ('console-xbox', 'Microsoft Xbox One X 1TB Project Scorpio Edition cor preto (Novo com caixa aberta)')]:
            self.assertIsNone(classificar(item, n, 5000), n)

    def test_condicao_so_no_endereco(self):
        n = 'Nintendo Switch Lite Hdh-001(aus) 32gb Cor Padrão Coral 2019 Coral'
        self.assertIsNotNone(classificar('console-switch', n, 1184))
        self.assertIsNone(classificar('console-switch', n, 1184,
                                      'https://www.mercadolivre.com.br/refurbished-gaming-console-nintendo-switch-lite-coral-55/p/MLB2064417826'))
        self.assertIsNone(classificar('console-switch', 'Nintendo Switch Neon 6.2', 2063,
                                      'https://www.mercadolivre.com.br/nintendo-switch-neon-62-excelente-recondicionado/p/MLB2013743055'))
        # console novo com endereço comum continua
        self.assertTrue(classificar('console-ps5', 'Playstation 5 1TB Slim Disk - Pacote Astro Bot E Gran Turismo 7 Branco', 5999,
                                    'https://www.mercadolivre.com.br/playstation-5-1tb-slim-disk/p/MLB57083347')['original'])

    def test_desbloqueado_em_pecas_nao_e_condicao(self):
        # processador "desbloqueado" (multiplicador livre) é novo: a palavra só vale nos games
        self.assertFalse(classificar.__globals__['_condicao_ruim']('pc-processador', 'https://loja.com/processador-intel-i5-desbloqueado/p'))
        self.assertTrue(classificar.__globals__['_condicao_ruim']('pc-processador', 'https://loja.com/processador-intel-i5-usado/p'))

    def test_anuncio_mantido_da_coleta_anterior_e_revisto(self):
        velho = {'id': 'g-console-ps5-ml-MLBU1', 'secao': 'games', 'sub': 'consoles', 'item': 'console-ps5', 'loja': 'Mercado Livre',
                 'nome': 'Ps5 Pro 2tb Destravado Via App Webkit Autoloader', 'precoNum': 8499.0, 'original': True,
                 'url': r'https://www.mercadolivre.com.br\u002Fps5-pro-2tb-destravado\u002Fup\u002FMLBU6054936838'}
        self.assertIsNone(games._revisar(velho))
        bom = dict(velho, nome=r'Sony Playstation 5 Digital Astro Bot \u002F Gran Turismo 7 2025', precoNum=3999.0,
                   url=r'https://www.mercadolivre.com.br\u002Fsony-playstation-5-digital\u002Fp\u002FMLB1', specs={'Anúncio (título)': 'x'})
        r = games._revisar(bom)
        self.assertEqual(r['nome'], 'Sony Playstation 5 Digital Astro Bot / Gran Turismo 7 2025')
        self.assertEqual(r['url'], 'https://www.mercadolivre.com.br/sony-playstation-5-digital/p/MLB1')
        self.assertEqual(r['specs']['Anúncio (título)'], r['nome'])
        self.assertEqual(r['modelo'], 'PS5 Digital')

    def test_tv_mantida_movel_sai(self):
        self.assertIsNone(games._revisar({'id': 'g-tv-vtex-webcontinental-1', 'item': 'tv', 'nome': 'Painel Tv 65 Polegadas Sintra Cinamomo Off White',
                                          'precoNum': 889.67, 'url': 'https://www.webcontinental.com.br/painel-tv-65/p'}))


class TesteCarcaca(unittest.TestCase):
    def test_carcaca_de_controle_vai_para_acessorios(self):
        n = 'Controlador ExtremeRate PS5 Edge com acabamento decorativo rosa'
        self.assertIsNone(classificar('controle-ps5', n, 270.72))
        item, info = classificar_item('controle-ps5', n, 270.72)
        self.assertEqual(item, 'acessorio-ps')
        self.assertEqual(info['modelo'], 'Capa / case')
        self.assertFalse(info['original'])

    def test_controle_de_verdade_continua(self):
        item, info = classificar_item('controle-ps5', 'Controle DualSense Edge Sony PS5 Branco', 1299)
        self.assertEqual((item, info['modelo']), ('controle-ps5', 'DualSense Edge'))

    def test_montar_usa_o_item_novo(self):
        from coleta.categorias import ITENS
        n = games._montar({'id': 'zb-1', 'loja': 'Zoom', 'nome': 'Controlador ExtremeRate PS5 Edge com acabamento decorativo rosa',
                           'url': 'https://www.zoom.com.br/lead?oid=1', 'preco': 270.72}, 'controle-ps5', ITENS['controle-ps5'], '02/01/2027')
        self.assertEqual((n['id'], n['item'], n['sub']), ('g-acessorio-ps-zb-1', 'acessorio-ps', 'acessorios'))


class TesteCuponsDePost(unittest.TestCase):
    HOJE = datetime(2027, 1, 2, 10, 0)

    def cupom(self, **k):
        return dict({'codigo': 'ESQUENTA10', 'loja': 'KaBuM!', 'fonte': 'Post no X', 'ativo': True,
                     'validade': 'não informada – Visto em 05/10/2026 20:48 (BRT)'}, **k)

    def test_post_antigo_sem_validade_deixa_de_ser_ativo(self):
        c = _cupons([self.cupom()], self.HOJE)[0]
        self.assertFalse(c['ativo'])
        self.assertIn('05/10/2026', c['status'])

    def test_post_recente_continua(self):
        self.assertTrue(_cupons([self.cupom(validade='não informada – Visto em 20/12/2026 10:00 (BRT)')], self.HOJE)[0]['ativo'])

    def test_reconfirmado_pela_coleta_continua(self):
        self.assertTrue(_cupons([self.cupom(coletado='02/01/2027')], self.HOJE)[0]['ativo'])

    def test_sem_data_nenhuma_continua(self):
        # cupons de afiliado da Dell (Cuponomia) não têm data: não há prova de que venceram
        self.assertTrue(_cupons([self.cupom(codigo='AFFCUPONOMIANB', fonte='Cuponomia', validade='não informado')], self.HOJE)[0]['ativo'])

    def test_validade_futura_vale_mais(self):
        self.assertTrue(_cupons([self.cupom(validade='Até 30/01/2027 · Visto em 01/10/2026')], self.HOJE)[0]['ativo'])


class TesteRuimPecasTvs(unittest.TestCase):
    def test_caixa_aberta_e_refurb_saem(self):
        for n in ('Smart TV LG 55" QNED 4K (Novo com caixa aberta)', 'SSD Samsung 990 Pro 2TB Certified Refurbished',
                  'Monitor Dell 27" Refurb'):
            self.assertTrue(RUIM_PECAS.search(n), n)

    def test_nao_tira_produto_novo(self):
        for n in ('Caixa de Som JBL Go 3', 'Headset HyperX Cloud II', 'Processador AMD Ryzen 7 7800X3D (desbloqueado)',
                  'Smart TV Samsung 50" Crystal UHD 4K'):
            self.assertFalse(RUIM_PECAS.search(n), n)


class TesteChecarPublicacao(unittest.TestCase):
    def dados(self, produtos, ativos, inativos=0):
        return {'produtos': [{'id': str(i)} for i in range(produtos)],
                'cupons': [{'ativo': True}] * ativos + [{'ativo': False}] * inativos}

    def test_normal_publica(self):
        self.assertEqual(checar(self.dados(1000, 700), self.dados(980, 690)), [])

    def test_queda_de_produtos(self):
        p = checar(self.dados(1000, 700), self.dados(600, 700))
        self.assertTrue(p and 'produtos' in p[0])

    def test_queda_de_cupons_ativos(self):
        p = checar(self.dados(1000, 700), self.dados(1000, 300, 400))
        self.assertTrue(p and 'cupons' in p[0])

    def test_vazio_ou_invalido(self):
        self.assertTrue(checar(self.dados(1000, 700), {'produtos': []}))
        self.assertTrue(checar(self.dados(1000, 700), []))
        with tempfile.TemporaryDirectory() as t:
            base, novo = Path(t, 'base.json'), Path(t, 'novo.json')
            base.write_text(json.dumps(self.dados(10, 5)))
            novo.write_text('{"produtos": [')
            self.assertEqual(checar_main(['x', str(base), str(novo)]), 1)
            novo.write_text('')
            self.assertEqual(checar_main(['x', str(base), str(novo)]), 1)
            novo.write_text(json.dumps(self.dados(10, 5)))
            self.assertEqual(checar_main(['x', str(base), str(novo)]), 0)
            self.assertEqual(checar_main(['x', str(Path(t, 'nao-existe.json')), str(novo)]), 0)   # 1ª publicação

    def test_cupom_que_venceu_na_base_nao_conta_como_queda(self):
        # a base (última publicação) tinha 10 cupons ativos, 8 com validade 01/01/2027; hoje (02/01) eles venceram.
        # Antes a comparação via 10 -> 2 (80% de queda) e bloqueava para sempre, porque a base só muda quando publica.
        hoje = datetime(2027, 1, 2, 12, 0)
        vencem = [{'codigo': f'V{i}', 'ativo': True, 'validade': 'Até 01/01/2027'} for i in range(8)]
        ficam = [{'codigo': f'F{i}', 'ativo': True, 'validade': 'Até 30/01/2027', 'coletado': True} for i in range(2)]
        base = {'produtos': [{'id': '1'}] * 10, 'cupons': vencem + ficam}
        novo = {'produtos': [{'id': '1'}] * 10, 'cupons': ficam}
        self.assertEqual(checar(base, novo, hoje), [])
        self.assertTrue(base['cupons'][0]['ativo'])   # não mexe no dict lido
        # cupom de post antigo (regra dos 45 dias) também não conta
        velhos = [{'codigo': f'P{i}', 'ativo': True, 'validade': 'não informado · Visto em 01/10/2026'} for i in range(8)]
        self.assertEqual(checar({'produtos': base['produtos'], 'cupons': velhos + ficam}, novo, hoje), [])
        # queda de verdade continua bloqueando
        bons = [{'codigo': f'B{i}', 'ativo': True, 'coletado': True} for i in range(8)]
        self.assertTrue(checar({'produtos': base['produtos'], 'cupons': bons + ficam}, novo, hoje))

    def _rodar(self, base, novo, *extra):
        with tempfile.TemporaryDirectory() as t:
            b, n, saida = Path(t, 'base.json'), Path(t, 'novo.json'), Path(t, 'saida')
            b.write_text(json.dumps(base))
            n.write_text(novo if isinstance(novo, str) else json.dumps(novo))
            antes = os.environ.get('GITHUB_OUTPUT')
            os.environ['GITHUB_OUTPUT'] = str(saida)
            try:
                codigo = checar_main(['x', str(b), str(n), *extra])
            finally:
                if antes is None:
                    os.environ.pop('GITHUB_OUTPUT')
                else:
                    os.environ['GITHUB_OUTPUT'] = antes
            texto = saida.read_text() if saida.exists() else ''
            linhas = dict(l.split('=', 1) for l in texto.splitlines())
            self.ultimo_motivo = linhas.get('motivo')
            return codigo, f"publicar={linhas['publicar']}\n" if 'publicar' in linhas else ''

    def test_bloqueio_nao_falha_o_passo_e_forcar_publica(self):
        base, caiu = self.dados(1000, 700), self.dados(600, 700)
        self.assertEqual(self._rodar(base, caiu), (0, 'publicar=false\n'))                 # sem e-mail de falha
        self.assertIn('produtos caíram de 1000 para 600', self.ultimo_motivo)              # motivo vai para o aviso (issue)
        self.assertEqual(self._rodar(base, caiu, '--forcar'), (0, 'publicar=true\n'))
        self.assertIn('à força', self.ultimo_motivo)
        self.assertEqual(self._rodar(base, self.dados(990, 690)), (0, 'publicar=true\n'))
        self.assertEqual(self.ultimo_motivo, '')

    def test_forcar_nao_publica_json_ruim(self):
        base = self.dados(1000, 700)
        for ruim in ('{"produtos": [', '', json.dumps({'produtos': []}), '[]'):
            self.assertEqual(self._rodar(base, ruim, '--forcar'), (1, 'publicar=false\n'), ruim)
            self.assertTrue(self.ultimo_motivo)
            self.assertNotIn('\n', self.ultimo_motivo)


if __name__ == '__main__':
    unittest.main()
