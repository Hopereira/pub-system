import {
  formatCaixaDate,
  formatCaixaDateTime,
  formatCaixaOpenDuration,
  parseCaixaDateTime,
} from '../caixaDateTime';

describe('caixa date-only values', () => {
  const previousTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'UTC';
  });

  afterAll(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  it('keeps a PostgreSQL date on its local calendar day', () => {
    expect(formatCaixaDate('2026-12-13')).toBe('13/12/2026');
  });

  it.each(['UTC', 'America/Sao_Paulo'])('uses Sao Paulo wall time when process TZ is %s', timezone => {
    process.env.TZ = timezone;
    const now = new Date('2026-12-13T23:15:00.000Z'); // 20:15 in Sao Paulo
    const value = parseCaixaDateTime('2026-12-13', '20:00:00');
    const nonexistentSpringTime = parseCaixaDateTime('2018-11-04', '00:30:00');
    const dstDate = parseCaixaDateTime('2019-02-16', '20:00:00');
    const ambiguousRollbackTime = parseCaixaDateTime('2019-02-16', '23:30:00');

    expect(value.toISOString()).toBe('2026-12-13T23:00:00.000Z');
    expect(dstDate.toISOString()).toBe('2019-02-16T22:00:00.000Z');
    // The missing 00:30 advances by the one-hour spring-forward gap to 01:30.
    expect(nonexistentSpringTime.toISOString()).toBe('2018-11-04T03:30:00.000Z');
    // The repeated 23:30 uses the earlier instant, still under the DST offset.
    expect(ambiguousRollbackTime.toISOString()).toBe('2019-02-17T01:30:00.000Z');
    expect(formatCaixaOpenDuration('2026-12-13', '20:00:00', now)).toBe('0h 15min');
  });

  it('formats date and time fields as one local wall-clock value', () => {
    const value = parseCaixaDateTime('2026-12-13', '20:00:00');
    expect(formatCaixaDateTime('2026-12-13', '20:00:00')).toContain('20:00');
  });
});
