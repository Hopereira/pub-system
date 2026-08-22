'use client';

/**
 * Captura e reporte automático de erros frontend.
 *
 * NÃO captura: cookies, JWT, Authorization, senhas, localStorage/sessionStorage completos.
 * Captura: message, stack (truncado), route, browser, OS, frontendTraceId, erros de API 5xx.
 */

import { captureSupportContext } from './support-context';

const REPORT_URL = '/api/proxy/client-errors';
const SKIP_URLS = ['/client-errors', '/api/proxy/client-errors'];

const SENSITIVE_PARAMS = [
  'token', 'access_token', 'refresh_token', 'password', 'senha', 'secret', 'code', 'authorization',
];

// --- Deduplification cache ---
interface DedupEntry { key: string; ts: number }
const dedupCache: DedupEntry[] = [];
const DEDUP_WINDOW_MS = 60_000; // 1 minute client-side

function dedupKey(msg: string, route: string, traceId?: string): string {
  return `${msg.substring(0, 100)}|${route}|${traceId ?? ''}`;
}

export function dedupeClientError(msg: string, route: string, traceId?: string): boolean {
  const key = dedupKey(msg, route, traceId);
  const now = Date.now();
  const recent = dedupCache.filter((e) => now - e.ts < DEDUP_WINDOW_MS);
  dedupCache.length = 0;
  dedupCache.push(...recent);
  if (recent.some((e) => e.key === key)) return true;
  dedupCache.push({ key, ts: now });
  return false;
}

export function sanitizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    let changed = false;
    for (const key of SENSITIVE_PARAMS) {
      if (u.searchParams.has(key)) {
        u.searchParams.set(key, 'REDACTED');
        changed = true;
      }
    }
    if (!changed) return u.toString().substring(0, 2048);
    const base = `${u.origin}${u.pathname}`;
    const params = u.searchParams.toString();
    return (params ? `${base}?${params}` : base).substring(0, 2048);
  } catch {
    return raw.split('#', 1)[0].substring(0, 2048);
  }
}

export interface ClientErrorPayload {
  message: string;
  stack?: string;
  component?: string;
  severity?: 'info' | 'warning' | 'error' | 'critical';
  errorType?: string;
  source?: 'window.onerror' | 'unhandledrejection' | 'react-error-boundary' | 'api' | 'manual';
  route?: string;
  url?: string;
  frontendTraceId?: string;
  requestId?: string;
  apiStatusCode?: number;
  apiUrl?: string;
  apiMethod?: string;
  userAgent?: string;
  browser?: string;
  os?: string;
  metadata?: Record<string, unknown>;
}

export function sanitizeErrorPayload(payload: ClientErrorPayload): ClientErrorPayload {
  return {
    ...payload,
    message: (payload.message ?? '').substring(0, 2000),
    stack: payload.stack ? payload.stack.substring(0, 6000) : undefined,
    url: payload.url ? sanitizeUrl(payload.url) : undefined,
    apiUrl: payload.apiUrl ? sanitizeUrl(payload.apiUrl) : undefined,
  };
}

export async function reportClientError(payload: ClientErrorPayload): Promise<void> {
  if (typeof window === 'undefined') return;

  const ctx = captureSupportContext();
  const route = payload.route ?? ctx.pathname;

  const traceId =
    payload.frontendTraceId ??
    `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  if (dedupeClientError(payload.message, route, traceId)) return;

  const sanitized = sanitizeErrorPayload({
    ...payload,
    route,
    url: payload.url ?? ctx.url,
    userAgent: payload.userAgent ?? ctx.userAgent,
    browser: payload.browser ?? ctx.browser,
    os: payload.os ?? ctx.os,
    frontendTraceId: traceId,
  });

  try {
    const token = sessionStorage.getItem('access_token');
    if (!token) return; // Only report for authenticated users

    await fetch(REPORT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(sanitized),
    });
  } catch (sendError) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[client-error-reporter] Failed to send error report:', sendError);
    }
  }
}

let _handlersSetup = false;

export function setupGlobalClientErrorHandlers(): void {
  if (typeof window === 'undefined' || _handlersSetup) return;
  _handlersSetup = true;

  window.onerror = (message, _source, _lineno, _colno, error) => {
    const msg = error?.message ?? String(message);
    reportClientError({
      message: msg,
      stack: error?.stack,
      errorType: error?.name,
      source: 'window.onerror',
      severity: 'error',
    });
    return false;
  };

  window.onunhandledrejection = (event: PromiseRejectionEvent) => {
    const err = event.reason;
    const msg = err?.message ?? String(err) ?? 'Unhandled Promise Rejection';
    // Skip fetch aborts
    if (msg.includes('AbortError') || msg.includes('cancelled')) return;
    reportClientError({
      message: msg,
      stack: err?.stack,
      errorType: err?.name ?? 'UnhandledRejection',
      source: 'unhandledrejection',
      severity: 'warning',
    });
  };
}

export function reportApiError(opts: {
  statusCode: number;
  url: string;
  method: string;
  requestId?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}): void {
  const skipStatuses = [400, 401, 403, 404, 422];
  if (skipStatuses.includes(opts.statusCode)) return;
  if (!opts.statusCode) return;
  if (SKIP_URLS.some((u) => opts.url.includes(u))) return;

  if (opts.statusCode === 413) {
    reportClientError({
      message: opts.message ?? 'Upload rejeitado por tamanho acima do permitido',
      source: 'api',
      severity: 'warning',
      errorType: 'PAYLOAD_TOO_LARGE',
      apiStatusCode: 413,
      apiUrl: opts.url,
      apiMethod: opts.method,
      requestId: opts.requestId,
      metadata: { safeReason: 'payload_too_large', ...(opts.metadata ?? {}) },
    });
    return;
  }

  if (opts.statusCode === 429) {
    reportClientError({
      message: opts.message ?? 'Rate limit atingido',
      source: 'api',
      severity: 'warning',
      errorType: 'RATE_LIMITED',
      apiStatusCode: 429,
      apiUrl: opts.url,
      apiMethod: opts.method,
      requestId: opts.requestId,
      metadata: { safeReason: 'rate_limited', ...(opts.metadata ?? {}) },
    });
    return;
  }

  if (opts.statusCode < 500) return;

  reportClientError({
    message: opts.message ?? `API Error ${opts.statusCode}: ${opts.url}`,
    source: 'api',
    severity: opts.statusCode >= 503 ? 'critical' : 'error',
    apiStatusCode: opts.statusCode,
    apiUrl: opts.url,
    apiMethod: opts.method,
    requestId: opts.requestId,
    metadata: opts.metadata,
  });
}
