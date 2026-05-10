# Super Admin 360° — Auditoria de Reaproveitamento Frontend/Backend

**Data:** 2026-05-09 | **Fase:** 11

---

## 1. O que já existe

### Backend — Já implementado

| Arquivo | O que tem |
|---------|-----------|
| `super-admin.controller.ts` | 14 endpoints: metrics, tenants CRUD, suspend, reactivate, plan, funcionarios, reset-password, resend-email, generate-password-link, empresa, hard-delete |
| `super-admin.service.ts` | getPlatformMetrics, listTenants (N+1 por tenant), getTenantDetails, suspendTenant, reactivateTenant, changeTenantPlan, updateTenant, resetAdminPassword, listTenantFuncionarios, deleteTenant, hardDeleteTenant, getEmpresaByTenantId, updateEmpresaByTenantId |
| `backup-check.job.ts` | `runManualCheck()` retorna status, latestBackup, ageHours, totalBackups — já pronto para endpoint |
| `alert.service.ts` | AlertService com contadores de eventos (HTTP 500, queue failures, RLS risks, WS auth failures) |
| `health.controller.ts` | /health, /health/live, /health/ready com DB+Redis+BullMQ+SMTP |

### Frontend — Já implementado

| Arquivo | O que tem |
|---------|-----------|
| `app/(protected)/super-admin/page.tsx` | Dashboard com 4 cards de métricas, tabela de tenants com ações inline, modal de criação |
| `components/super-admin/TenantDetailsModal.tsx` | 4 abas: Informações, Funcionários, Empresa, Resetar Senha |
| `services/superAdminService.ts` | 13 métodos: getMetrics, listTenants, getTenantDetails, createTenant, suspendTenant, reactivateTenant, changePlan, checkSlugAvailability, updateTenant, resetAdminPassword, listTenantFuncionarios, deleteTenant/hardDeleteTenant, getEmpresaByTenant, updateEmpresaByTenant |
| `app/(protected)/super-admin/tenants/page.tsx` | Página separada de tenants (a verificar) |
| `app/(protected)/super-admin/planos/` | Gerenciamento de planos |
| `app/(protected)/super-admin/pagamentos/` | Configuração de pagamentos |

---

## 2. O que será reaproveitado (sem alterar)

- Todos os 14 endpoints existentes — NÃO removidos, NÃO alterados
- Todos os 13 métodos do `superAdminService.ts` — NÃO alterados, apenas novos adicionados
- Modal `TenantDetailsModal` — evolução por adição de abas, sem remover as 4 existentes
- `page.tsx` do dashboard — evolução por adição de seções, sem remover cards existentes
- Tipos `PlatformMetrics`, `TenantSummary`, `TenantDetails`, etc. — NÃO alterados
- `getStatusBadge`, `getPlanoBadge` helpers — reaproveitados
- `BackupCheckJob.runManualCheck()` — reutilizado no novo endpoint

---

## 3. O que será criado (incremental)

### Backend

| O que | Onde | Método |
|-------|------|--------|
| `getTenantHealth(tenantId)` | `super-admin.service.ts` | Calcula alertas por tenant sem migration |
| `getBackupStatus()` | `super-admin.service.ts` | Delega para `BackupCheckJob.runManualCheck()` |
| `getDashboardSummary()` | `super-admin.service.ts` | Agrega métricas + saúde geral + backup |
| `GET /super-admin/tenants/:id/health` | `super-admin.controller.ts` | Novo endpoint |
| `GET /super-admin/backups/status` | `super-admin.controller.ts` | Novo endpoint |
| `GET /super-admin/dashboard/summary` | `super-admin.controller.ts` | Novo endpoint |

### Frontend

| O que | Onde | Tipo |
|-------|------|------|
| `TenantHealth` interface | `superAdminService.ts` | Novo tipo |
| `BackupStatus` interface | `superAdminService.ts` | Novo tipo |
| `getTenantHealth(id)` | `superAdminService.ts` | Novo método |
| `getBackupStatus()` | `superAdminService.ts` | Novo método |
| Aba "Saúde" no modal | `TenantDetailsModal.tsx` | Nova aba (additive) |
| Aba "Ações" no modal | `TenantDetailsModal.tsx` | Reúne ações existentes |
| Card backup no dashboard | `super-admin/page.tsx` | Novo card na grid |
| Filtros de status/plano | `super-admin/page.tsx` | Novos filtros no header da tabela |
| Botão "Ver Detalhes" na tabela | `super-admin/page.tsx` | Abre TenantDetailsModal existente |

---

## 4. O que NÃO será alterado

- Schema do banco — nenhuma migration
- Autenticação JWT — nenhuma mudança
- Guards e permissões — nenhuma mudança
- Payloads existentes — backward compatible
- Lógica de negócio existente — nenhuma mudança
- Hard delete — apenas protegido visualmente (aviso), sem mudar comportamento
- Endpoints existentes — nenhuma remoção

---

## 5. Riscos

| Risco | Probabilidade | Mitigação |
|-------|-------------|-----------|
| `listTenants()` faz N+1 queries por tenant | Médio | Não piorar — novo endpoint `health` é por tenant individual |
| `BackupCheckJob` lê sistema de arquivos — pode não existir em container | Médio | Endpoint retorna status degraded graciosamente |
| Alertas calculados sem dados reais de pagamento | Baixo | `PAYMENT_UNKNOWN` exibido como indisponível, não falso |
| TenantDetailsModal já tem 749 linhas | Baixo | Adição de abas controlada, sem refatoração |

---

## 6. Plano incremental

1. ✅ Backend: `getTenantHealth()` + `getBackupStatus()` no service
2. ✅ Backend: 3 novos endpoints no controller
3. ✅ Frontend: tipos + métodos no service
4. ✅ Frontend: aba "Saúde" + aba "Ações" no modal
5. ✅ Frontend: card backup + filtros no dashboard
6. ✅ Documentação
7. ✅ Build + testes
