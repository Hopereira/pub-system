# Fase ZD4.2 — Eventos Operacionais: Deploy, Rollback, Kill Switch no Painel

**Data:** 2026-05-30  
**Sessão:** ZD4.2  
**Branch:** main (após ZD4.3)

---

## 1. Resumo Executivo

| Item | Status |
|---|---|
| Endpoint interno `/internal/operations/deploy-event` | ✅ |
| Endpoint interno `/internal/operations/rollback-event` | ✅ |
| Endpoint interno `/internal/operations/kill-switch-event` | ✅ |
| Endpoint interno `/internal/operations/smoke-event` | ✅ |
| `X-Internal-Secret` obrigatório (503 se não configurado, 401 se errado) | ✅ |
| `deploy_failed` → incidente P1 + audit + alerta externo | ✅ |
| `rollback_executed` → incidente P0 + audit critical + alerta externo critical | ✅ |
| `rollback_failed` → incidente P0 + audit + alerta externo critical | ✅ |
| `kill_switch_changed` → audit + alerta (incidente se flag crítica) | ✅ |
| `smoke_failed` → incidente + audit + alerta externo critical | ✅ |
| `smoke_passed` / `deploy_succeeded` → apenas audit (sem ruído) | ✅ |
| Falha de notificação nunca quebra deploy/rollback/scripts | ✅ |
| `bash -n` nos 3 scripts | ✅ |
| Migration segura (ADD VALUE IF NOT EXISTS) | ✅ |
| Backend build | ✅ exit 0 |
| Backend testes | ✅ 64 suítes / 1072 testes |

---

## 2. Arquivos criados/alterados

| Arquivo | Tipo | Descrição |
|---|---|---|
| `backend/src/database/migrations/1750950000000-AddOperationalEventsAuditActions.ts` | Novo | Adiciona 7 valores ao enum PostgreSQL (ADD VALUE IF NOT EXISTS) |
| `backend/src/modulos/audit/entities/audit-log.entity.ts` | Alterado | 7 novos valores no enum TypeScript AuditAction |
| `backend/src/modulos/operations/dto/internal-operations-events.dto.ts` | Novo | DTOs com validação class-validator para os 4 payloads |
| `backend/src/modulos/operations/internal-operations-alerts.service.ts` | Novo | Lógica de dispatch: audit + incidente + alerta por evento |
| `backend/src/modulos/operations/internal-operations-alerts.controller.ts` | Novo | 4 endpoints POST com validação de secret header |
| `backend/src/modulos/operations/operations.module.ts` | Alterado | Registra novos controller/service, importa IncidentsModule e AlertingModule |
| `backend/src/modulos/operations/tests/internal-operations-alerts.spec.ts` | Novo | 17 testes unitários |
| `scripts/deploy-blue-green.sh` | Alterado | notify_internal_deploy em started/succeeded/failed |
| `scripts/rollback-global.sh` | Alterado | notify_internal_rollback em executed/failed |
| `scripts/emergency-flags.sh` | Alterado | notify_internal_kill_switch em disable/enable |
| `docs/operations/operations-events.md` | Novo | Documentação completa |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_2_EVENTOS_OPERACIONAIS.md` | Novo | Este relatório |

---

## 3. Variável de ambiente adicionada

| Variável | Padrão | Descrição |
|---|---|---|
| `INTERNAL_ALERTS_SECRET` | — | Secret compartilhado entre scripts e API; sem ele os endpoints retornam 503 |
| `INTERNAL_OPERATIONS_URL` | `http://localhost:3000/internal/operations` | URL base dos endpoints internos |

---

## 4. Arquitetura de dispatch

```
Script (deploy/rollback/emergency-flags)
  ↓ curl best-effort (|| true)
POST /internal/operations/{event}
  → validateSecret() — 503 sem config, 401 se errado
  → 202 Accepted (assíncrono)
  ↓
InternalOperationsAlertsService.handle{Event}()
  ├── AuditService.log()          — forense
  ├── IncidentsService.autoCreateOrUpdate()  — se P0/P1
  └── SuperAdminAlertService.alert()         — interno + externo (AlertingService)
```

---

## 5. Testes adicionados (17 testes)

| Grupo | Cenários testados |
|---|---|
| Segurança | 503 sem secret, 401 secret errado, 401 ausente, 202 correto |
| deploy_succeeded | Cria audit DEPLOY_EXECUTED; sem incidente; sem alerta |
| deploy_failed | Audit DEPLOY_FAILED + incidente high + alerta warning; falha não propaga |
| rollback_executed | Audit critical + incidente critical + alerta critical |
| rollback_failed | Audit ROLLBACK_FAILED + incidente critical |
| kill_switch (não crítica) | Audit + alerta warning; sem incidente |
| kill_switch (crítica) | Audit + incidente + alerta critical |
| smoke_failed | Audit + incidente + alerta critical |
| smoke_passed | Apenas audit SMOKE_PASSED; sem incidente; sem alerta |
| Resiliência | Falha de serviço não lança exceção |
| Endpoints | rollback-event, kill-switch-event, smoke-event aceitam payload |

---

## 6. Garantia de não-interferência nos scripts

```bash
notify_internal_deploy() {
  ...
  curl ... >/dev/null 2>&1 || true  # Nunca falha o script
}
```

Se `INTERNAL_ALERTS_SECRET` não estiver configurado: função retorna `0` imediatamente.  
Se `curl` atingir timeout (5s) ou retornar erro: `|| true` preserva o `set -e`.

---

## 7. Migration — sem risco

`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'DEPLOY_EXECUTED'`

- PostgreSQL não requer lock de tabela para `ADD VALUE`
- `IF NOT EXISTS` torna idempotente
- `down()` é no-op intencional (PostgreSQL não suporta DROP VALUE)

---

## 8. Validação final

| Comando | Resultado |
|---|---|
| `npm run build` (backend) | ✅ exit 0 |
| `npm test` (backend) | ✅ 64 suítes / 1072 testes |
| `bash -n scripts/deploy-blue-green.sh` | ✅ exit 0 |
| `bash -n scripts/rollback-global.sh` | ✅ exit 0 |
| `bash -n scripts/emergency-flags.sh` | ✅ exit 0 |

---

## 9. Próxima fase

**ZD4.4 — Runbooks acoplados aos incidentes**  
Cada incidente operacional (deploy_failed, rollback, smoke_failed) deve exibir "o que fazer agora" — ações recomendadas estruturadas vinculadas ao tipo de incidente.
