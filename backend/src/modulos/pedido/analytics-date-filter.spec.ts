import { normalizeAnalyticsDateFilters } from './analytics-date-filter';

describe('normalizeAnalyticsDateFilters', () => {
  const previousTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'America/Sao_Paulo';
  });

  afterAll(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  it('expands date-only filters to the full Sao Paulo business day', () => {
    expect(normalizeAnalyticsDateFilters({
      dataInicio: '2026-12-13',
      dataFim: '2026-12-13',
    })).toEqual({
      dataInicio: new Date('2026-12-13T03:00:00.000Z'),
      dataFim: new Date('2026-12-14T02:59:59.999Z'),
    });
  });

  it('preserves Date objects as exact instants, including UTC midnight', () => {
    const start = new Date('2026-12-13T00:00:00.000Z');
    const end = new Date('2026-12-13T00:00:00.000Z');

    expect(normalizeAnalyticsDateFilters({
      dataInicio: start,
      dataFim: end,
    })).toEqual({
      dataInicio: start,
      dataFim: end,
    });
  });

  it('preserves ISO timestamps with explicit times and UTC midnight', () => {
    const start = '2026-12-13T00:00:00.000Z';
    const end = '2026-12-13T18:45:00.000Z';

    expect(normalizeAnalyticsDateFilters({ dataInicio: start, dataFim: end })).toEqual({
      dataInicio: new Date(start),
      dataFim: new Date(end),
    });
  });

  it.each(['UTC', 'America/Sao_Paulo'])(
    'resolves whole-day bounds across DST transitions when process TZ is %s', timezone => {
      process.env.TZ = timezone;

      expect(normalizeAnalyticsDateFilters({
        dataInicio: '2018-11-04',
        dataFim: '2018-11-04',
      })).toEqual({
        // Midnight was skipped; the start advances to 01:00 local (03:00Z).
        dataInicio: new Date('2018-11-04T03:00:00.000Z'),
        dataFim: new Date('2018-11-05T01:59:59.999Z'),
      });

      expect(normalizeAnalyticsDateFilters({
        dataInicio: '2019-02-16',
        dataFim: '2019-02-16',
      })).toEqual({
        dataInicio: new Date('2019-02-16T02:00:00.000Z'),
        // The end chooses the later occurrence of repeated 23:59 local time.
        dataFim: new Date('2019-02-17T02:59:59.999Z'),
      });
    },
  );
});
