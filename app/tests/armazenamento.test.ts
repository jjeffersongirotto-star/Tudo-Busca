/// <reference types="node" />
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { DADOS } from './fixture';
import type { Dados } from '../src/logica/tipos';

/* AsyncStorage de mentira, em memória, com os limites reais:
 * - Android: ler um item com mais de ~2 MB falha (CursorWindow);
 * - navegador: localStorage guarda ~5 milhões de caracteres no total. */
const mem = new Map<string, string>();
const limites = {item: 2_000_000, total: 5_000_000, falharSet: null as null | ((k: string) => boolean)};
const totalUsado = () => [...mem].reduce((t, [k, v]) => t + k.length + v.length, 0);
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => {
      const v = mem.get(k);
      if (v && v.length > limites.item) throw new Error('Row too big to fit into CursorWindow');
      return v ?? null;
    },
    setItem: async (k: string, v: string) => {
      if (limites.falharSet?.(k)) throw new Error('falha simulada');
      if (totalUsado() - (mem.get(k)?.length ?? 0) + v.length + k.length > limites.total) throw new Error('QuotaExceededError');
      mem.set(k, v);
    },
    removeItem: async (k: string) => { mem.delete(k); },
    multiRemove: async (ks: readonly string[]) => { ks.forEach(k => mem.delete(k)); },
    getAllKeys: async () => [...mem.keys()],
  },
}));

/* Plataforma trocável por teste: na web o site antigo divide o localStorage com o app. */
const plataforma = vi.hoisted(() => ({OS: 'android' as string}));
vi.mock('react-native', () => ({Platform: plataforma}));

const { guardarCache, lerCache, CHAVES, CHAVE_INDICE, TAM_PEDACO } = await import('../src/dados/armazenamento');
const { carregarLocal } = await import('../src/dados/repositorio');

/** Dados reais (~6,7 MB) se TB_DADOS_REAIS apontar para um dados.json; senão, o retrato dos testes repetido até ~7 MB. */
const REAL = process.env.TB_DADOS_REAIS;
const temReal = !!REAL && existsSync(REAL);
const GRANDE: Dados = temReal ? JSON.parse(readFileSync(REAL!, 'utf8')) : {
  ...DADOS,
  produtos: Array.from({length: 7}, (_, r) => DADOS.produtos.map(p => ({...p, id: `${p.id}_${r}`}))).flat(),
};
const pedacos = () => [...mem.keys()].filter(k => k.startsWith('tb_cache_p_'));
const guardado = () => pedacos().reduce((t, k) => t + mem.get(k)!.length, 0);

beforeEach(() => { plataforma.OS = 'android'; mem.clear(); limites.item = 2_000_000; limites.total = 5_000_000; limites.falharSet = null; });

