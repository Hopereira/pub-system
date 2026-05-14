# Sentry Frontend Next.js — Pub System

## Objetivo

Adicionar error monitoring no frontend Next.js via `@sentry/nextjs`, de forma minimal e sem afetar a observability própria já existente.

---

## Projeto Sentry

| Item | Valor |
|---|---|
| Organização | `codechips` |
| Projeto | `javascript-nextjs` |
| SDK | `@sentry/nextjs@10.53.1` |
| Instalação | Manual (sem wizard interativo) |

---

## Arquivos criados pelo wizard

> Instalação feita manualmente (equivalente ao wizard com apenas Error Monitoring selecionado).

| Arquivo | Descrição |
|---|---|
| `frontend/sentry.client.config.ts` | Config para browser runtime |
| `frontend/sentry.server.config.ts` | Config para Node.js server runtime |
| `frontend/sentry.edge.config.ts` | Config para Edge runtime |
| `frontend/instrumentation.ts` | Entry point Next.js — carrega server/edge configs |
| `frontend/instrumentation-client.ts` | Entry point browser — carrega client config |

---

## Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `frontend/next.config.ts` | Envolvido com `withSentryConfig()` |
| `frontend/package.json` | Dependência `@sentry/nextjs@10.53.1` adicionada |
| `env.micro.example` | Variáveis de ambiente Sentry documentadas |

---

## Configuração final

### `sentry.client.config.ts`
```ts
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0,         // tracing OFF
  replaysSessionSampleRate: 0, // replay OFF
  replaysOnErrorSampleRate: 0, // replay OFF
  sendDefaultPii: false,
  enableLogs: false,
  integrations: [],            // sem BrowserTracing, sem Replay
  enabled: process.env.NODE_ENV === 'production' && !!process.env.NEXT_PUBLIC_SENTRY_DSN,
});
```

### `withSentryConfig` em `next.config.ts`
```ts
withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? 'codechips',
  project: process.env.SENTRY_PROJECT ?? 'javascript-nextjs',
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
})
```

---

## Variáveis de ambiente

| Variável | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `NEXT_PUBLIC_SENTRY_DSN` | público | Sim (para ativar) | DSN do projeto no Sentry |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | público | Não | Ex: `production`, `staging` |
| `SENTRY_AUTH_TOKEN` | secret | Apenas no build | Upload de source maps |
| `SENTRY_ORG` | build | Não | Default: `codechips` |
| `SENTRY_PROJECT` | build | Não | Default: `javascript-nextjs` |
| `SENTRY_RELEASE` | build | Não | Ex: hash do commit |

> **NUNCA commitar `SENTRY_AUTH_TOKEN` real.** Configurar apenas em Vercel → Settings → Environment Variables.

---

## O que foi ativado

- ✅ Captura automática de erros não tratados (uncaught exceptions)
- ✅ Captura automática de Promise rejections
- ✅ Upload de source maps (quando `SENTRY_AUTH_TOKEN` presente no build)
- ✅ Desativado automaticamente se `NEXT_PUBLIC_SENTRY_DSN` não estiver definido

---

## O que NÃO foi ativado

- ❌ Session Replay (`replaysSessionSampleRate: 0`)
- ❌ Tracing / Performance (`tracesSampleRate: 0`)
- ❌ Logging (`enableLogs: false`)
- ❌ Profiling
- ❌ Application Metrics
- 🔒 Envio de PII desativado (`sendDefaultPii: false`)

---

## Como validar localmente

```bash
# 1. Definir DSN local
echo "NEXT_PUBLIC_SENTRY_DSN=https://xxx@sentry.io/yyy" >> frontend/.env.local

# 2. Build de produção
cd frontend && npm run build

# 3. Iniciar servidor de produção
npm start

# 4. Acessar http://localhost:3000 e verificar no Network que
#    requisições para sentry.io estão sendo feitas ao disparar erros
```

---

## Como validar na Vercel

1. Adicionar `NEXT_PUBLIC_SENTRY_DSN` nas Environment Variables da Vercel
2. Adicionar `SENTRY_AUTH_TOKEN` (apenas em Build, não em Runtime)
3. Fazer deploy — source maps serão enviados automaticamente
4. Disparar erro e verificar no painel `sentry.io/organizations/codechips/issues/`

---

## Relação com client-errors

O sistema próprio de observability continua intacto:

| Sistema | Papel |
|---|---|
| `client-error-reporter.ts` | Reporta erros ao backend próprio (`/client-errors`) |
| `ErrorBoundary.tsx` | Captura erros de renderização React |
| `ErrorMonitoringInit.tsx` | Inicializa monitoramento próprio |
| **Sentry** | **Adicional** — captura erros não tratados e os envia para painel externo |

Sentry **não substitui** nenhum dos sistemas acima — é uma camada adicional.

---

## Riscos restantes

| Risco | Mitigação |
|---|---|
| DSN não configurado na Vercel | Sentry fica desativado (sem erro) — `enabled: !!DSN` |
| Source maps expostos em produção | Desativados pelo `withSentryConfig` por padrão sem auth token |
| Dados de usuário enviados ao Sentry | `sendDefaultPii: false` configurado |
| Performance impactada por Sentry | Tracing desativado (`tracesSampleRate: 0`) |
