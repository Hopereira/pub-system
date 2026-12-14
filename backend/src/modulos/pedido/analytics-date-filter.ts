import { resolveDateRange } from '../../common/utils/date-timezone.helper';

type DateValue = Date | string | undefined;

function normalizeDateBound(value: DateValue, bound: 'start' | 'end'): Date | undefined {
  if (!value) return undefined;

  const serialized = value instanceof Date ? value.toISOString() : value;
  const dateOnly = /^(\d{4}-\d{2}-\d{2})(?:$|T00:00:00(?:\.0+)?Z$)/.exec(serialized);

  if (!dateOnly) return new Date(serialized);

  const resolved = resolveDateRange({
    periodo: 'personalizado',
    dataInicio: dateOnly[1],
    dataFim: dateOnly[1],
  });

  return bound === 'start' ? resolved.dataInicio : resolved.dataFim;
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
