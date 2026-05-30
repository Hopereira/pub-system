# External Webhooks — ZD4.6

## Visão geral

Quatro endpoints internos que recebem sinais externos e os transformam em **auditoria + incidente + alerta + runbook** automaticamente.

```
POST /internal/alerts/github-actions   X-Internal-Secret
POST /internal/alerts/sentry           X-Sentry-Secret
POST /internal/alerts/uptime           X-Uptime-Secret
POST /internal/alerts/synthetic        X-Synthetic-Secret
```

Todos retornam `202 Accepted` imediatamente. O processamento é assíncrono e não quebra o sistema em caso de falha.

---

## Segurança

| Variável de ambiente       | Header exigido        | Se não configurada |
|----------------------------|-----------------------|--------------------|
| `INTERNAL_ALERTS_SECRET`   | `X-Internal-Secret`   | 503                |
| `SENTRY_WEBHOOK_SECRET`    | `X-Sentry-Secret`     | 503                |
| `UPTIME_WEBHOOK_SECRET`    | `X-Uptime-Secret`     | 503                |
| `SYNTHETIC_WEBHOOK_SECRET` | `X-Synthetic-Secret`  | 503                |

- Secret errado → `401 Unauthorized`
- Payload > 32KB → `413 Payload Too Large`
- Dados sanitizados: sem stack trace completa, sem tokens, sem CPF/CNPJ, sem e-mails sensíveis

---

## GitHub Actions

### Endpoint

```
POST /internal/alerts/github-actions
X-Internal-Secret: $INTERNAL_ALERTS_SECRET
```

### Payload

```json
{
  "event": "deploy_started | deploy_succeeded | deploy_failed | rollback_executed",
  "runId": "26682875026",
  "commit": "abc1234",
  "branch": "main",
  "workflow": "CI/CD Pipeline",
  "deployStrategy": "blue-green",
  "activeColorBefore": "blue",
  "activeColorAfter": "green",
  "status": "success | failure",
  "timestamp": "2026-05-30T14:00:00Z"
}
```

### Matriz de impacto

| Evento              | Audit                | Incidente             | Alerta         |
|---------------------|----------------------|-----------------------|----------------|
| `deploy_started`    | DEPLOY_EXECUTED info | —                     | —              |
| `deploy_succeeded`  | DEPLOY_EXECUTED info | —                     | —              |
| `deploy_failed`     | DEPLOY_FAILED error  | P1 DEPLOY_RELATED     | warning        |
| `rollback_executed` | ROLLBACK_EXECUTED    | P0 DEPLOY_RELATED     | critical       |

### Como configurar no GitHub Actions

```yaml
- name: Notify deploy event
  if: always()
  run: |
    curl -s -X POST "${{ vars.BACKEND_URL }}/internal/alerts/github-actions" \
      -H "Content-Type: application/json" \
      -H "X-Internal-Secret: ${{ secrets.INTERNAL_ALERTS_SECRET }}" \
      -d '{
        "event": "${{ job.status == 'success' && 'deploy_succeeded' || 'deploy_failed' }}",
        "runId": "${{ github.run_id }}",
        "commit": "${{ github.sha }}",
        "branch": "${{ github.ref_name }}",
        "workflow": "${{ github.workflow }}"
      }' || true
```

---

## Sentry

### Endpoint

```
POST /internal/alerts/sentry
X-Sentry-Secret: $SENTRY_WEBHOOK_SECRET
```

### Payload (mínimo suportado)

```json
{
  "action": "issue_alert",
  "title": "TypeError: Cannot read properties of undefined",
  "level": "error | fatal | warning",
  "culprit": "/auth/login",
  "url": "https://sentry.io/...",
  "release": "1.4.2",
  "environment": "production",
  "message": "Resumo do erro",
  "count": 42
}
```

### Mapeamento automático

| Culprit / URL              | ImpactScope      | Runbook sugerido      |
|----------------------------|------------------|-----------------------|
| `/auth/login`              | GLOBAL           | p0-login-down         |
| `/pedidos`, `/comandas`    | SINGLE_ROUTE     | p0-orders-down        |
| `/super-admin`             | FRONTEND_ONLY    | p1-frontend-*         |
| `5xx`, backend             | BACKEND_ONLY     | p1-api-*              |
| outros                     | FRONTEND_ONLY    | —                     |

### Como configurar no Sentry

Sentry → Project Settings → Integrations → Webhooks:
- URL: `https://api.pubsystem.com.br/internal/alerts/sentry`
- Header custom: `X-Sentry-Secret: <valor>`
- Triggers: Issue Alert, Error Alert

---

## Uptime Monitor

### Endpoint

```
POST /internal/alerts/uptime
X-Uptime-Secret: $UPTIME_WEBHOOK_SECRET
```

