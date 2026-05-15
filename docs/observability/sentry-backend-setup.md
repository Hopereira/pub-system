# Sentry Backend NestJS — Pub System

## Objetivo

Adicionar error monitoring no backend NestJS via `@sentry/nestjs` + `@sentry/node` para capturar automaticamente exceções 5xx, erros em jobs, erros em webhooks de pagamento e unhandled rejections, com contexto operacional do Pub System.

---

## O que é capturado

| Fonte | O que captura |
|---|---|
| `SentryExceptionFilter` | Exceções HTTP 5xx (não tratadas) |
| `process.unhandledRejection` | Promises não capturadas |
| `process.uncaughtException` | Exceções não capturadas fora de requests |
| `BackupCheckJob` | Falhas no job de verificação de backup |
| `SupportSlaCheckJob` | Falhas no job de verificação de SLA |
| `PaymentService.processWebhook` | Erros ao processar webhook de gateway |
| `SentryTestController` | Erros de teste controlado (SUPER_ADMIN + feature flag) |

---

## O que NÃO é capturado

- Erros 4xx esperados: `400, 401, 403, 404, 409, 422, 429`
- `Authorization` header
- Cookies / session tokens
- Body de requests
- Senha / JWT / secret / accessToken
- Payload bruto de webhook
- Assinatura de webhook
- Dados PII (`sendDefaultPii: false`)
- Eventos se `SENTRY_ENABLED !== 'true'`

---

## Variáveis de ambiente

| Variável | Obrigatório | Padrão | Descrição |
|---|---|---|---|
| `SENTRY_ENABLED` | Não | `false` | Master switch. Nada enviado se `false` |
| `SENTRY_DSN` | Sim (se enabled) | — | DSN do projeto backend no Sentry |
| `SENTRY_ENVIRONMENT` | Não | `NODE_ENV` | Ambiente exibido no painel |
| `SENTRY_RELEASE` | Não | `pub-system@version` | Release para correlação de erros |
| `SENTRY_TRACES_SAMPLE_RATE` | Não | `0` | Tracing. Manter 0 inicialmente |
| `SENTRY_TEST_ENDPOINT_ENABLED` | Não | `false` | Ativa endpoint de teste SUPER_ADMIN |

---

## Configuração

### Arquivo principal: `sentry.module.ts`

```ts
// Inicializa apenas se SENTRY_ENABLED=true e SENTRY_DSN definido
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.SENTRY_RELEASE || 'pub-system@version',
  tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
  sendDefaultPii: false,
  beforeSend: // filtra erros 4xx esperados
});
```

### Arquivos do módulo

| Arquivo | Papel |
|---|---|
| `common/monitoring/sentry.module.ts` | Inicialização + APP_FILTER + exports |
| `common/monitoring/sentry.service.ts` | Helper para jobs e webhooks |
| `common/monitoring/sentry.utils.ts` | Sanitização de dados sensíveis |
| `common/monitoring/sentry-exception.filter.ts` | Captura exceções HTTP |

---

## Sanitização de dados sensíveis

`sanitizeSentryData()` bloqueia automaticamente:

```
password, senha, novaSenha, token, access_token, refresh_token,
authorization, cookie, cookies, secret, jwt, webhookSecret,
privateKey, secretKey, apiSecret, accessToken, publicKey
```

Valores são substituídos por `[REDACTED]`. Strings longas são truncadas em 500 chars.

---

## Exceptions HTTP

`SentryExceptionFilter` captura apenas erros **não esperados** (≥ 500).

Contexto enviado:
- `request_id` — X-Request-Id da requisição
- `tenant_id` — do tenant context / header / user.tenantId
- `user_role` — cargo do usuário autenticado
- `method` — HTTP method
- `route` — URL sanitizada (sem query params)
- `status_code` — código HTTP

**Não enviado:** Authorization, cookies, body, senha, email completo.

---

## Jobs

`SentryService.captureJobException(error, jobName, context)` usado em:

- `BackupCheckJob` — falhas no cron diário de verificação de backups
- `SupportSlaCheckJob` — falhas no cron de 15 min de SLA

Contexto enviado: `job_name`, `tenant_id` (se disponível), `job_attempt`, `queue_name`.

---

## Webhooks de pagamento

`SentryService.captureWebhookException(error, context)` captura erros em `PaymentService.processWebhook()`.

Contexto enviado: `gateway`, `event_type`, `tenant_id`, `transaction_id`, `payment_status`.

**Nunca enviado:** payload bruto, assinatura, secret, accessToken, dados do cliente.

---

## Relação com Incidents

Sentry **não cria incidentes**. Os dois sistemas coexistem independentemente:

| Sistema | Papel |
|---|---|
| `IncidentsService` | Criação/atualização de incidentes internos via DB |
| **Sentry** | Observabilidade externa — issues, alertas, release tracking |

Não há integração direta entre Sentry e IncidentsService. Isso é intencional — evita spam.

---

## Como testar em staging

1. Configurar no `.env` da VM:
   ```
   SENTRY_ENABLED=true
   SENTRY_DSN=<DSN do projeto pubsystem-backend>
   SENTRY_ENVIRONMENT=staging
   SENTRY_TEST_ENDPOINT_ENABLED=true
   ```

2. Fazer deploy

3. Chamar via curl ou Insomnia (com token SUPER_ADMIN):
   ```bash
   curl -X POST https://api.pubsystem.com.br/super-admin/sentry-test/backend-error \
     -H "Authorization: Bearer <token>"
   ```

4. Verificar em `sentry.io → pubsystem-backend → Issues`
   Buscar: `Teste Sentry backend Pub System`

5. Após validar: definir `SENTRY_TEST_ENDPOINT_ENABLED=false` e remover `SentryTestModule`

---

## Como desativar

Definir `SENTRY_ENABLED=false` (ou remover do `.env`). Nenhum evento será enviado. O processo não é afetado.

---

## Riscos restantes

| Risco | Mitigação |
|---|---|
| DSN não configurado | Sentry fica desativado graciosamente |
| SENTRY_TEST_ENDPOINT_ENABLED=true em produção | Protegido por SUPER_ADMIN + ForbiddenException |
| Dados sensíveis enviados | `sanitizeSentryData` + `sendDefaultPii: false` |
| Sentry derrubar request | `try/catch` em todas as capturas — nunca propaga |
| Tracing pesado | `tracesSampleRate: 0` por padrão |
