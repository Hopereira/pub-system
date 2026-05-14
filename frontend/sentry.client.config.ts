import * as Sentry from '@sentry/nextjs';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? 'production',

  // ─── Error Monitoring only ────────────────────────────────────────────────
  tracesSampleRate: 0,         // tracing desativado
  replaysSessionSampleRate: 0, // replay desativado
  replaysOnErrorSampleRate: 0, // replay desativado

  // ─── Privacidade ─────────────────────────────────────────────────────────
  sendDefaultPii: false,

  // ─── Features desativadas ────────────────────────────────────────────────
  enableLogs: false,

  // ─── Integrations ────────────────────────────────────────────────────────
  // Apenas captura de erros não tratados — sem Replay, sem BrowserTracing
  integrations: [],

  // ─── Desativar em desenvolvimento ────────────────────────────────────────
  enabled: process.env.NODE_ENV === 'production' && !!process.env.NEXT_PUBLIC_SENTRY_DSN,
});
