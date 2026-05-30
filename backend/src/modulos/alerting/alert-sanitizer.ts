const SENSITIVE_PATTERNS: Array<[RegExp, string]> = [
  [/password\s*[:=]\s*\S+/gi, 'password=[REDACTED]'],
  [/senha\s*[:=]\s*\S+/gi, 'senha=[REDACTED]'],
  [/token\s*[:=]\s*\S+/gi, 'token=[REDACTED]'],
  [/authorization\s*[:=]\s*\S+/gi, 'authorization=[REDACTED]'],
  [/bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED]'],
  [/cookie\s*[:=]\s*\S+/gi, 'cookie=[REDACTED]'],
  [/refresh_token\s*[:=]\s*\S+/gi, 'refresh_token=[REDACTED]'],
  [/access_token\s*[:=]\s*\S+/gi, 'access_token=[REDACTED]'],
  [/secret\s*[:=]\s*\S+/gi, 'secret=[REDACTED]'],
  // CPF/CNPJ
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF REDACTED]'],
  [/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[CNPJ REDACTED]'],
  // Telefone
  [/\b(?:\+55\s?)?(?:\(?\d{2}\)?\s?)(?:9\s?)?\d{4}[-\s]?\d{4}\b/g, '[TEL REDACTED]'],
  // Cartão de crédito
  [/\b(?:\d[ -]?){15,16}\b/g, '[CARD REDACTED]'],
  // Stack trace
  [/\s+at\s+\S+\s*\(\S+:\d+:\d+\)/g, ''],
  [/Error:\s+[^\n]{0,200}/g, '[ERROR REDACTED]'],
  // Queries SQL brutas
  [/(?:SELECT|INSERT|UPDATE|DELETE|DROP|CREATE)\s+[^\n]{0,300}/gi, '[SQL REDACTED]'],
];

const MAX_SAFE_LENGTH = 400;

/**
 * Sanitiza uma string removendo dados sensíveis antes de envio externo.
 * Garante que PII, tokens, stack traces e SQL não vazem para canais externos.
 */
export function sanitize(text: string): string {
  let safe = text;
  for (const [pattern, replacement] of SENSITIVE_PATTERNS) {
    safe = safe.replace(pattern, replacement);
  }
  return safe.slice(0, MAX_SAFE_LENGTH).trim();
}

/**
 * Formata mensagem externa curta para Telegram/webhook/e-mail.
 * Nunca inclui dados do tenant ou metadata bruta.
 */
export function formatExternalMessage(params: {
  severity: string;
  title: string;
  message: string;
  source: string;
  actionRoute?: string;
}): string {
  const icon = params.severity === 'critical' ? '🚨' : params.severity === 'warning' ? '⚠️' : 'ℹ️';
  const severityLabel = params.severity.toUpperCase();
  const lines: string[] = [
    `${icon} Pub System — ${severityLabel}`,
    sanitize(params.title),
    sanitize(params.message),
    `Origem: ${params.source}`,
  ];
  if (params.actionRoute) {
    lines.push(`Ação: ${params.actionRoute}`);
  }
  return lines.join('\n');
}
