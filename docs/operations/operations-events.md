# Eventos Operacionais — ZD4.2

Registro automático de eventos de deploy, rollback, kill switch e smoke no painel Super Admin. Eventos críticos geram auditoria forense, incidentes e alertas externos.

---

## Endpoints internos

Todos exigem header `X-Internal-Secret` com o valor de `INTERNAL_ALERTS_SECRET`.  
Se a variável não estiver configurada, retorna **503**. Secret errado retorna **401**.  
Sucesso retorna **202 Accepted** (assíncrono — processamento continua em background).

| Método | Rota | Evento |
|---|---|---|
| POST | `/internal/operations/deploy-event` | Deploy blue-green |
| POST | `/internal/operations/rollback-event` | Rollback global |
| POST | `/internal/operations/kill-switch-event` | Kill switch alterado |
| POST | `/internal/operations/smoke-event` | Smoke check |

---

## Variável de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `INTERNAL_ALERTS_SECRET` | Sim (para funcionar) | Secret compartilhado entre scripts e API |
| `INTERNAL_OPERATIONS_URL` | Não | URL base dos endpoints (default: `http://localhost:3000/internal/operations`) |

> Se `INTERNAL_ALERTS_SECRET` não estiver definido nos scripts, as chamadas `curl` são silenciosamente ignoradas.

---

## Payloads

### Deploy event

```json
{
  "event": "deploy_started | deploy_succeeded | deploy_failed",
  "source": "deploy-blue-green.sh",
  "runId": "26682875026",
  "commit": "abc123",
  "branch": "main",
  "activeColorBefore": "blue",
  "activeColorAfter": "green",
  "smokeStatus": "ok | failed | unknown",
  "timestamp": "2026-05-30T10:00:00Z"
}
```

### Rollback event

```json
{
  "event": "rollback_executed | rollback_failed",
  "source": "rollback-global.sh",
  "fromColor": "green",
  "toColor": "blue",
  "reason": "deploy_failed | manual_p0 | smoke_failed | target_unhealthy",
  "commitBefore": "abc123",
  "commitAfter": "def456",
  "durationMs": 3000,
  "timestamp": "2026-05-30T10:00:00Z"
}
```

### Kill switch event

```json
{
  "event": "kill_switch_changed",
  "source": "emergency-flags.sh",
  "flag": "NEW_ORDER_FLOW_ENABLED",
  "oldValue": "true",
  "newValue": "false",
  "action": "disable | enable",
  "timestamp": "2026-05-30T10:00:00Z"
}
```

### Smoke event

```json
{
  "event": "smoke_passed | smoke_failed",
  "source": "deploy-blue-green.sh",
  "target": "domain | blue | green",
  "activeColor": "blue",
  "checks": [
    { "name": "health", "status": "ok" },
    { "name": "ready", "status": "failed" }
  ],
  "timestamp": "2026-05-30T10:00:00Z"
}
```

---

## O que cada evento gera

| Evento | Audit Log | Incidente | Alerta interno | Alerta externo |
|---|---|---|---|---|
| `deploy_started` | — | — | — | — |
| `deploy_succeeded` | `DEPLOY_EXECUTED` (info) | — | — | — |
| `deploy_failed` | `DEPLOY_FAILED` (error) | P1 (high) | warning | ✅ warning |
| `rollback_executed` | `ROLLBACK_EXECUTED` (critical) | P0 (critical) | critical | ✅ critical |
| `rollback_failed` | `ROLLBACK_FAILED` (critical) | P0 (critical) | critical | ✅ critical |
| `kill_switch_changed` (não crítica) | `KILL_SWITCH_CHANGED` (warning) | — | warning | ✅ warning |
| `kill_switch_changed` (crítica) | `KILL_SWITCH_CHANGED` (warning) | high | critical | ✅ critical |
| `smoke_passed` | `SMOKE_PASSED` (info) | — | — | — |
| `smoke_failed` | `SMOKE_FAILED` (error) | high | critical | ✅ critical |

### Flags consideradas críticas (geram incidente se desativadas)

- `AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED`
- `FUNCIONARIOS_WS_ENABLED`
- `TRIAL_LIFECYCLE_ENABLED`
- `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE`

---

## Scripts alterados

### `scripts/deploy-blue-green.sh`

Chamadas adicionadas (todas `|| true`):
- Início do `main()` → `notify_internal_deploy "deploy_started"`
- Smoke via domínio falhou → `notify_internal_deploy "deploy_failed"`
- Deploy concluído → `notify_internal_deploy "deploy_succeeded"`

### `scripts/rollback-global.sh`

- Container anterior não saudável → `notify_internal_rollback "rollback_failed" ...`
- Rollback concluído → `notify_internal_rollback "rollback_executed" ...`

### `scripts/emergency-flags.sh`

- `disable_flag()` → `notify_internal_kill_switch "disable" ...`
- `enable_flag()` → `notify_internal_kill_switch "enable" ...`

**Garantia:** se `INTERNAL_ALERTS_SECRET` não estiver definido, a função retorna 0 imediatamente sem `curl`. Se `curl` falhar, `|| true` garante que o script continua.

---

## Segurança

- Secret nunca é logado nos scripts (passado direto no header, sem `echo`)
- Endpoint retorna 503 se secret não configurado (não expõe endpoint sem proteção)
- Payload sanitizado pelo `InternalOperationsAlertsService` antes de repassar a outros serviços
- Campos sensíveis (secrets, passwords) nunca constam nos payloads — somente metadados operacionais
- `@Public()` no controller, mas validação de secret é o primeiro passo — sem token JWT necessário (scripts não têm contexto de sessão)

---

## Como testar

```bash
# Configurar secret localmente
export INTERNAL_ALERTS_SECRET=test-secret-local
export INTERNAL_OPERATIONS_URL=http://localhost:3000/internal/operations

# Testar deploy_succeeded
curl -X POST "$INTERNAL_OPERATIONS_URL/deploy-event" \
  -H "Content-Type: application/json" \
  -H "X-Internal-Secret: $INTERNAL_ALERTS_SECRET" \
  -d '{"event":"deploy_succeeded","commit":"abc123","activeColorBefore":"blue","activeColorAfter":"green"}'
# Esperado: 202 {"accepted":true}

# Testar sem secret (deve retornar 503)
curl -X POST "$INTERNAL_OPERATIONS_URL/deploy-event" \
  -H "Content-Type: application/json" \
  -d '{"event":"deploy_succeeded"}'

# Testar rollback
curl -X POST "$INTERNAL_OPERATIONS_URL/rollback-event" \
  -H "Content-Type: application/json" \
  -H "X-Internal-Secret: $INTERNAL_ALERTS_SECRET" \
  -d '{"event":"rollback_executed","fromColor":"green","toColor":"blue","reason":"smoke_failed"}'

# Verificar sintaxe dos scripts
bash -n scripts/deploy-blue-green.sh
bash -n scripts/rollback-global.sh
bash -n scripts/emergency-flags.sh
```

---

## Migration

`1750950000000-AddOperationalEventsAuditActions.ts` — adiciona 7 valores ao enum PostgreSQL `audit_logs_action_enum` com `ADD VALUE IF NOT EXISTS` (seguro, sem recriar enum, sem perda de dados):

- `DEPLOY_EXECUTED`, `DEPLOY_FAILED`, `ROLLBACK_EXECUTED`, `ROLLBACK_FAILED`, `KILL_SWITCH_CHANGED`, `SMOKE_PASSED`, `SMOKE_FAILED`
