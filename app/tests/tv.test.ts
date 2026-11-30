import { describe, expect, it } from 'vitest';
import { notaTV, cbBrutoTV } from '../src/logica/tv';
import { filtradosG, FILTROS_G_PADRAO } from '../src/logica/ofertas';
import { mudarSelecao, SELECAO_PADRAO } from '../src/logica/secoes';
import type { Produto } from '../src/logica/tipos';

const tv = (id: string, preco: number, x: Partial<Produto>) => ({id, nome: 'Smart TV ' + id, secao: 'games', sub: 'tvs', item: 'tv', original: true, precoNum: preco, ...x}) as Produto;
const oled = tv('oled', 8999, {telaPol: 65, tvRes: '4K', tvPainel: 'OLED', tvHz: 120, tvGame: ['HDMI 2.1', 'VRR', 'ALLM']});
const led = tv('led', 2599, {telaPol: 55, tvRes: '4K', tvPainel: 'LED'});
const qled = tv('qled', 2199, {telaPol: 50, tvRes: '4K', tvPainel: 'QLED', tvHz: 120});

describe('TVs', () => {
  it('nota para games pelo que o anúncio informa', () => {
    expect(notaTV(oled).total).toBe(40 + 22 + 13 + 10 + 9);
    expect(notaTV(led).total).toBe(12 + 5 + 13 + 0 + 7);
    expect(notaTV(qled).total).toBe(25 + 22 + 13 + 0 + 5);
  });
  it('custo-benefício = nota por R$ 1.000; ordem padrão das TVs', () => {
    expect(cbBrutoTV(qled, 2199)).toBeGreaterThan(cbBrutoTV(oled, 8999));
    const l = filtradosG([oled, led, qled], new Map(), {...FILTROS_G_PADRAO, gOrdem: FILTROS_G_PADRAO.gOrdemTV});
    expect(l.map(n => n.id)).toEqual(['qled', 'led', 'oled']);
    expect(filtradosG([oled, led, qled], new Map(), {...FILTROS_G_PADRAO, gOrdem: 'nota'}).map(n => n.id)).toEqual(['oled', 'qled', 'led']);
  });
  it('Games › TVs seleciona o item TV', () => {
    expect(mudarSelecao({...SELECAO_PADRAO, secao: 'games', sub: 'consoles', item: 'console-ps5'}, {sub: 'tvs'})).toEqual({secao: 'games', sub: 'tvs', item: 'tv'});
  });
});

describe('filtros das TVs', () => {
  it('modelo = tipo de tela; tamanho e resolução à parte, em ordem', async () => {
    const {opcoesFiltrosG, filtradosG, FILTROS_G_PADRAO} = await import('../src/logica/ofertas');
    const tv = (id: string, pol: number, painel: string, res: string) => ({id, item: 'tv', secao: 'games', nome: id, telaPol: pol, tvPainel: painel, tvRes: res, modelo: `${pol}" ${res} ${painel}`, precoNum: 1000, original: true}) as never;
    const l = [tv('a', 55, 'QLED', '4K'), tv('b', 32, 'LED', 'Full HD'), tv('c', 100, 'LED', '4K')];
    const op = opcoesFiltrosG(l);
    expect(op.gModelo.map(o => o.v)).toEqual(['LED', 'QLED']);
    expect(op.gTamanho.map(o => o.v)).toEqual(['32"', '55"', '100"']);
    expect(op.gRes.map(o => o.v)).toEqual(['4K', 'Full HD']);
    expect(filtradosG(l, new Map(), {...FILTROS_G_PADRAO, sel: {gTamanho: '55"'}}).map(n => (n as {id: string}).id)).toEqual(['a']);
    const ctl = {id: 'x', item: 'controle-ps5', secao: 'games', nome: 'Controle', modelo: 'DualSense', precoNum: 300, original: true} as never;
    expect(filtradosG([ctl], new Map(), {...FILTROS_G_PADRAO, sel: {gTamanho: '55"'}}).length).toBe(1);
    expect(opcoesFiltrosG([ctl]).gTamanho).toEqual([]);
  });
});
