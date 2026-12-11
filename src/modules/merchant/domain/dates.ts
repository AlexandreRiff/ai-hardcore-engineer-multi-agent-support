/** Datas do lojista sempre no fuso de São Paulo. Dia em formato `YYYY-MM-DD`. */
export const MERCHANT_TIME_ZONE = 'America/Sao_Paulo';

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: MERCHANT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: MERCHANT_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function todayInSaoPaulo(now: Date = new Date()): string {
  return dayFormatter.format(now);
}

export function addDays(day: string, amount: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return date.toISOString().slice(0, 10);
}

/** `2026-12-07` → `07/12/2026`. */
export function formatDay(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

/** Instante → `07/12/2026 16:48`, no fuso de São Paulo. */
export function formatDateTime(at: Date): string {
  return `${formatDay(todayInSaoPaulo(at))} ${timeFormatter.format(at)}`;
}

/** Instante a partir de um dia e hora locais de São Paulo (UTC-3, sem horário de verão). */
export function saoPauloInstant(day: string, time: string): Date {
  return new Date(`${day}T${time}:00-03:00`);
}
