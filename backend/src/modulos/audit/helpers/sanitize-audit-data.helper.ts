const BLOCKED_KEYS = new Set([
  'password', 'senha', 'novasenha', 'novaSenha',
  'token', 'access_token', 'refresh_token', 'accesstoken',
  'authorization', 'cookie', 'cookies',
  'secret', 'jwt', 'accesstoken', 'secretkey', 'secretKey',
  'webhooksecret', 'webhookSecret', 'privatekey', 'privateKey',
  'hash', 'hashedpassword', 'hashedPassword',
]);

const MAX_STRING_LENGTH = 2000;
const MAX_KEYS = 30;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[DEEP]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH ? `${value.substring(0, MAX_STRING_LENGTH)}…[TRUNCATED]` : value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).slice(0, MAX_KEYS);
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    if (BLOCKED_KEYS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = sanitizeValue(obj[key], depth + 1);
    }
  }
  return result;
}

export function sanitizeAuditData(data: unknown): unknown {
  if (!data) return data;
  try {
    return sanitizeValue(data);
  } catch {
    return '[SANITIZE_ERROR]';
  }
}
