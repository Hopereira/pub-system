# Relatório de Sessão — ZD4.5 — Incident Impact & Acknowledge

**Data:** 2026-05-30
**Commit:** d158a33e
**Branch:** main

---

## Objetivo / Situação Inicial

O módulo de incidentes existia mas não tinha granularidade de impacto (qual escopo afetado?) nem mecanismo de reconhecimento (ACK). Operators precisavam de:
1. Saber se o incidente afeta um único tenant, vários tenants ou toda a plataforma.
2. Marcar explicitamente que o incidente foi visto/reconhecido pela equipe.
3. Converter erros de cliente (`client_errors`) em incidentes com um clique.

---

## Diagnóstico / Root Cause

- `Incident` entity não tinha campos de impacto nem de ACK.
- Não havia endpoint POST para reconhecimento — apenas CRUD básico.
- Nenhum rastreamento de `firstSeenRelease`/`activeCommit` para correlação de deploy.

---

## Documentação Consultada

- `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_4_RUNBOOKS_INCIDENTES.md`
- `docs/architecture/current-system.md`
- `backend/src/modulos/incidents/entities/incident.entity.ts` (estado antes)

---

## Arquivos Modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `backend/src/database/migrations/1751100000000-AddImpactFieldsToIncidents.ts` | migration | 8 colunas nullable: impact_scope, affected_routes, affected_services, first_seen_release, active_color, active_commit, acknowledged_at, acknowledged_by |
| `backend/src/modulos/incidents/entities/incident.entity.ts` | feat | `ImpactScope` type (13 valores) + 8 campos novos |
| `backend/src/modulos/incidents/incidents.service.ts` | feat | `resolveImpactScope()`, `acknowledgeIncident()`, `createFromClientError()`, filtros findAll (impactScope, acknowledged, source) |
| `backend/src/modulos/incidents/incidents.module.ts` | feat | `ClientErrorReport` no `TypeOrmModule.forFeature` |
| `backend/src/modulos/incidents/incidents.controller.ts` | feat | `POST /:id/acknowledge`, `POST /from-client-error/:clientErrorId` |
| `backend/src/modulos/incidents/dto/list-incidents-query.dto.ts` | feat | filtros `impactScope`, `acknowledged`, `source` |
| `backend/src/modulos/audit/entities/audit-log.entity.ts` | feat | `INCIDENT_ACKNOWLEDGED`, `CLIENT_ERROR_CONVERTED_TO_INCIDENT` no enum |
| `backend/src/modulos/incidents/tests/incidents.spec.ts` | test | +21 testes ZD4.5 |
| `frontend/src/services/superAdminIncidentService.ts` | feat | `ImpactScope` type, `IMPACT_SCOPE_CONFIG`, novos campos `IncidentItem`, filtros, `acknowledgeIncident()`, `createFromClientError()` |
| `frontend/src/app/(protected)/super-admin/incidentes/page.tsx` | feat | `ImpactScopeBadge`, filtros impactScope/acknowledged, ACK badge na lista, seção ACK no modal, botão Reconhecer |
| `frontend/src/app/(protected)/super-admin/erros/page.tsx` | feat | Botão "Converter em Incidente" na sidebar do detalhe |
| `docs/operations/incident-impact-scope.md` | docs | Referência dos 13 escopos com critérios e exemplos |

---

## ImpactScope — 13 valores

```
GLOBAL, MULTI_TENANT, SINGLE_TENANT, SINGLE_FEATURE, SINGLE_ROUTE,
INFRASTRUCTURE, FRONTEND_ONLY, BACKEND_ONLY, DEPLOY_RELATED,
BACKUP_ONLY, PAYMENT_ONLY, WEBSOCKET_ONLY, UNKNOWN
```

---

## Novos Endpoints

| Método | Rota | Guard | Descrição |
|--------|------|-------|-----------|
| POST | `/super-admin/incidents/:id/acknowledge` | SUPER_ADMIN | Idempotente — retorna `alreadyAcknowledged: true` se já ACKado |
| POST | `/super-admin/incidents/from-client-error/:clientErrorId` | SUPER_ADMIN | Dedup 30min, popula `impactScope` + `runbookSlug` automaticamente |

---

## Testes Realizados

| Teste | Resultado |
|-------|-----------|
| Backend build | ✅ exit 0 |
| Backend testes (66 suítes / 1128 testes) | ✅ |
| Frontend tsc src/ | ✅ zero erros |
| Frontend build | ✅ exit 0 |

---

## Estado Final

- Incidentes têm escopo de impacto granular com 13 valores.
- ACK é idempotente e rastreado com timestamp + operador.
- Erros de cliente viram incidentes em 1 clique (dedup 30min).
- UI mostra badges de impacto, estado ACK e metadados de deploy.

---

## Risco Residual / Próximas Ações

- ZD4.6 — Webhooks externos (GitHub Actions, Sentry, Uptime).
- ZD4.9 — UX final do cockpit de incidentes (abas Ativos/Fechados/Todos).
