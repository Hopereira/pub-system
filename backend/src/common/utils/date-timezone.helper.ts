import { BadRequestException } from '@nestjs/common';

/**
 * Timezone padrão para o sistema Pub System
 * Todas as operações de data/hora no Brasil usam este timezone
 */
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

/**
 * Interface para período resolvido com metadata
 */
export interface ResolvedDateRange {
  dataInicio: Date;
  dataFim: Date;
  timezone: string;
  metadata: {
    periodoTipo: string;
    dataInicioLocal: string;
    dataFimLocal: string;
    horaInicio?: string;
    horaFim?: string;
  };
}

/**
 * Resolve período baseado em filtros com suporte a timezone
 * 
 * @param filtros - Filtros contendo periodo, dataInicio, dataFim
 * @param timezone - Timezone a usar (padrão: America/Sao_Paulo)
 * @returns Período resolvido com datas UTC para query no banco
 * 
 * Regras:
 * - periodo=hoje: 00:00:00 até 23:59:59.999 no horário local
 * - periodo=ontem: mesmo horário para dia anterior
 * - periodo=mes_atual: primeiro dia 00:00 até último dia 23:59
 * - personalizado: interpreta dataInicio/dataFim como datas locais
 */
export function resolveDateRange(
  filtros: {
    periodo?: string;
    dataInicio?: Date | string;
    dataFim?: Date | string;
    horaInicio?: string;
    horaFim?: string;
  },
  timezone: string = DEFAULT_TIMEZONE,
): ResolvedDateRange {
  const hoje = startOfDayInTimezone(new Date(), timezone);
  
  let dataInicio: Date;
  let dataFim: Date;
  let periodoTipo: string;

  switch (filtros.periodo) {
    case 'hoje':
      dataInicio = new Date(hoje);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = 'hoje';
      break;

    case 'ontem':
      dataInicio = new Date(hoje);
      dataInicio.setDate(dataInicio.getDate() - 1);
      dataFim = endOfDayInTimezone(dataInicio, timezone);
      periodoTipo = 'ontem';
      break;

    case '7d':
      dataInicio = new Date(hoje);
      dataInicio.setDate(dataInicio.getDate() - 7);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = '7d';
      break;

    case '15d':
      dataInicio = new Date(hoje);
      dataInicio.setDate(dataInicio.getDate() - 15);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = '15d';
      break;

    case '30d':
      dataInicio = new Date(hoje);
      dataInicio.setDate(dataInicio.getDate() - 30);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = '30d';
      break;

    case '90d':
      dataInicio = new Date(hoje);
      dataInicio.setDate(dataInicio.getDate() - 90);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = '90d';
      break;

    case 'mes_atual':
      dataInicio = startOfMonthInTimezone(hoje, timezone);
      dataFim = endOfMonthInTimezone(hoje, timezone);
      periodoTipo = 'mes_atual';
      break;

    case 'mes_anterior':
      const mesAnterior = new Date(hoje);
      mesAnterior.setMonth(mesAnterior.getMonth() - 1);
      dataInicio = startOfMonthInTimezone(mesAnterior, timezone);
      dataFim = endOfMonthInTimezone(mesAnterior, timezone);
      periodoTipo = 'mes_anterior';
      break;

    case 'ano_atual':
      dataInicio = startOfYearInTimezone(hoje, timezone);
      dataFim = endOfDayInTimezone(hoje, timezone);
      periodoTipo = 'ano_atual';
      break;

    case 'personalizado':
    default:
      // Interpretar dataInicio/dataFim como datas locais do Brasil
      if (!filtros.dataInicio || !filtros.dataFim) {
        throw new BadRequestException(
          'Para período personalizado, dataInicio e dataFim são obrigatórios'
        );
      }
      dataInicio = startOfDayInTimezone(
        typeof filtros.dataInicio === 'string' 
          ? parseLocalDate(filtros.dataInicio) 
          : filtros.dataInicio,
        timezone
      );
      dataFim = endOfDayInTimezone(
        typeof filtros.dataFim === 'string' 
          ? parseLocalDate(filtros.dataFim) 
          : filtros.dataFim,
        timezone
      );
      periodoTipo = filtros.periodo || 'personalizado';
  }

  // Aplicar filtros de hora se fornecidos
  if (filtros.horaInicio || filtros.horaFim) {
    const horaInicio = filtros.horaInicio || '00:00';
    const horaFim = filtros.horaFim || '23:59';
    
    // Ajustar dataInicio com hora inicial
    const [hInicio, mInicio] = horaInicio.split(':').map(Number);
    dataInicio.setUTCHours(hInicio, mInicio, 0, 0);
    
    // Ajustar dataFim com hora final
    const [hFim, mFim] = horaFim.split(':').map(Number);
    dataFim.setUTCHours(hFim, mFim, 59, 999);
  }

  return {
    dataInicio,
    dataFim,
    timezone,
    metadata: {
      periodoTipo,
      dataInicioLocal: toLocalISOString(dataInicio, timezone),
      dataFimLocal: toLocalISOString(dataFim, timezone),
      horaInicio: filtros.horaInicio,
      horaFim: filtros.horaFim,
    },
  };
}

/**
 * Retorna início do dia (00:00:00.000) no timezone especificado
 */
