const BUSINESS_TIMEZONE = 'America/Sao_Paulo';

type WallClock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function dateParts(value: string | Date): Pick<WallClock, 'year' | 'month' | 'day'> {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (match) {
      return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function wallClockAt(instant: Date): WallClock {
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
  };
}

function timezoneOffsetAt(instant: Date): number {
  const local = wallClockAt(instant);
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second)
    - Math.floor(instant.getTime() / 1000) * 1000;
}

function wallClockAsUtc(value: WallClock): number {
  return Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute, value.second);
}

function parseBusinessDateTime(date: string | Date, time: string): Date {
  const parts = dateParts(date);
  const [hour = '0', minute = '0', second = '0'] = time.split(':');
  const wallClock: WallClock = {
    ...parts,
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
  };
  const wallClockMs = wallClockAsUtc(wallClock);

  // Inspect offsets on both sides of nearby transitions. São Paulo wall times
  // can be missing in a spring-forward gap or occur twice during a rollback.
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 6) {
    offsets.add(timezoneOffsetAt(new Date(wallClockMs + hours * 60 * 60 * 1000)));
  }

  const candidates = [...offsets].map(offset => new Date(wallClockMs - offset));
  const exact = candidates.filter(candidate => wallClockAsUtc(wallClockAt(candidate)) === wallClockMs);
  if (exact.length > 0) {
    // For an ambiguous wall time, choose the earlier of its two instants.
    return new Date(Math.min(...exact.map(candidate => candidate.getTime())));
  }

  // For a nonexistent wall time, shift forward by the DST gap. This selects
  // the candidate whose rendered wall time is the nearest time after the input.
  const shiftedForward = candidates
    .map(candidate => ({ candidate, localMs: wallClockAsUtc(wallClockAt(candidate)) }))
    .filter(result => result.localMs > wallClockMs)
    .sort((a, b) => a.localMs - b.localMs || a.candidate.getTime() - b.candidate.getTime());
  if (shiftedForward.length > 0) return shiftedForward[0].candidate;

  // Defensive fallback for timezone data that provides no forward candidate.
  return new Date(wallClockMs - timezoneOffsetAt(new Date(wallClockMs)));
}

/** Treat PostgreSQL date fields as São Paulo calendar dates, not UTC instants. */
export function parseCaixaDate(value: string | Date): Date {
  const { year, month, day } = dateParts(value);
  return new Date(Date.UTC(year, month - 1, day));
}

export function parseCaixaDateTime(date: string | Date, time: string): Date {
  return parseBusinessDateTime(date, time);
}

export function formatCaixaDate(date: string | Date): string {
  const { year, month, day } = dateParts(date);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function formatCaixaDateTime(date: string | Date, time?: string): string {
  const parsed = time ? parseBusinessDateTime(date, time) : new Date(date);
  return parsed.toLocaleString('pt-BR', { timeZone: BUSINESS_TIMEZONE });
}

export function formatCaixaOpenDuration(
  date: string | Date,
  time: string,
  now: Date = new Date(),
): string {
  const openedAt = parseBusinessDateTime(date, time);
  const diff = now.getTime() - openedAt.getTime();
  const elapsedHours = Math.floor(diff / (1000 * 60 * 60));
  const elapsedMinutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${elapsedHours}h ${elapsedMinutes}min`;
}
