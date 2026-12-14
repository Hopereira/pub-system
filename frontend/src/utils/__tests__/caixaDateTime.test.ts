import {
  formatCaixaDate,
  formatCaixaDateTime,
  formatCaixaOpenDuration,
  parseCaixaDateTime,
} from '../caixaDateTime';

describe('caixa date-only values', () => {
  beforeAll(() => {
    process.env.TZ = 'America/Sao_Paulo';
  });

  it('keeps a PostgreSQL date on its local calendar day', () => {
    expect(formatCaixaDate('2026-12-13')).toBe('13/12/2026');
  });

  it('combines the date and time before computing open duration', () => {
    const now = new Date('2026-12-13T23:15:00.000Z'); // 20:15 in Sao Paulo
    expect(formatCaixaOpenDuration('2026-12-13', '20:00:00', now)).toBe('0h 15min');
  });

  it('formats date and time fields as one local wall-clock value', () => {
    const value = parseCaixaDateTime('2026-12-13', '20:00:00');
    expect(value.toISOString()).toBe('2026-12-13T23:00:00.000Z');
    expect(formatCaixaDateTime('2026-12-13', '20:00:00')).toContain('20:00');
  });
});