describe('cópia offline compactada', () => {
  it(`ida e volta idêntica com os dados ${temReal ? 'reais' : 'grandes de teste'}, em pedaços < 2 MB`, async () => {
    const json = JSON.stringify(GRANDE);
    expect(json.length).toBeGreaterThan(1_800_000); // o limite antigo descartava estes dados
    await guardarCache(GRANDE);
    const lido = await lerCache();
    expect(lido).not.toBeNull();
    expect(JSON.stringify(lido) === json).toBe(true);
    expect(lido!.produtos.length).toBe(GRANDE.produtos.length);
    expect(lido!.cupons.length).toBe(GRANDE.cupons.length);
    const ind = JSON.parse(mem.get(CHAVE_INDICE)!);
    expect(pedacos().length).toBe(ind.pedacos);
    expect(ind.tamanho).toBe(guardado());
    for (const k of pedacos()) expect(mem.get(k)!.length).toBeLessThanOrEqual(TAM_PEDACO);
    expect(guardado()).toBeLessThan(json.length / 4); // compactado: menos de 1/4 do original
    console.log(`JSON ${json.length} caracteres -> guardado ${guardado()} em ${pedacos().length} pedaço(s)`);
  });

  it('caracteres especiais (acentos, emoji, aspas) voltam iguais', async () => {
    const d: Dados = {cupons: [{id: 'ç', descricao: 'Ação "10%" 🎮 \u2028 \\ \u0000'}], produtos: [{id: 'á', nome: 'Café ☕ – 𝔘'}], ultimaAtualizacao: 'x'};
    await guardarCache(d);
    expect(JSON.stringify(await lerCache()) === JSON.stringify(d)).toBe(true);
  });

  it('gravar de novo troca a cópia e apaga os pedaços antigos', async () => {
    await guardarCache(GRANDE);
    const antes = pedacos();
    const menor: Dados = {...GRANDE, produtos: GRANDE.produtos.slice(0, 10)};
    await guardarCache(menor);
    expect(pedacos().some(k => antes.includes(k))).toBe(false);
    expect((await lerCache())!.produtos.length).toBe(10);
  });

  it('falha no meio da gravação mantém a cópia anterior inteira', async () => {
    await guardarCache(GRANDE);
    const ultimo = pedacos().length;
    let n = 0;
    limites.falharSet = k => k.startsWith('tb_cache_p_') && ++n === ultimo; // o último pedaço novo falha
    limites.total = 1e9; // não é falta de espaço: não deve apagar a antiga
    await guardarCache({...GRANDE, ultimaAtualizacao: 'nova'});
    expect(JSON.stringify(await lerCache()) === JSON.stringify(GRANDE)).toBe(true);
    expect(pedacos().length).toBe(ultimo); // os pedaços novos que chegaram a ser gravados foram apagados
  });

  it('sem espaço para duas cópias: troca a antiga pela nova', async () => {
    await guardarCache(GRANDE);
    limites.total = guardado() * 1.5; // cabe uma, não duas
    await guardarCache({...GRANDE, ultimaAtualizacao: 'nova'});
    expect((await lerCache())!.ultimaAtualizacao).toBe('nova');
  });

  it('falha ao gravar o índice não deixa pedaços perdidos e mantém a anterior', async () => {
    await guardarCache(GRANDE);
    const antes = pedacos();
    limites.falharSet = k => k === CHAVE_INDICE;
    await guardarCache({...GRANDE, produtos: GRANDE.produtos.slice(0, 5)});
    expect(pedacos().sort()).toEqual(antes.sort());
    expect((await lerCache())!.produtos.length).toBe(GRANDE.produtos.length);
  });

  it('no navegador (~5 MB no total) cabe, mesmo trocando uma cópia pela outra', async () => {
    plataforma.OS = 'web';
    mem.set('buscadorDell_favoritos', '[]');
    await guardarCache(GRANDE);
    await guardarCache({...GRANDE, ultimaAtualizacao: 'outra'});
    expect((await lerCache())!.ultimaAtualizacao).toBe('outra');
  });

  it('pedaço faltando ou corrompido → apaga e o app abre com a semente (sem travar)', async () => {
    await guardarCache(GRANDE);
    const [p0] = pedacos().sort();
    mem.set(p0, mem.get(p0)!.slice(0, -8) + 'AAAAAAAA');
    expect(await lerCache()).toBeNull();
    expect(mem.has(CHAVE_INDICE)).toBe(false);
    expect(pedacos()).toEqual([]);

    await guardarCache(GRANDE);
    mem.delete(pedacos()[0]);
    expect(await lerCache()).toBeNull();

    mem.set(CHAVE_INDICE, '{quebrado');
    expect(await lerCache()).toBeNull();
    const r = await carregarLocal(); // web: semente vazia; nativo: semente embutida
    expect(r.dados.produtos.length).toBe(0);
  });

  it('nativo: cópia do formato antigo (JSON sem compactar) ainda é lida e some depois da nova', async () => {
    const pequeno: Dados = {...DADOS, produtos: DADOS.produtos.slice(0, 20)};
    mem.set(CHAVES.cache, JSON.stringify(pequeno));
    expect((await lerCache())!.produtos.length).toBe(20);
    await guardarCache(GRANDE);
    expect(mem.has(CHAVES.cache)).toBe(false);
    expect((await lerCache())!.produtos.length).toBe(GRANDE.produtos.length);
  });

  it('nativo: cópia do formato antigo inválida é apagada', async () => {
    mem.set(CHAVES.cache, '{quebrado');
    expect(await lerCache()).toBeNull();
    await new Promise(r => setTimeout(r, 0));
    expect(mem.has(CHAVES.cache)).toBe(false);
  });

  it('web: a cópia do site antigo (mesma chave) nunca é apagada nem alterada', async () => {
    plataforma.OS = 'web';
    const pequeno = JSON.stringify({...DADOS, produtos: DADOS.produtos.slice(0, 20)});
    mem.set(CHAVES.cache, pequeno);
    expect((await lerCache())!.produtos.length).toBe(20);
    await guardarCache(GRANDE);
    expect(mem.get(CHAVES.cache)).toBe(pequeno);
    expect((await lerCache())!.produtos.length).toBe(GRANDE.produtos.length); // a nova (compactada) vale para o app
    await guardarCache({...GRANDE, ultimaAtualizacao: 'outra'});
    expect(mem.get(CHAVES.cache)).toBe(pequeno);
  });

  it('web: cópia do site antigo que o app não entende também fica intacta', async () => {
    plataforma.OS = 'web';
    mem.set(CHAVES.cache, '{quebrado');
    expect(await lerCache()).toBeNull();
    await new Promise(r => setTimeout(r, 0));
    expect(mem.get(CHAVES.cache)).toBe('{quebrado');
  });

  it('web sem espaço: não grava a nova, mantém a do site antigo e lê ela', async () => {
    plataforma.OS = 'web';
    const velho = JSON.stringify({...DADOS, produtos: DADOS.produtos.slice(0, 20)});
    mem.set(CHAVES.cache, velho);
    limites.total = totalUsado() + 1000; // quase nada livre
    await guardarCache(GRANDE);
    expect(mem.get(CHAVES.cache)).toBe(velho);
    expect(mem.has(CHAVE_INDICE)).toBe(false);
    expect(pedacos()).toEqual([]);
    expect((await lerCache())!.produtos.length).toBe(20);
  });

  it('pedaços que sobraram de gravação interrompida são apagados na próxima', async () => {
    mem.set('tb_cache_p_velho_0', 'lixo');
    await guardarCache(GRANDE);
    expect(mem.has('tb_cache_p_velho_0')).toBe(false);
  });

  it('duas gravações ao mesmo tempo não deixam sobras', async () => {
    await Promise.all([guardarCache(GRANDE), guardarCache({...GRANDE, ultimaAtualizacao: 'b'})]);
    const ind = JSON.parse(mem.get(CHAVE_INDICE)!);
    expect(pedacos().length).toBe(ind.pedacos);
    expect((await lerCache())!.ultimaAtualizacao).toBe('b');
  });
});