### Payload normalizado

```json
{
  "monitor": "api-health",
  "url": "https://api.pubsystem.com.br/health",
  "status": "down | up | degraded",
  "statusCode": 503,
  "durationMs": 120000,
  "checkedAt": "2026-05-30T14:00:00Z",
  "reason": "Connection refused"
}
```

### Mapeamento

| Monitor / URL          | Se down                    | Se up                           |
|------------------------|----------------------------|---------------------------------|
| `/health`              | Incidente P0 GLOBAL        | Evento `auto_recovered` no incidente aberto |
| `/health/ready`        | Incidente P1 INFRASTRUCTURE| Evento `auto_recovered`         |
| `/auth/login`          | Incidente P1 FRONTEND_ONLY | Evento `auto_recovered`         |
| frontend / demo        | Incidente P1 FRONTEND_ONLY | Evento `auto_recovered`         |

> **Importante**: O status `up` **não fecha** o incidente automaticamente. Apenas adiciona um evento "recuperado". O fechamento é manual.

### Como configurar no UptimeRobot

Alert Contact → Webhook:
- URL: `https://api.pubsystem.com.br/internal/alerts/uptime`
- HTTP Method: POST
- Content-Type: `application/json`
- Post value:
```json
{
  "monitor": "*monitorFriendlyName*",
  "url": "*monitorURL*",
  "status": "*alertType*",
  "statusCode": *httpStatusCode*,
  "checkedAt": "*alertDateTime*"
}
```
- Add custom header: `X-Uptime-Secret: <valor>`

### Como configurar no Better Stack

Better Stack → Monitors → Webhook:
- URL: `https://api.pubsystem.com.br/internal/alerts/uptime`
- Headers: `X-Uptime-Secret: <valor>`
- Body template (same fields above)

---

## Synthetic Monitor

### Endpoint

```
POST /internal/alerts/synthetic
X-Synthetic-Secret: $SYNTHETIC_WEBHOOK_SECRET
```

### Payload

```json
{
  "check": "super-admin-login | tenant-admin-login | orders-read | products-read | tenant-isolation",
  "status": "passed | failed",
  "route": "/auth/login",
  "tenantSlug": "smoke-tenant",
  "error": "timeout",
  "timestamp": "2026-05-30T14:00:00Z"
}
```

### Mapeamento

| Check                  | Severidade | ImpactScope     |
|------------------------|------------|-----------------|
| `super-admin-login`    | critical   | GLOBAL          |
| `tenant-admin-login`   | critical   | GLOBAL          |
| `orders-read`          | high       | SINGLE_ROUTE    |
| `products-read`        | high       | BACKEND_ONLY    |
| `tenant-isolation`     | critical   | GLOBAL          |

- `status: passed` → adiciona evento `auto_recovered` no incidente aberto (se existir), sem criar novo incidente.

---

## Frontend — Painel de Incidentes

Na página `/super-admin/incidentes`:

**Badges de origem** aparecem ao lado do título:
- GitHub Actions → cinza
- Sentry → violeta
- Uptime Monitor → azul claro
- Synthetic Monitor → teal
- Erro de cliente → laranja

**Filtro "Origem"** na barra de filtros aceita os mesmos valores acima.

---

## Variáveis de ambiente

Adicionar ao `.env` de produção:

```env
INTERNAL_ALERTS_SECRET=<segredo_compartilhado_com_gh_actions>
SENTRY_WEBHOOK_SECRET=<segredo_configurado_no_sentry>
UPTIME_WEBHOOK_SECRET=<segredo_configurado_no_uptimerobot>
SYNTHETIC_WEBHOOK_SECRET=<segredo_do_seu_runner_sintetico>
```

---

## Arquivos criados/modificados

### Backend
- `backend/src/modulos/external-alerts/external-alerts.module.ts`
- `backend/src/modulos/external-alerts/external-alerts.service.ts`
- `backend/src/modulos/external-alerts/external-alerts.controller.ts`
- `backend/src/modulos/external-alerts/dto/external-alerts.dto.ts`
- `backend/src/modulos/external-alerts/tests/external-alerts.spec.ts`
- `backend/src/database/migrations/1751200000000-AddExternalWebhooksAuditActions.ts`
- `backend/src/modulos/audit/entities/audit-log.entity.ts` — 6 novos AuditAction
- `backend/src/modulos/incidents/incidents.service.ts` — `autoCreateOrUpdate` estendido + `addEventToOpenIncidentBySource`
- `backend/src/app.module.ts` — ExternalAlertsModule registrado

### Frontend
- `frontend/src/app/(protected)/super-admin/incidentes/page.tsx` — SOURCE_OPTIONS, SOURCE_BADGE_CONFIG, SourceBadge, filtro Origem
