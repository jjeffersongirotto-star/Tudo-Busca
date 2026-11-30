/** Games: nota de oferta = preço comparado com o preço típico (mediana) do mesmo modelo. */
import type { Produto } from './tipos';
import { r1 } from './formato';
import { notaTV, cbBrutoTV, ehTV } from './tv';

export const OFERTA = {fator: 2.5, minimoAnuncios: 3};   // 20% abaixo do típico = 100; no típico = 50; 20% acima = 0
export const grupoG = (n: Produto) => `${n.item}|${n.grupo || (n.original ? n.modelo : 'Compatível (outra marca)')}`;

export interface RefG { mediana: number; min: number; qtd: number }
export interface NotaG { nota: number | null; pct?: number; ref?: RefG; motivo?: string }

export function calcularOfertas(jogos: Produto[]): {ref: Record<string, RefG>; notas: Map<string, NotaG>} {
  const ref: Record<string, RefG> = {}, notas = new Map<string, NotaG>(), grupos: Record<string, number[]> = {};
  for (const n of jogos) if (n.precoNum && !n.kit && !n.precoAntigo) (grupos[grupoG(n)] = grupos[grupoG(n)] || []).push(n.precoNum);
  for (const [k, v] of Object.entries(grupos)) {
    v.sort((a, b) => a - b);
    const m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    ref[k] = {mediana: m, min: v[0], qtd: v.length};
  }
  for (const n of jogos) {
    const r = ref[grupoG(n)];
    if (!n.precoNum || !r || r.qtd < OFERTA.minimoAnuncios || n.kit) {
      notas.set(n.id, {nota: null, ref: r, motivo: n.kit ? 'kit (vem com outro item): não dá para comparar' : 'poucos anúncios do mesmo modelo para comparar'});
      continue;
    }
    const pct = (r.mediana - n.precoNum) / r.mediana * 100;
    notas.set(n.id, {nota: r1(Math.max(0, Math.min(100, 50 + pct * OFERTA.fator))), pct: r1(pct), ref: r});
  }
  return {ref, notas};
}

export type FiltroGId = 'gModelo' | 'gTamanho' | 'gRes' | 'gMarca' | 'gLoja';
const polegadas = (n: Produto) => Number(n.telaPol) || 0;
const ordemRes = (r: string) => { const i = ['8K', '4K', 'Full HD', 'HD'].indexOf(r); return i < 0 ? 99 : i; };   // "Não informada" por último
/** Filtros dos games. Nas TVs: Modelo = tipo de tela (LED, QLED, OLED…), e Tamanho/Resolução à parte (só aparecem nas TVs). */
export const FILTROS_G: {id: FiltroGId; rotulo: string; fn: (n: Produto) => string; todos: string; ordem?: (a: string, b: string) => number}[] = [
  {id: 'gModelo', rotulo: 'Modelo', fn: n => ehTV(n) ? n.tvPainel || 'LED' : n.modelo || 'Não identificado', todos: 'Todos'},
  {id: 'gTamanho', rotulo: 'Tamanho', fn: n => ehTV(n) && polegadas(n) ? `${polegadas(n)}"` : '', todos: 'Todos', ordem: (a, b) => parseFloat(a) - parseFloat(b)},
  {id: 'gRes', rotulo: 'Resolução', fn: n => ehTV(n) ? n.tvRes || 'Não informada' : '', todos: 'Todas',
    ordem: (a, b) => ordemRes(a) - ordemRes(b)},
  {id: 'gMarca', rotulo: 'Marca', fn: n => n.marca || 'Sem marca conhecida', todos: 'Todas'},
  {id: 'gLoja', rotulo: 'Loja', fn: n => n.loja || '', todos: 'Todas'},
];
export const OPCOES_G = {
  gPreco: [['', 'Qualquer'], ['150', 'até R$ 150'], ['250', 'até R$ 250'], ['350', 'até R$ 350'], ['400', 'até R$ 400'], ['450', 'até R$ 450'], ['500', 'até R$ 500'], ['700', 'até R$ 700'], ['1000', 'até R$ 1.000'], ['1500', 'até R$ 1.500'], ['2000', 'até R$ 2.000'], ['2500', 'até R$ 2.500'], ['3000', 'até R$ 3.000'],
    ['3500', 'até R$ 3.500'], ['4000', 'até R$ 4.000'], ['5000', 'até R$ 5.000'], ['7000', 'até R$ 7.000'], ['10000', 'até R$ 10.000']],
  // games: sem nota de oferta (o aparelho é igual em toda loja; só o preço muda) → padrão = menor preço
  gOrdem: [['cupom', 'Menor preço com cupom (padrão)'], ['asc', 'Menor preço (sem cupom)'], ['desc', 'Maior desconto'], ['pdesc', 'Maior preço']],
  // TVs têm nota para games (logica/tv.ts): padrão = custo-benefício, como nos computadores
  gOrdemTV: [['cb', 'Melhor custo-benefício (padrão)'], ['nota', 'Melhor nota para games'], ['cupom', 'Menor preço com cupom'], ['asc', 'Menor preço (sem cupom)'], ['pdesc', 'Maior preço']],
} as const;

