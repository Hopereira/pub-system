# Relatório de Sessão — Sprint 1: Tenant Lifecycle Base

**Data:** 2026-05-17  
**Branch:** feat/tenant-lifecycle-sprint1  
**Status:** ✅ COMPLETO — tsc 0 erros, build ✅, 690/690 testes ✅

---

## Objetivo

Implementar a base segura do ciclo de vida de tenants (Sprint 1), incluindo:
- Campos tipados de lifecycle na tabela `tenants`
- Proteção do tenant demo interno (`pub-demo`) contra ações automáticas
- Ações Super Admin para marcar/desmarcar Demo Interno
- Métricas ajustadas para excluir DEMO_INTERNAL
- Badge visual DEMO no frontend

---

## Arquivos Alterados

### Backend

#### Novo arquivo
- `backend/src/database/migrations/1748400000000-TenantLifecycleFields.ts`
  - Cria ENUM `tenant_lifecycle_type_enum` ('NORMAL', 'DEMO_INTERNAL')
  - Adiciona 10 colunas: `lifecycle_type`, `trial_ends_at`, `suspended_at`, `suspension_reason`, `deletion_notice_sent_at`, `scheduled_deletion_at`, `deleted_at`, `billing_enabled`, `auto_suspend_enabled`, `auto_delete_enabled`
  - Backfill: `pub-demo` → DEMO_INTERNAL, billing_enabled=false, auto_suspend/delete=false
  - Backfill: tenants TRIAL → `trial_ends_at = created_at + 14 dias`
  - Migra `suspendedAt`/`suspensionReason` do JSONB config para colunas tipadas

#### Entidade
- `backend/src/common/tenant/entities/tenant.entity.ts`
  - Novo enum exportado `LifecycleType { NORMAL, DEMO_INTERNAL }`
  - 10 novos campos com decorators TypeORM
  - Novos métodos: `isDemoInternal()`, `isTrialExpired()`

#### Serviço
- `backend/src/common/tenant/services/super-admin.service.ts`
  - Import de `LifecycleType`
  - `TenantSummary` interface: `+lifecycleType`, `+trialEndsAt`
  - `listTenants()`: usa `trialEndsAt` da coluna real (fallback para `createdAt + 14d`)
  - `suspendTenant()`: bloqueia DEMO_INTERNAL com ForbiddenException; usa colunas tipadas `suspendedAt`/`suspensionReason`
  - `reactivateTenant()`: limpa `suspendedAt`/`suspensionReason` ao reativar
  - `deleteTenant()`: bloqueia DEMO_INTERNAL; usa coluna tipada `deletedAt`
  - `hardDeleteTenant()`: bloqueia DEMO_INTERNAL
  - `getPlatformMetrics()`: exclui DEMO_INTERNAL de `novosTrials7dias`
  - `getDashboardSummary()`: exclui DEMO_INTERNAL de `trialExpirando7d`
  - **Novo:** `markAsDemo(tenantId, reason, actor)` — com audit + timeline
  - **Novo:** `unmarkAsDemo(tenantId, reason, actor)` — com audit + timeline

#### Controller
- `backend/src/common/tenant/controllers/super-admin.controller.ts`
  - `POST /super-admin/tenants/:id/mark-as-demo`
  - `POST /super-admin/tenants/:id/unmark-as-demo`

#### Provisioning
- `backend/src/common/tenant/services/tenant-provisioning.service.ts`
  - Novos tenants TRIAL recebem `trialEndsAt = agora + 14 dias`, `lifecycleType = NORMAL`, `billingEnabled = true`, `autoSuspendEnabled = true`, `autoDeleteEnabled = false`

### Frontend

- `frontend/src/services/superAdminService.ts`
  - `TenantSummary`: `+lifecycleType`, `+trialEndsAt`
  - `markAsDemo(tenantId, reason)`
  - `unmarkAsDemo(tenantId, reason)`

- `frontend/src/app/(protected)/super-admin/tenants/page.tsx`
  - Badge **DEMO** (ícone Shield, cor roxa) na coluna Empresa para DEMO_INTERNAL
  - Linha com fundo roxo sutil para DEMO_INTERNAL
  - Nova coluna **Trial** — mostra dias restantes, "Expirado", "Expira hoje" (vazio para DEMO)
  - Botão **Shield** — marcar como Demo Interno
  - Botão **ShieldOff** — remover proteção Demo (exclusivo para DEMO_INTERNAL)
  - Botão Suspender: desabilitado + tooltip para DEMO_INTERNAL
  - Botão Alterar Plano: desabilitado + tooltip para DEMO_INTERNAL
  - `formatTrialEndsAt()`: helper que calcula dias restantes com coloração semântica

---

## Regras de Negócio Implementadas

| Regra | Implementação |
|---|---|
| `pub-demo` é DEMO_INTERNAL permanentemente | Backfill na migration |
| DEMO_INTERNAL não pode ser suspenso | `ForbiddenException` em `suspendTenant()` |
| DEMO_INTERNAL não pode ser soft-deleted | `ForbiddenException` em `deleteTenant()` |
| DEMO_INTERNAL não pode ser hard-deleted | `ForbiddenException` em `hardDeleteTenant()` |
| DEMO_INTERNAL não conta como trial nas métricas | `lifecycle_type != 'DEMO_INTERNAL'` nas queries |
| Novos tenants TRIAL têm `trialEndsAt` preenchido | `tenant-provisioning.service.ts` |
| Tenants TRIAL existentes têm `trialEndsAt` preenchido | Backfill na migration |
| Super Admin pode marcar/desmarcar Demo com audit | `markAsDemo()` / `unmarkAsDemo()` |

---

## O que está fora do escopo (Sprint 1)

- Jobs automáticos de expiração de trial
- Emails automáticos de aviso de expiração
- Auto-suspensão automática por `auto_suspend_enabled`
- Auto-delete (o campo existe mas nunca é ativado automaticamente)
- Alterações em auth, planos, legal pages

---

## Validações

| Check | Resultado |
|---|---|
| `npx tsc --noEmit` (backend) | ✅ 0 erros |
| `npx tsc --noEmit` (frontend) | ✅ 0 erros |
| `npm run build` (backend) | ✅ SUCCESS |
| `npm run build` (frontend) | ✅ Compiled successfully in 80s |
| `npm test` (backend) | ✅ 690/690 testes, 46 suites |

---

## Critérios de Aceite — Status

- [x] `pub-demo` aparece com badge DEMO no frontend
- [x] `pub-demo` é protegido contra suspensão, soft delete e hard delete
- [x] Tenants TRIAL continuam funcionando normalmente
- [x] Tenants pagantes (ATIVO) não são afetados
- [x] Nenhuma deleção automática ativa
- [x] Migration é não-breaking (todas as colunas são nullable ou têm DEFAULT seguro)
- [x] Super Admin pode marcar/desmarcar Demo com audit trail completo
