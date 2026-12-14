type DateValue = Date | string | undefined;
const BUSINESS_TIMEZONE = 'America/Sao_Paulo';

type LocalDateTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

function localDateTimeAt(instant: Date): LocalDateTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
    millisecond: instant.getUTCMilliseconds(),
  };
}

function wallClockAsUtc(value: LocalDateTime): number {
  return Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute, value.second, value.millisecond);
}

function timezoneOffsetAt(instant: Date): number {
  const local = localDateTimeAt(instant);
  return wallClockAsUtc(local) - instant.getTime();
}

/**
 * Resolve a São Paulo wall-clock time without relying on process.env.TZ.
 * At repeated instants, starts choose the earlier instant and ends choose the
 * later one to cover the entire civil day. Missing times shift forward by gap.
 */
function resolveBusinessWallClock(value: LocalDateTime, bound: 'start' | 'end'): Date {
  const wallClockMs = wallClockAsUtc(value);
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 6) {
    offsets.add(timezoneOffsetAt(new Date(wallClockMs + hours * 60 * 60 * 1000)));
  }

  const candidates = [...offsets].map(offset => new Date(wallClockMs - offset));
  const exact = candidates.filter(candidate => wallClockAsUtc(localDateTimeAt(candidate)) === wallClockMs);
  if (exact.length > 0) {
    const instants = exact.map(candidate => candidate.getTime());
    return new Date(bound === 'start' ? Math.min(...instants) : Math.max(...instants));
  }

  const shiftedForward = candidates
    .map(candidate => ({ candidate, localMs: wallClockAsUtc(localDateTimeAt(candidate)) }))
    .filter(result => result.localMs > wallClockMs)
    .sort((a, b) => a.localMs - b.localMs || a.candidate.getTime() - b.candidate.getTime());
  if (shiftedForward.length > 0) return shiftedForward[0].candidate;

  return new Date(wallClockMs - timezoneOffsetAt(new Date(wallClockMs)));
}

function resolveDateOnlyBound(date: string, bound: 'start' | 'end'): Date {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)!;
  return resolveBusinessWallClock({
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: bound === 'start' ? 0 : 23,
    minute: bound === 'start' ? 0 : 59,
    second: bound === 'start' ? 0 : 59,
    millisecond: bound === 'start' ? 0 : 999,
  }, bound);
}

function normalizeDateBound(value: DateValue, bound: 'start' | 'end'): Date | undefined {
  if (!value) return undefined;

  // Date objects and timestamp strings are instants, including UTC midnight.
  if (value instanceof Date) return value;

  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/.exec(value);

  if (!dateOnly) return new Date(value);
  return resolveDateOnlyBound(dateOnly[1], bound);
}

/**
 * Calendar-date filters cover the full day in the configured business timezone.
 * Explicit timestamps keep their instant semantics.
 */
export function normalizeAnalyticsDateFilters(filters: {
  dataInicio?: DateValue;
  dataFim?: DateValue;
}): { dataInicio?: Date; dataFim?: Date } {
  return {
    dataInicio: normalizeDateBound(filters.dataInicio, 'start'),
    dataFim: normalizeDateBound(filters.dataFim, 'end'),
  };
}
