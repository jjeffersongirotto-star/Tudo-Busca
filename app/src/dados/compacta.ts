/** Compacta texto (JSON) para guardar no aparelho: deflate (fflate, só JavaScript) + base64.
 *  Tudo em pedaços, com pausas entre eles, para não congelar a tela enquanto compacta os ~6 MB de ofertas.
 *  Antes de compactar, os caracteres fora do ASCII viram \uXXXX (continua sendo o mesmo JSON): assim 1 caractere = 1 byte,
 *  e não depende de TextEncoder/TextDecoder (o Hermes do Android pode não ter o TextDecoder). */
import { Deflate, Inflate } from 'fflate';

const PEDACO = 256 * 1024;
const pausa = () => new Promise<void>(r => setTimeout(r, 0));

/** JSON só com ASCII (JSON.parse devolve exatamente o mesmo valor). */
export const jsonAscii = (v: unknown) =>
  JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const INV = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) INV[B64.charCodeAt(i)] = i;

export function paraBase64(u: Uint8Array): string {
  const partes: string[] = [];
  let s = '';
  const n = u.length;
  for (let i = 0; i < n; i += 3) {
    const a = u[i], b = i + 1 < n ? u[i + 1] : 0, c = i + 2 < n ? u[i + 2] : 0;
    const x = (a << 16) | (b << 8) | c;
    s += B64[x >> 18] + B64[(x >> 12) & 63] + (i + 1 < n ? B64[(x >> 6) & 63] : '=') + (i + 2 < n ? B64[x & 63] : '=');
    if (s.length >= 8192) { partes.push(s); s = ''; }
  }
  partes.push(s);
  return partes.join('');
}

/** Lança erro se o texto não for base64 válido (cópia corrompida). */
export function deBase64(s: string): Uint8Array {
  if (s.length % 4) throw new Error('base64 inválido');
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array(s.length / 4 * 3 - pad);
  let j = 0;
  for (let i = 0; i < s.length; i += 4) {
    const c0 = INV[s.charCodeAt(i)], c1 = INV[s.charCodeAt(i + 1)];
    const c2 = s[i + 2] === '=' ? 0 : INV[s.charCodeAt(i + 2)], c3 = s[i + 3] === '=' ? 0 : INV[s.charCodeAt(i + 3)];
    if ((c0 | c1 | c2 | c3) < 0 || c0 === undefined || c1 === undefined || c2 === undefined || c3 === undefined) throw new Error('base64 inválido');
    const x = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[j++] = x >> 16;
    if (j < out.length) out[j++] = (x >> 8) & 255;
    if (j < out.length) out[j++] = x & 255;
  }
  return out;
}

const juntar = (partes: Uint8Array[]) => {
  const total = partes.reduce((t, p) => t + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
};

/** Texto ASCII → bytes compactados (deflate cru, nível 6). */
export async function compactar(ascii: string): Promise<Uint8Array> {
  const saida: Uint8Array[] = [];
  const d = new Deflate({level: 6}, (p) => { saida.push(p); });
  for (let i = 0; i < ascii.length; i += PEDACO) {
    const fim = Math.min(ascii.length, i + PEDACO);
    const u = new Uint8Array(fim - i);
    for (let k = i; k < fim; k++) u[k - i] = ascii.charCodeAt(k);
    d.push(u, fim === ascii.length);
    await pausa();
  }
  if (!ascii.length) d.push(new Uint8Array(0), true);
  return juntar(saida);
}

/** Bytes compactados → texto ASCII. Lança erro se estiverem corrompidos. */
export async function descompactar(z: Uint8Array): Promise<string> {
  const partes: string[] = [];
  let terminou = false;
  const inf = new Inflate((p, final) => {
    for (let i = 0; i < p.length; i += 8192) partes.push(String.fromCharCode.apply(null, p.subarray(i, i + 8192) as unknown as number[]));
    if (final) terminou = true;
  });
  for (let i = 0; i < z.length; i += PEDACO) {
    inf.push(z.subarray(i, Math.min(z.length, i + PEDACO)), i + PEDACO >= z.length);
    await pausa();
  }
  if (!terminou) throw new Error('dados compactados incompletos');
  return partes.join('');
}
