/**
 * Helpers de formatação de data/hora para o fuso horário de Brasília.
 * Banco armazena em UTC — exibição sempre em America/Sao_Paulo.
 */

const TZ = 'America/Sao_Paulo';

export function formatDateTimeBR(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}

export function formatDateBR(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date));
}

export function formatTimeBR(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}
