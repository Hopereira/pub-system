import { getAnalyticsPeriodDateRange } from '../analyticsDateRange';

describe('getAnalyticsPeriodDateRange', () => {
  it('uses the Sao Paulo business date near the UTC day boundary', () => {
    const now = new Date('2026-12-14T02:30:00.000Z'); // Dec 13, 23:30 in Sao Paulo

    expect(getAnalyticsPeriodDateRange('hoje', now)).toEqual({
      dataInicio: '2026-12-13',
      dataFim: '2026-12-13',
    });
    expect(getAnalyticsPeriodDateRange('ontem', now)).toEqual({
      dataInicio: '2026-12-12',
      dataFim: '2026-12-12',
    });
  });

  it('uses calendar days for month boundaries', () => {
    const now = new Date('2026-12-14T15:00:00.000Z');

    expect(getAnalyticsPeriodDateRange('mes_atual', now)).toEqual({
      dataInicio: '2026-12-01',
      dataFim: '2026-12-14',
    });
    expect(getAnalyticsPeriodDateRange('mes_anterior', now)).toEqual({
      dataInicio: '2026-11-01',
      dataFim: '2026-11-30',
    });
  });
});
