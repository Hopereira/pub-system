/**
 * sentry.utils.ts — Utilitários de sanitização para contexto Sentry
 *
 * Garante que dados sensíveis nunca sejam enviados ao Sentry.
 * Chaves bloqueadas são substituídas por '[REDACTED]'.
 */

const SENSITIVE_KEYS = new Set([
  'password',
  'senha',
  'novasenha',
  'token',
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'authorization',
  'cookie',
  'cookies',
  'secret',
  'jwt',
  'webhooksecret',
  'privatekey',
  'secretkey',
  'apisecret',
  'publickey',
  'apikey',
  'clientsecret',
  'clientid',
  'passphrase',
]);

const MAX_STRING_LENGTH = 500;
const MAX_OBJECT_DEPTH = 3;

/**
 * Mascara um e-mail para uso em tags do Sentry.
 * Ex: user@example.com → u***@example.com
 */
export function maskEmail(email: string): string {
  if (!email || typeof email !== 'string') return '[masked]';
  const [local, domain] = email.split('@');
  if (!domain) return '[masked]';
  const masked = local.length > 1 ? local[0] + '***' : '***';
  return `${masked}@${domain}`;
}

/**
 * Sanitiza um objeto recursivamente removendo campos sensíveis.
 * Não modifica o objeto original.
 */
export function sanitizeSentryData(
  data: Record<string, any>,
  depth = 0,
): Record<string, any> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  if (depth > MAX_OBJECT_DEPTH) return { '[truncated]': true };

  const result: Record<string, any> = {};

  for (const [key, value] of Object.entries(data)) {
    const normalizedKey = key.toLowerCase().replace(/[-_]/g, '');

    if (SENSITIVE_KEYS.has(normalizedKey)) {
      result[key] = '[REDACTED]';
      continue;
    }

    if (typeof value === 'string') {
      result[key] =
        value.length > MAX_STRING_LENGTH
          ? value.slice(0, MAX_STRING_LENGTH) + '...[truncated]'
          : value;
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      result[key] = sanitizeSentryData(value, depth + 1);
    } else if (Array.isArray(value)) {
      result[key] = '[array]';
    } else {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Sanitiza a URL de uma requisição, removendo query params sensíveis.
 */
export function sanitizeUrl(url: string): string {
  if (!url || typeof url !== 'string') return '[unknown]';
  try {
    const base = url.split('?')[0];
    return base.slice(0, 200);
  } catch {
    return '[invalid-url]';
  }
}

/**
 * Extrai contexto seguro de um request Express para envio ao Sentry.
 * Nunca inclui: Authorization, cookies, body, senha, tokens.
 */
export function buildSentryRequestContext(req: any): {
  tags: Record<string, string>;
  extras: Record<string, any>;
} {
  const requestId = req?.requestId || req?.headers?.['x-request-id'] || undefined;
  const tenantId =
    req?.tenant?.id || req?.user?.tenantId || req?.headers?.['x-tenant-id'] || undefined;
  const userId = req?.user?.sub || req?.user?.id || undefined;
  const cargo = req?.user?.cargo || req?.user?.role || undefined;
  const email = req?.user?.email ? maskEmail(req.user.email) : undefined;
  const method = req?.method || undefined;
  const url = req?.url ? sanitizeUrl(req.url) : undefined;

  const tags: Record<string, string> = {};
  if (requestId) tags['request_id'] = String(requestId);
  if (tenantId) tags['tenant_id'] = String(tenantId);
  if (cargo) tags['user_role'] = String(cargo);
  if (method) tags['method'] = String(method);
  if (url) tags['route'] = String(url);

  const extras: Record<string, any> = {};
  if (userId) extras['user_id'] = String(userId);
  if (email) extras['user_email_masked'] = email;

  return { tags, extras };
}

/**
 * Captura uma exceção de job com contexto sanitizado.
 * Seguro para usar em Cron jobs e processors.
 */
export function buildJobContext(
  jobName: string,
  context?: {
    tenantId?: string;
    attempt?: number;
    queueName?: string;
    requestId?: string;
  },
): Record<string, string> {
  const tags: Record<string, string> = { job_name: jobName };
  if (context?.tenantId) tags['tenant_id'] = context.tenantId;
  if (context?.queueName) tags['queue_name'] = context.queueName;
  if (context?.requestId) tags['request_id'] = context.requestId;
  if (context?.attempt != null) tags['job_attempt'] = String(context.attempt);
  return tags;
}

/**
 * Constrói contexto seguro para erros de webhook de pagamento.
 * Nunca inclui: payload bruto, assinatura, secret, accessToken, dados do cliente.
 */
export function buildWebhookContext(context: {
  gateway?: string;
  eventType?: string;
  tenantId?: string;
  transactionId?: string;
  status?: string;
}): Record<string, string> {
  const tags: Record<string, string> = {};
  if (context.gateway) tags['gateway'] = context.gateway;
  if (context.eventType) tags['event_type'] = context.eventType;
  if (context.tenantId) tags['tenant_id'] = context.tenantId;
  if (context.transactionId) tags['transaction_id'] = context.transactionId;
  if (context.status) tags['payment_status'] = context.status;
  return tags;
}
