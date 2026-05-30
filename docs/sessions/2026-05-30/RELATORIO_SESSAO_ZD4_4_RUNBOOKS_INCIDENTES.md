# Relatório de Sessão — ZD4.4: Runbooks Acoplados aos Incidentes

**Data**: 2026-05-30
**Fase**: ZD4.4 — Runbooks e Ações Recomendadas

---

## Objetivo

Acoplar runbooks estáticos aos incidentes do Super Admin, fornecendo orientação imediata aos administradores durante um incidente: o que aconteceu, primeiros checks, ações recomendadas, comandos seguros para copiar e quando escalar.

---

## Arquivos Criados

### Backend
- `backend/src/database/migrations/1751000000000-AddRunbookFieldsToIncidents.ts` — ADD COLUMN IF NOT EXISTS: `runbook_slug` (varchar 128) e `recommended_action` (text), ambos nullable
- `backend/src/modulos/runbooks/runbooks.registry.ts` — 14 RunbookDefinitions estáticas
- `backend/src/modulos/runbooks/runbooks.service.ts` — findAll, findBySlug, recommend, resolveSlugForAutoIncident
- `backend/src/modulos/runbooks/runbooks.controller.ts` — GET /super-admin/runbooks, /runbooks/:slug, /runbooks/recommend
- `backend/src/modulos/runbooks/runbooks.module.ts`
- `backend/src/modulos/runbooks/tests/runbooks.service.spec.ts` — 20 testes
- `backend/src/modulos/runbooks/tests/runbooks.controller.spec.ts` — 9 testes

### Frontend
- `frontend/src/services/runbooksService.ts` — listRunbooks, getRunbook, recommend
- `frontend/src/components/runbooks/RunbookPanel.tsx` — componente reutilizável com copy-only commands

### Documentação
- `docs/operations/runbooks-catalog.md` — catálogo completo + interface + mapeamento
- `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_4_RUNBOOKS_INCIDENTES.md` (este arquivo)

---

## Arquivos Modificados

- `backend/src/modulos/incidents/entities/incident.entity.ts` — +2 colunas: `runbookSlug`, `recommendedAction`
- `backend/src/modulos/incidents/incidents.service.ts` — injeção de RunbooksService + autoCreateOrUpdate atribui slug/action
- `backend/src/modulos/incidents/incidents.module.ts` — importa RunbooksModule
- `backend/src/modulos/incidents/tests/incidents.spec.ts` — +2 testes de autoatribuição de runbook + mock de RunbooksService
- `backend/src/app.module.ts` — registra RunbooksModule
- `frontend/src/services/superAdminIncidentService.ts` — +runbookSlug, +recommendedAction no IncidentItem
- `frontend/src/app/(protected)/super-admin/incidentes/page.tsx` — bloco "Runbook / Ação Recomendada" no modal de detalhe
- `frontend/src/app/(protected)/super-admin/erros/page.tsx` — runbook sugerido na sidebar de detalhe de erro (critical/error)

---

## Endpoints

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| GET | `/super-admin/runbooks` | SUPER_ADMIN | Listar todos os 14 runbooks |
| GET | `/super-admin/runbooks/:slug` | SUPER_ADMIN | Buscar runbook por slug |
| GET | `/super-admin/runbooks/recommend` | SUPER_ADMIN | Recomendar runbook por source/service/severity |

---

## Runbooks Implementados (14)

| Slug | Severidade | Categoria |
|------|-----------|-----------|
| p0-global-api-down | P0 | BACKEND |
| p0-login-down | P0 | BACKEND |
| p0-orders-down | P0 | BACKEND |
| p0-rollback-executed | P0 | DEPLOY |
| p0-rollback-failed | P0 | DEPLOY |
| p1-deploy-failed | P1 | DEPLOY |
| p1-kill-switch-changed | P1 | INFRA |
| p1-backup-degraded | P1 | BACKUP |
| p1-redis-down | P1 | INFRA |
| p1-disk-high | P1 | INFRA |
| p1-frontend-react-errors | P1 | FRONTEND |
| p1-tenant-only | P1 | TENANT |
| p1-websocket-down | P1 | WEBSOCKET |
| p1-payment-webhook-failing | P1 | PAYMENT |

---

## Garantias de Segurança

- **Zero execução automática**: comandos são somente-cópia (clipboard API), nunca executados pelo sistema
- **Zero segredos**: nenhum token, senha ou secret nos runbooks
- **Zero destrutivo**: sem botões que disparam scripts ou actions destrutivas
- **Super Admin-only**: todos os endpoints verificam `user.cargo === 'SUPER_ADMIN'`
- **Comandos dangerous-manual-approval**: exibem aviso visual + "confirmar antes"
- **Runbooks estáticos**: sem DB, sem estado mutável para runbooks

---

## Testes

- `runbooks.service.spec.ts`: 20 testes (findAll, findBySlug, recommend × 14 mapeamentos, resolveSlugForAutoIncident)
- `runbooks.controller.spec.ts`: 9 testes (403 non-SA, 404 inexistente, list, recommend null)
- `incidents.spec.ts`: +2 testes (autoatribuição de runbook com slug, autoatribuição null sem mapeamento)

---

## Zero Alterações de Scripts/CI/CD

- Nenhum script de deploy/rollback/flags alterado
- Nenhum arquivo de CI alterado
- Nenhuma variável de ambiente nova necessária
