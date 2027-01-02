/** Idade dos dados mostrados: avisa quando a última coleta é antiga (coleta parada ou cópia guardada/sem internet). */

/** A partir de quantas horas os preços contam como velhos. */
export const HORAS_VELHO = 6;

const HORA = 3600_000;

/**
 * Texto do aviso de dados velhos, ou '' quando não há o que avisar
 * (data ausente/inválida, no futuro, ou com menos de HORAS_VELHO horas).
 */
export function avisoIdade(ultimaAtualizacao: string | undefined | null, agora: number): string {
  const t = Date.parse(ultimaAtualizacao || '');
  if (!Number.isFinite(t) || !Number.isFinite(agora)) return '';
  const horas = Math.floor((agora - t) / HORA);
  if (horas < HORAS_VELHO) return '';
  const dias = Math.floor(horas / 24);
  const idade = dias >= 1 ? (dias === 1 ? '1 dia' : `${dias} dias`) : `${horas} horas`;
  return `Preços de há ${idade} — podem ter mudado. Toque em ⟳ para atualizar.`;
}
