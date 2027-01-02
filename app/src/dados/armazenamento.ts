/** Guarda no aparelho (AsyncStorage; no navegador vira localStorage). As chaves são as mesmas da página antiga,
 *  então quem já usava o site no mesmo endereço mantém favoritos, seleção e a cópia offline. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { Dados } from '@/logica/tipos';
import { valido } from '@/logica/dados';
import { SELECAO_PADRAO, type Selecao } from '@/logica/secoes';
import { compactar, descompactar, jsonAscii, paraBase64, deBase64 } from './compacta';

export const CHAVES = {
  cache: 'buscadorDell_dadosCache',
  favoritos: 'buscadorDell_favoritos',
  vistos: 'buscadorDell_idsVistos',
  selecao: 'tudoBusca_selecao',
  dicaFechada: 'tb_dica_fechada',
  naoFuncionou: 'tb_cupons_nao_funcionaram',
} as const;

/** Promessa com tempo limite: no Android, ler um item muito grande do AsyncStorage pode nunca responder (o app ficava em
 *  "Carregando…" para sempre). Passado o tempo, segue como se não houvesse nada guardado. */
const comLimite = <T,>(p: Promise<T>, ms: number, padrao: T) =>
  Promise.race([p, new Promise<T>(r => setTimeout(() => r(padrao), ms))]);

async function lerJSON<T>(chave: string, ms = 4000): Promise<T | null> {
  try {
    const s = await comLimite(AsyncStorage.getItem(chave), ms, null);
    return s ? JSON.parse(s) as T : null;
  } catch { return null; }
}
async function gravarJSON(chave: string, v: unknown) {
  // gravação também com tempo limite: se o armazenamento travar, o app segue (só não guarda desta vez)
  try { await comLimite(AsyncStorage.setItem(chave, JSON.stringify(v)), 4000, undefined); } catch { /* cheio ou indisponível */ }
}

/* Cópia offline: JSON inteiro, compactado (deflate + base64, ver compacta.ts) e dividido em pedaços de até TAM_PEDACO
 * caracteres, porque o AsyncStorage do Android falha ou trava ao ler um item de ~2 MB ou mais (CursorWindow).
 * Um índice diz quais pedaços valem. Gravação segura: grava os pedaços novos (com nome novo), troca o índice por último e
 * só então apaga os antigos; se algo falhar no meio, o índice antigo continua apontando para a cópia antiga inteira. */
/** Na web, o site antigo (cupons-dell.html em "/") e o app ("/novo") ficam no mesmo endereço e dividem o localStorage:
 *  a chave CHAVES.cache é a cópia offline do site antigo. Lá o app só LÊ essa chave, nunca apaga nem grava por cima.
 *  No nativo a chave é só do app (versões antigas gravavam nela) e pode ser apagada. */
const podeApagarCacheAntigo = () => Platform.OS !== 'web';

export const CHAVE_INDICE = 'tb_cache_indice';
export const TAM_PEDACO = 500_000;
const chavePedaco = (id: string, i: number) => `tb_cache_p_${id}_${i}`;
interface Indice { v: 1; id: string; pedacos: number; tamanho: number }

/** Como comLimite, mas diz como terminou: 'ok', 'cheio' (sem espaço), 'erro' ou 'tempo' (não respondeu). */
type Resultado = 'ok' | 'cheio' | 'erro' | 'tempo';
const SEM_ESPACO = /quota|full|space|disk|exceed/i;
const resultado = (p: Promise<unknown>, ms = 4000) =>
  comLimite<Resultado>(p.then(() => 'ok', (e: unknown) => SEM_ESPACO.test(String((e as Error)?.message ?? e)) ? 'cheio' : 'erro'), ms, 'tempo');

async function lerIndice(): Promise<Indice | null> {
  const i = await lerJSON<Indice>(CHAVE_INDICE);
  return i && i.v === 1 && typeof i.id === 'string' && Number.isInteger(i.pedacos) && i.pedacos > 0 && Number.isInteger(i.tamanho) ? i : null;
}
const apagarPedacos = (i: Indice | null) =>
  i ? comLimite(AsyncStorage.multiRemove(Array.from({length: i.pedacos}, (_, k) => chavePedaco(i.id, k))).catch(() => {}), 4000, undefined) : Promise.resolve();

async function lerCompactado(): Promise<Dados | null> {
  const ind = await lerIndice();
  if (!ind) return null;
  try {
    const partes: string[] = [];
    for (let k = 0; k < ind.pedacos; k++) {
      const p = await comLimite(AsyncStorage.getItem(chavePedaco(ind.id, k)), 5000, null);
      if (!p) throw new Error('pedaço ausente');
      partes.push(p);
    }
    const b64 = partes.join('');
    if (b64.length !== ind.tamanho) throw new Error('tamanho diferente');
    const d = JSON.parse(await descompactar(deBase64(b64))) as Dados;
    if (valido(d)) return d;
  } catch { /* corrompida: apaga abaixo */ }
  await comLimite(AsyncStorage.removeItem(CHAVE_INDICE).catch(() => {}), 4000, undefined);
  await apagarPedacos(ind);
  return null;
}

