import { describe, it, expect } from 'vitest';
import { avisoIdade, HORAS_VELHO } from '../src/logica/idadeDados';

const BASE = '2027-01-01T21:50:52-03:00';
const t0 = Date.parse(BASE);
const H = 3600_000;

describe('avisoIdade', () => {
  it('sem data válida não mostra nada', () => {
    expect(avisoIdade(undefined, t0)).toBe('');
    expect(avisoIdade(null, t0)).toBe('');
    expect(avisoIdade('', t0)).toBe('');
    expect(avisoIdade('ontem à noite', t0)).toBe('');
  });
  it('dados recentes (menos de 6 h) não mostram aviso', () => {
    expect(avisoIdade(BASE, t0)).toBe('');
    expect(avisoIdade(BASE, t0 + 30 * 60_000)).toBe('');
    expect(avisoIdade(BASE, t0 + (HORAS_VELHO * H) - 1)).toBe('');
  });
  it('data no futuro (relógio do celular atrasado) não mostra aviso', () => {
    expect(avisoIdade(BASE, t0 - 10 * H)).toBe('');
  });
  it('a partir de 6 h mostra as horas', () => {
    expect(avisoIdade(BASE, t0 + 6 * H)).toBe('Preços de há 6 horas — podem ter mudado. Toque em ⟳ para atualizar.');
    expect(avisoIdade(BASE, t0 + 23 * H + 59 * 60_000)).toContain('há 23 horas');
  });
  it('a partir de 24 h mostra os dias', () => {
    expect(avisoIdade(BASE, t0 + 24 * H)).toContain('há 1 dia —');
    expect(avisoIdade(BASE, t0 + 47 * H)).toContain('há 1 dia —');
    expect(avisoIdade(BASE, t0 + 72 * H + 5 * H)).toContain('há 3 dias —');
  });
  it('respeita o fuso da data (ISO com -03:00 e em UTC dão o mesmo resultado)', () => {
    const agora = t0 + 7 * H;
    expect(avisoIdade('2027-01-02T00:50:52Z', agora)).toBe(avisoIdade(BASE, agora));
  });
});
