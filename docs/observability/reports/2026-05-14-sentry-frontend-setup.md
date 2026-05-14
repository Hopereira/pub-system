# Relatório — Sentry Frontend Setup

**Data:** 2026-05-14
**Branch:** `feat/sentry-nextjs-observability`
**Responsável:** IA Cascade

---

## 1. Objetivo

Instalar `@sentry/nextjs` no frontend Next.js do Pub System para error monitoring externo, de forma minimal e sem afetar a observability própria já existente.

---

## 2. Comando executado

Instalação manual equivalente ao wizard com apenas **Error Monitoring** selecionado (wizard interativo não executado — ambiente sem TTY):

```bash
cd frontend
npm install @sentry/nextjs
# Versão instalada: @sentry/nextjs@10.53.1
```

---

## 3. Arquivos criados

| Arquivo | Descrição |
|---|---|
| `frontend/sentry.client.config.ts` | Config browser runtime |
| `frontend/sentry.server.config.ts` | Config Node.js server runtime |
| `frontend/sentry.edge.config.ts` | Config Edge runtime |
| `frontend/instrumentation.ts` | Entry point Next.js para server/edge |
| `frontend/instrumentation-client.ts` | Entry point browser |
| `docs/observability/sentry-frontend-setup.md` | Documentação permanente |
| `docs/observability/reports/2026-05-14-sentry-frontend-setup.md` | Este relatório |

---

## 4. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `frontend/next.config.ts` | `withSentryConfig()` envolvendo `nextConfig` |
| `frontend/package.json` | `@sentry/nextjs@10.53.1` em dependencies |
| `frontend/package-lock.json` | Lockfile atualizado |
| `frontend/yarn.lock` | Lockfile atualizado |
| `env.micro.example` | Seção `SENTRY — FRONTEND OBSERVABILITY` adicionada |

---

## 5. Configurações revisadas

| Item | Status | Detalhe |
|---|---|---|
| `sendDefaultPii=false` | ✅ Configurado | Em todos os 3 configs (client/server/edge) |
| Replay desativado | ✅ Desativado | `replaysSessionSampleRate: 0` + `replaysOnErrorSampleRate: 0` |
| Tracing desativado ou 0 | ✅ Desativado | `tracesSampleRate: 0` |
| Logs desativados | ✅ Desativado | `enableLogs: false` |
| DSN via env | ✅ Via env | `process.env.NEXT_PUBLIC_SENTRY_DSN` |
| Source maps configurado | ✅ Configurado | Desabilitado sem `SENTRY_AUTH_TOKEN` |
| Build Turbopack preservado | ✅ Preservado | `"build": "next build --turbopack"` inalterado |
| ErrorBoundary existente preservado | ✅ Preservado | Nenhum arquivo removido |
| Sentry ativado apenas em prod | ✅ Garantido | `enabled: NODE_ENV === 'production' && !!DSN` |
| Telemetria Sentry desativada | ✅ Desativada | `telemetry: false` em `withSentryConfig` |

---

## 6. Variáveis necessárias

| Variável | Onde configurar | Tipo |
|---|---|---|
| `NEXT_PUBLIC_SENTRY_DSN` | Vercel → Env Vars → Production | Público |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Vercel → Env Vars → Production | Público |
| `SENTRY_AUTH_TOKEN` | Vercel → Env Vars → Build only | **Secret** |
| `SENTRY_ORG` | Vercel → Env Vars → Build only | Build |
| `SENTRY_PROJECT` | Vercel → Env Vars → Build only | Build |

---

## 7. Validações executadas

| Comando | Status | Detalhe |
|---|---|---|
| `frontend npx tsc --noEmit` | ✅ PASS | 0 erros TypeScript |
| `frontend npm run build` | ✅ PASS | Build Turbopack completo sem erros |
| `/super-admin/suporte` compila | ✅ | Confirmado no build output |
| `/super-admin/erros` compila | ✅ | Confirmado no build output |
| `/super-admin/incidentes` compila | ✅ | Confirmado no build output |
| `/super-admin/pagamentos` compila | ✅ | Confirmado no build output |
| `/super-admin/backups` compila | ✅ | Confirmado no build output |

---

## 8. Resultado no Sentry

Sentry **inativo até configurar `NEXT_PUBLIC_SENTRY_DSN`** na Vercel.
Nenhum erro será enviado enquanto o DSN não estiver configurado — comportamento esperado e seguro.

---

## 9. Riscos restantes

| Risco | Probabilidade | Mitigação |
|---|---|---|
| DSN não configurado → Sentry silencioso | Baixa | `enabled: !!DSN` — falha graciosamente |
| Auth token exposto em build logs | Baixa | Configurar como secret na Vercel |
| Dados PII enviados ao Sentry | Baixa | `sendDefaultPii: false` |
| Source maps públicos | Baixa | `sourcemaps.disable: !SENTRY_AUTH_TOKEN` |

---

## 10. Próxima etapa recomendada

1. **Configurar na Vercel:**
   - `NEXT_PUBLIC_SENTRY_DSN` → copiar do painel Sentry
   - `SENTRY_AUTH_TOKEN` → gerar em `sentry.io/settings/auth-tokens/` (scope: `project:releases`, `org:read`)
   - `NEXT_PUBLIC_SENTRY_ENVIRONMENT=production`

2. **Após configurar:** fazer redeploy na Vercel para ativar source maps

3. **Validar:** acessar `/super-admin/erros` e verificar se erros aparecem no painel Sentry

4. **Futuro:** considerar ativar `tracesSampleRate: 0.05` (5%) para performance monitoring quando o plano Sentry permitir