export type OrdemG = 'oferta' | 'cupom' | 'asc' | 'desc' | 'pdesc' | 'nota' | 'cb';
export interface EstadoFiltrosG { sel: Partial<Record<FiltroGId, string>>; gPreco: string; gOrdem: OrdemG; gOrdemTV: OrdemG; gOriginal: boolean; gSemKit: boolean }
export const FILTROS_G_PADRAO: EstadoFiltrosG = {sel: {}, gPreco: '', gOrdem: 'cupom', gOrdemTV: 'cb', gOriginal: true, gSemKit: false};
/** ordem válida (quem tinha "Melhor oferta" guardado passa para "Menor preço") */
export const ordemG = (e: EstadoFiltrosG, tv = false): OrdemG => tv
  ? (OPCOES_G.gOrdemTV.some(([v]) => v === e.gOrdemTV) ? e.gOrdemTV : 'cb')
  : (OPCOES_G.gOrdem.some(([v]) => v === e.gOrdem) ? e.gOrdem : 'cupom');

export function opcoesFiltrosG(base: Produto[]): Record<FiltroGId, {v: string; n: number}[]> {
  const out = {} as Record<FiltroGId, {v: string; n: number}[]>;
  for (const f of FILTROS_G) {
    const vals = [...new Set(base.map(f.fn).filter(Boolean))].sort(f.ordem || ((a, b) => a.localeCompare(b, 'pt-BR')));
    out[f.id] = vals.map(v => ({v, n: base.filter(n => f.fn(n) === v).length}));
  }
  return out;
}

export function filtradosG(produtos: Produto[], notas: Map<string, NotaG>, e: EstadoFiltrosG, precoCupom?: (n: Produto) => number): Produto[] {
  // Tamanho/Resolução só existem nas TVs: escolhidos lá, não esvaziam a lista ao voltar para controles ou consoles
  let l = produtos.filter(n => FILTROS_G.every(f => !e.sel[f.id] || f.fn(n) === e.sel[f.id] || (!f.fn(n) && (f.id === 'gTamanho' || f.id === 'gRes'))));
  const preco = +e.gPreco || 0;
  if (preco) l = l.filter(n => n.precoNum != null && n.precoNum <= preco);
  if (e.gOriginal) l = l.filter(n => n.original);
  if (e.gSemKit) l = l.filter(n => !n.kit);
  const nota = (n: Produto) => notas.get(n.id)?.nota ?? -1;
  const pc = (n: Produto) => (precoCupom ? precoCupom(n) : n.precoNum ?? 1e12);
  const cmp = {
    oferta: (a: Produto, b: Produto) => nota(b) - nota(a) || (a.precoNum ?? 1e12) - (b.precoNum ?? 1e12),
    cupom: (a: Produto, b: Produto) => (precoCupom ? precoCupom(a) - precoCupom(b) : 0) || (a.precoNum ?? 1e12) - (b.precoNum ?? 1e12),
    asc: (a: Produto, b: Produto) => (a.precoNum ?? 1e12) - (b.precoNum ?? 1e12),
    desc: (a: Produto, b: Produto) => (b.descontoPct ?? -1) - (a.descontoPct ?? -1) || (a.precoNum ?? 1e12) - (b.precoNum ?? 1e12),
    pdesc: (a: Produto, b: Produto) => (b.precoNum ?? -1) - (a.precoNum ?? -1),
    nota: (a: Produto, b: Produto) => notaTV(b).total - notaTV(a).total || pc(a) - pc(b),
    cb: (a: Produto, b: Produto) => cbBrutoTV(b, pc(b)) - cbBrutoTV(a, pc(a)) || pc(a) - pc(b),
  }[e.gOrdem || 'cupom'];
  return [...l].sort(cmp);
}