/** A cópia offline guardada (compactada; se não houver, a do formato antigo, sem compactar). Se faltar pedaço, estiver
 *  corrompida ou não vier a tempo, é apagada e o app segue com a cópia embutida (semente). */
export const lerCache = async (): Promise<Dados | null> => {
  const c = await lerCompactado();
  if (c) return c;
  const d = await lerJSON<Dados>(CHAVES.cache, 5000);
  if (valido(d)) return d;
  if (podeApagarCacheAntigo()) AsyncStorage.removeItem(CHAVES.cache).catch(() => {});
  return null;
};

/** Grava os pedaços sob um nome novo; devolve quantos, ou o motivo da falha (nesse caso apaga os que chegou a gravar). */
async function gravarPedacos(id: string, b64: string): Promise<number | Resultado> {
  const n = Math.max(1, Math.ceil(b64.length / TAM_PEDACO));
  for (let k = 0; k < n; k++) {
    const r = await resultado(AsyncStorage.setItem(chavePedaco(id, k), b64.slice(k * TAM_PEDACO, (k + 1) * TAM_PEDACO)));
    if (r !== 'ok') { await apagarPedacos({v: 1, id, pedacos: k + 1, tamanho: 0}); return r; }
  }
  return n;
}

/** Pedaços que sobraram de uma gravação interrompida (app fechado no meio): apaga tudo que não é da cópia atual. */
async function apagarSobras(idAtual: string) {
  try {
    const todas = await comLimite(AsyncStorage.getAllKeys(), 4000, [] as readonly string[]);
    const sobras = todas.filter(k => k.startsWith('tb_cache_p_') && !k.startsWith(`tb_cache_p_${idAtual}_`));
    if (sobras.length) await comLimite(AsyncStorage.multiRemove(sobras), 4000, undefined);
  } catch { /* ignora */ }
}

/** Uma gravação por vez (duas ao mesmo tempo poderiam deixar pedaços perdidos). */
let fila: Promise<void> = Promise.resolve();
export const guardarCache = (d: Dados): Promise<void> => (fila = fila.then(() => gravarCache(d)));

async function gravarCache(d: Dados) {
  try {
    const b64 = paraBase64(await compactar(jsonAscii(d)));
    const antigo = await lerIndice();
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let n = await gravarPedacos(id, b64);
    if (n === 'cheio' && antigo) {
      // sem espaço para as duas cópias ao mesmo tempo (localStorage tem ~5 MB): libera a antiga e tenta de novo
      await comLimite(AsyncStorage.removeItem(CHAVE_INDICE).catch(() => {}), 4000, undefined);
      await apagarPedacos(antigo);
      n = await gravarPedacos(id, b64);
    }
    if (typeof n !== 'number') return; // outra falha: a cópia anterior continua valendo
    const ind: Indice = {v: 1, id, pedacos: n, tamanho: b64.length};
    if (await resultado(AsyncStorage.setItem(CHAVE_INDICE, JSON.stringify(ind))) !== 'ok') { await apagarPedacos(ind); return; }
    if (antigo && antigo.id !== id) await apagarPedacos(antigo);
    // a cópia do formato antigo (JSON sem compactar) já não é necessária — só no nativo (na web é do site antigo)
    if (podeApagarCacheAntigo()) await comLimite(AsyncStorage.removeItem(CHAVES.cache).catch(() => {}), 4000, undefined);
    await apagarSobras(id);
  } catch { /* cheio ou indisponível: segue sem guardar */ }
}
export const lerFavoritos = async () => new Set(await lerJSON<string[]>(CHAVES.favoritos) || []);
export const guardarFavoritos = (f: Set<string>) => gravarJSON(CHAVES.favoritos, [...f]);
export const lerVistos = () => lerJSON<string[]>(CHAVES.vistos);
export const guardarVistos = (ids: string[]) => gravarJSON(CHAVES.vistos, ids);
export const lerSelecao = async (): Promise<Selecao> => ({...SELECAO_PADRAO, ...(await lerJSON<Selecao>(CHAVES.selecao) || {})});
export const guardarSelecao = (s: Selecao) => gravarJSON(CHAVES.selecao, s);
export const lerNaoFuncionou = async () => new Set(await lerJSON<string[]>(CHAVES.naoFuncionou) || []);
export const guardarNaoFuncionou = (s: Set<string>) => gravarJSON(CHAVES.naoFuncionou, [...s]);
export const lerTexto = async (k: string) => { try { return await comLimite(AsyncStorage.getItem(k), 4000, null); } catch { return null; } };
export const gravarTexto = async (k: string, v: string) => { try { await comLimite(AsyncStorage.setItem(k, v), 4000, undefined); } catch { /* ignora */ } };
