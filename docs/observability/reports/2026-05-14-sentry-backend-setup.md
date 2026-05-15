# Relatório — Sentry Backend Setup

**Data:** 2026-05-14  
**Branch:** `feat/sentry-backend-observability`  
**Autor:** Cascade

---

## 1. Objetivo

Implementar observabilidade de erros no backend NestJS do Pub System via `@sentry/nestjs` + `@sentry/node`, capturando exceções 5xx, erros em jobs críticos, erros em webhooks de pagamento e unhandled rejections — com contexto multi-tenant e sem expor dados sensíveis.

---

## 2. Arquivos criados

| Arquivo | Descrição |
|---|---|
| `backend/src/common/monitoring/sentry.utils.ts` | Sanitização, mascaramento de email, buildSentryRequestContext, buildJobContext, buildWebhookContext |
| `backend/src/common/monitoring/sentry.service.ts` | SentryService — captureJobException, captureWebhookException, captureMessage |
| `backend/src/modulos/sentry-test/sentry-test.controller.ts` | Endpoint POST /super-admin/sentry-test/backend-error (SUPER_ADMIN + feature flag) |
| `backend/src/modulos/sentry-test/sentry-test.module.ts` | SentryTestModule (remover após validação) |
| `backend/src/common/monitoring/tests/sentry.utils.spec.ts` | 20 testes para utilitários Sentry |
| `backend/src/common/monitoring/tests/sentry.service.spec.ts` | 10 testes para SentryService |
| `docs/observability/sentry-backend-setup.md` | Documentação completa |
| `docs/observability/reports/2026-05-14-sentry-backend-setup.md` | Este relatório |

---

## 3. Arquivos alterados

| Arquivo | O que mudou |
|---|---|
| `common/monitoring/sentry.module.ts` | + SENTRY_ENABLED flag, + SENTRY_ENVIRONMENT, + SENTRY_RELEASE, tracesSampleRate default=0, + unhandledRejection/uncaughtException handlers, + SentryService registrado/exportado |
| `common/monitoring/sentry-exception.filter.ts` | + buildSentryRequestContext (sanitizado), + 422 nos ignoredStatuses, removido scope manual com risk de expor dados |
| `jobs/backup-check.job.ts` | + SentryService injetado, + captureJobException no catch |
| `jobs/support-sla-check.job.ts` | + SentryService injetado, + captureJobException no catch |
| `jobs/jobs.module.ts` | + SentryModule importado |
| `modulos/payment/payment.service.ts` | + SentryService injetado, + captureWebhookException no processWebhook |
| `app.module.ts` | + SENTRY_ENABLED, SENTRY_ENVIRONMENT, SENTRY_RELEASE, SENTRY_TEST_ENDPOINT_ENABLED no Joi schema; SENTRY_TRACES_SAMPLE_RATE default=0; + SentryTestModule |
| `env.micro.example` | + Seção completa Sentry Backend |

---

## 4. Pacotes instalados

Nenhum pacote novo. `@sentry/node@^10.50.0` e `@sentry/nestjs@^10.50.0` já estavam presentes desde Sprint 4.

---

## 5. Variáveis adicionadas

```env
SENTRY_ENABLED=false
SENTRY_DSN=
SENTRY_ENVIRONMENT=production
SENTRY_RELEASE=
SENTRY_TRACES_SAMPLE_RATE=0
SENTRY_TEST_ENDPOINT_ENABLED=false
```

---

## 6. Pontos de captura

| Ponto | Condição | Dados enviados |
|---|---|---|
| `SentryExceptionFilter` | status ≥ 500 | request_id, tenant_id, user_role, method, route, status_code |
| `process.unhandledRejection` | sempre (se enabled) | source=unhandledRejection |
| `process.uncaughtException` | sempre (se enabled) | source=uncaughtException |
| `BackupCheckJob.checkBackups` | catch do cron | job_name, source=job |
| `SupportSlaCheckJob.checkSla` | catch do cron | job_name, source=job |
| `PaymentService.processWebhook` | catch do gateway | gateway, event_type, source=webhook |

---

## 7. Sanitização / LGPD

- `sendDefaultPii: false` — sem PII automático
- `sanitizeSentryData()` — bloqueia 20+ chaves sensíveis (`password`, `token`, `authorization`, `cookie`, `webhookSecret`, etc.)
- `buildSentryRequestContext()` — nunca inclui Authorization, cookies, body
- `buildWebhookContext()` — nunca inclui payload, assinatura, secret
- Email mascarado: `user@example.com` → `u***@example.com`
- URLs sanitizadas: query strings removidas

---

## 8. Testes criados / alterados

| Arquivo | Testes | Cobertura |
|---|---|---|
| `sentry.utils.spec.ts` | 20 | maskEmail, sanitizeSentryData (sensíveis/seguros/array/truncate), sanitizeUrl, buildSentryRequestContext (tags/extras/auth-ausente/vazio), buildJobContext, buildWebhookContext |
| `sentry.service.spec.ts` | 10 | isEnabled, captureJobException (enabled/disabled/error), captureWebhookException (enabled/disabled/error), captureMessage |

---

## 9. Validações executadas

| Comando | Status | Observação |
|---|---|---|
| `backend npx tsc --noEmit` | ✅ PASS | 0 erros |
| `backend npm test` | ✅ PASS | **670/670** (45 suites, +30 novos) |
| `backend npm run build` | Não executado | Build local sem Docker não disponível |
| `frontend npx tsc --noEmit` | Não executado | Sem alterações no frontend |
| `frontend npm run build` | Não executado | Sem alterações no frontend |

---

## 10. Como validar no Sentry

1. Na VM de staging, definir:
   ```
   SENTRY_ENABLED=true
   SENTRY_DSN=<DSN projeto pubsystem-backend>
   SENTRY_ENVIRONMENT=staging
   SENTRY_TEST_ENDPOINT_ENABLED=true
   ```
2. Chamar `POST /super-admin/sentry-test/backend-error` com token SUPER_ADMIN
3. Verificar no painel Sentry → Issues: `Teste Sentry backend Pub System — NestJS`
4. Confirmar tags: `source=job`, `job_name=SentryTestEndpoint`
5. Após validação: `SENTRY_TEST_ENDPOINT_ENABLED=false` e remover `SentryTestModule` de `app.module.ts`

---

## 11. Riscos restantes

| Risco | Status |
|---|---|
| SENTRY_TEST_ENDPOINT_ENABLED permanente | ⚠️ Remover após validação |
| DSN do backend reutilizando frontend | ⚠️ Criar projeto separado `pubsystem-backend` |
| Tracing habilitado sem monitorar impacto | ✅ SENTRY_TRACES_SAMPLE_RATE=0 por padrão |
| Sentry propagando erros para requests | ✅ try/catch em todos os pontos |

---

## 12. Próxima etapa recomendada

1. **Criar projeto `pubsystem-backend` no Sentry** separado do frontend
2. **Configurar vars na VM Oracle** com `SENTRY_ENABLED=true` e `SENTRY_DSN` do backend
3. **Validar em staging** com `SentryTestController`
4. **Desativar endpoint de teste** e remover `SentryTestModule`
5. **Considerar alertas Sentry**: rate de erros 500, jobs falhando, erros de webhook
