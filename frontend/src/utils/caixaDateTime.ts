/** Treat PostgreSQL date fields as calendar dates, not UTC instants. */
export function parseCaixaDate(value: string | Date): Date {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }

  return value instanceof Date ? new Date(value) : new Date(value);
}

export function parseCaixaDateTime(date: string | Date, time: string): Date {
  const parsed = parseCaixaDate(date);
  const [hours = '0', minutes = '0', seconds = '0'] = time.split(':');
  parsed.setHours(Number(hours), Number(minutes), Number(seconds), 0);
  return parsed;
}

export function formatCaixaDate(date: string | Date): string {
  return parseCaixaDate(date).toLocaleDateString('pt-BR');
}

export function formatCaixaDateTime(date: string | Date, time?: string): string {
  const parsed = time ? parseCaixaDateTime(date, time) : new Date(date);
  return parsed.toLocaleString('pt-BR');
}

export function formatCaixaOpenDuration(
  date: string | Date,
  time: string,
  now: Date = new Date(),
): string {
  const openedAt = parseCaixaDateTime(date, time);
  const diff = now.getTime() - openedAt.getTime();
  const elapsedHours = Math.floor(diff / (1000 * 60 * 60));
  const elapsedMinutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${elapsedHours}h ${elapsedMinutes}min`;
}