export function startOfDayInTimezone(date: Date, timezone: string = DEFAULT_TIMEZONE): Date {
  const d = new Date(date);
  // Converter para horário local do timezone
  const localDate = toLocalDate(d, timezone);
  // Resetar para início do dia em horário local
  localDate.setHours(0, 0, 0, 0);
  // Converter de volta para UTC
  return fromLocalDate(localDate, timezone);
}

/**
 * Retorna fim do dia (23:59:59.999) no timezone especificado
 */
export function endOfDayInTimezone(date: Date, timezone: string = DEFAULT_TIMEZONE): Date {
  const d = new Date(date);
  // Converter para horário local do timezone
  const localDate = toLocalDate(d, timezone);
  // Setar para fim do dia em horário local
  localDate.setHours(23, 59, 59, 999);
  // Converter de volta para UTC
  return fromLocalDate(localDate, timezone);
}

/**
 * Retorna primeiro dia do mês no timezone especificado
 */
export function startOfMonthInTimezone(date: Date, timezone: string = DEFAULT_TIMEZONE): Date {
  const d = new Date(date);
  const localDate = toLocalDate(d, timezone);
  localDate.setDate(1);
  localDate.setHours(0, 0, 0, 0);
  return fromLocalDate(localDate, timezone);
}

/**
 * Retorna último dia do mês no timezone especificado
 */
export function endOfMonthInTimezone(date: Date, timezone: string = DEFAULT_TIMEZONE): Date {
  const d = new Date(date);
  const localDate = toLocalDate(d, timezone);
  // Ir para próximo mês, dia 0 = último dia do mês anterior
  localDate.setMonth(localDate.getMonth() + 1, 0);
  localDate.setHours(23, 59, 59, 999);
  return fromLocalDate(localDate, timezone);
}

/**
 * Retorna primeiro dia do ano no timezone especificado
 */
export function startOfYearInTimezone(date: Date, timezone: string = DEFAULT_TIMEZONE): Date {
  const d = new Date(date);
  const localDate = toLocalDate(d, timezone);
  localDate.setMonth(0, 1);
  localDate.setHours(0, 0, 0, 0);
  return fromLocalDate(localDate, timezone);
}

/**
 * Calcula período anterior do mesmo tamanho para comparativos
 */
export function resolvePreviousPeriod(
  dataInicio: Date,
  dataFim: Date,
  timezone: string = DEFAULT_TIMEZONE,
): { dataInicio: Date; dataFim: Date } {
  const duracaoMs = dataFim.getTime() - dataInicio.getTime();
  
  const inicioAnterior = new Date(dataInicio);
  inicioAnterior.setTime(inicioAnterior.getTime() - duracaoMs - 1);
  
  const fimAnterior = new Date(dataInicio);
  fimAnterior.setTime(fimAnterior.getTime() - 1);
  
  return {
    dataInicio: inicioAnterior,
    dataFim: fimAnterior,
  };
}

/**
 * Converte data UTC para horário local do timezone
 */
function toLocalDate(date: Date, timezone: string): Date {
  // Usar Intl.DateTimeFormat para obter componentes locais
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  
  const parts = formatter.formatToParts(date);
  const getPart = (type: string) => parseInt(parts.find(p => p.type === type)?.value || '0', 10);
  
  return new Date(
    getPart('year'),
    getPart('month') - 1,
    getPart('day'),
    getPart('hour'),
    getPart('minute'),
    getPart('second'),
    date.getMilliseconds()
  );
}

/**
 * Converte data local do timezone para UTC
 */
function fromLocalDate(localDate: Date, timezone: string): Date {
  // Criar string ISO da data local
  const year = localDate.getFullYear();
  const month = String(localDate.getMonth() + 1).padStart(2, '0');
  const day = String(localDate.getDate()).padStart(2, '0');
  const hour = String(localDate.getHours()).padStart(2, '0');
  const minute = String(localDate.getMinutes()).padStart(2, '0');
  const second = String(localDate.getSeconds()).padStart(2, '0');
  const ms = String(localDate.getMilliseconds()).padStart(3, '0');
  
  const localISO = `${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}`;
  
  // Usar Intl para criar data no timezone específico
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  
  // Criar uma data que represente o mesmo instante local no timezone
  // Simplificação: assumir que o offset do timezone pode ser calculado
  // Para America/Sao_Paulo, o offset varia entre UTC-2 e UTC-3 (horário de verão)
  
  // Usar abordagem mais simples: criar data UTC e ajustar
  const utcDate = new Date(localISO + 'Z');
  
  // Calcular offset entre UTC e timezone local
  const localInUtc = new Date(
    utcDate.toLocaleString('en-US', { timeZone: timezone })
  );
  const utc = new Date(utcDate.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offsetMs = utc.getTime() - localInUtc.getTime();
  
  // Ajustar a data UTC
  return new Date(utcDate.getTime() + offsetMs);
}

/**
 * Parse de string de data no formato YYYY-MM-DD para Date
 * Assume que a data é no timezone local (America/Sao_Paulo)
 */
function parseLocalDate(dateString: string): Date {
  const [year, month, day] = dateString.split('-').map(Number);
  // Criar data no timezone local (mês é 0-indexed)
  return new Date(year, month - 1, day);
}

/**
 * Converte data UTC para string ISO no timezone local
 */
function toLocalISOString(date: Date, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  
  const parts = formatter.formatToParts(date);
  const getPart = (type: string) => parts.find(p => p.type === type)?.value || '00';
  
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}T${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;
}
