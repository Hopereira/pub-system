export type AnalyticsPeriod =
  | 'hoje'
  | 'ontem'
  | '7d'
  | '15d'
  | '30d'
  | '90d'
  | 'mes_atual'
  | 'mes_anterior'
  | 'ano_atual'
  | 'personalizado';

const BUSINESS_TIMEZONE = 'America/Sao_Paulo';

function businessDateParts(date: Date): [number, number, number] {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return [get('year'), get('month'), get('day')];
}

function dateKey(date: Date): string {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

export function getAnalyticsPeriodDateRange(
  period: AnalyticsPeriod,
  now: Date = new Date(),
): { dataInicio: string; dataFim: string } {
  const [year, month, day] = businessDateParts(now);
  const today = new Date(Date.UTC(year, month - 1, day));
  const inicio = new Date(today);
  const fim = new Date(today);

  switch (period) {
    case 'ontem':
      inicio.setUTCDate(inicio.getUTCDate() - 1);
      fim.setTime(inicio.getTime());
      break;
    case '7d':
      inicio.setUTCDate(inicio.getUTCDate() - 7);
      break;
    case '15d':
      inicio.setUTCDate(inicio.getUTCDate() - 15);
      break;
    case '30d':
      inicio.setUTCDate(inicio.getUTCDate() - 30);
      break;
    case '90d':
      inicio.setUTCDate(inicio.getUTCDate() - 90);
      break;
    case 'mes_atual':
      inicio.setUTCDate(1);
      break;
    case 'mes_anterior':
      inicio.setUTCDate(0);
      inicio.setUTCDate(1);
      fim.setUTCDate(0);
      break;
    case 'ano_atual':
      inicio.setUTCMonth(0, 1);
      break;
    case 'hoje':
    case 'personalizado':
    default:
      break;
  }

  return { dataInicio: dateKey(inicio), dataFim: dateKey(fim) };
}
