# Relatório de Sessão — Unificação de Status/Lifecycle no Super Admin

**Data:** 2026-05-21  
**Área:** Super Admin / Gestão de Tenants  
**Status:** ✅ CONCLUÍDO

---

## Objetivo

Corrigir inconsistências visuais onde tenants `DEMO_INTERNAL` apareciam também como `TRIAL` ou com dias negativos de trial em `/super-admin` e `/super-admin/tenants`.

---

## Problema

- Pub Demo aparecia como `DEMO` **e** `TRIAL` na mesma tela.
- Pub Demo aparecia como `TRIAL -36d` (dias negativos) em `/super-admin`.
- Varanda Imperial Pub (se `DEMO_INTERNAL`) aparecia como `PRO + DEMO + TRIAL`.
- Filtros de lifecycle misturavam `status` e `lifecycleType` sem regra clara.
- `/super-admin` e `/super-admin/tenants` exibiam regras diferentes para o mesmo tenant.
- `TenantDetailsModal` mostrava status bruto sem respeitar `DEMO_INTERNAL`.

---

## Causa Raiz

Cada tela calculava status/trial/lifecycle de forma própria, sem helper único de apresentação. A regra `DEMO_INTERNAL sobrepõe TRIAL` existia no backend mas não era aplicada consistentemente no frontend.

---

## Arquivos Alterados

| Arquivo | Alteração |
|---|---|
| `frontend/src/lib/tenantLifecycle.ts` | **Criado** — helper unificado com 6 funções exportadas |
| `frontend/src/lib/tenantLifecycle.spec.ts` | **Criado** — 29 testes unitários |
| `frontend/src/app/(protected)/super-admin/tenants/page.tsx` | Removidas funções locais; usa helper; filtros expandidos (8 opções) |
| `frontend/src/app/(protected)/super-admin/page.tsx` | Idem + filtro lifecycle adicionado; removido `getStatusBadge` e `Clock` import |
| `frontend/src/services/superAdminService.ts` | `TenantDetails` recebe `lifecycleType`, `trialEndsAt`, `scheduledDeletionAt` |
| `frontend/src/components/super-admin/TenantDetailsModal.tsx` | Usa helper; exibe `Trial: Não aplicável (Demo)`; botão Suspender desabilitado para DEMO |

---

## Regras Implementadas

- **DEMO_INTERNAL sobrepõe TRIAL** — label sempre `DEMO`, sem dias de trial.
- **Trial não aplicável para DEMO** — coluna Trial e modal exibem `—` / `Não aplicável (Demo)`.
- **Filtros excluem DEMO de Trial ativo/vencido/suspenso/inativo/ativo.**
- **8 opções de filtro unificado:** Todos / Demo Interno / Ativo / Trial Ativo / Trial Vencido / Suspenso / Inativo / Pendente Exclusão.
- **Prioridade de display:** DEMO > PENDENTE_EXCLUSÃO > SUSPENSO > TRIAL_VENCIDO > TRIAL > ATIVO > INATIVO.
- **Botões perigosos** (Suspender, hard delete) continuam bloqueados para DEMO via `isTenantDemo()`.

---

## Helper `tenantLifecycle.ts` — API pública

```typescript
getTenantDisplayStatus(t)   // objeto completo: label, variant, badgeClass, canSuspend, ...
getTenantTrialDisplay(t)    // string: '—' | 'Expirado' | 'Expira hoje' | '5d'
getTrialLabelClass(t)       // classe CSS para o label de trial
isTenantDemo(t)             // boolean
isTrialExpired(t)           // boolean (false para DEMO_INTERNAL sempre)
applyLifecycleFilter(arr, filter) // filtra array de tenants
getTenantRowClassName(t)    // classe CSS para a linha da tabela
```

---

## Validações

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` (frontend) | ✅ 0 erros |
| `npm run build` (frontend) | ✅ Compiled successfully |
| `npx jest tenantLifecycle` | ✅ 29/29 testes |

---

## Estado Final

- Informação única em todas as telas.
- Pub Demo não aparece mais como trial vencido.
- Demos não aparecem em filtros de trial.
- Filtros funcionam de forma previsível e consistente.
- Modal de detalhes exibe `Trial: Não aplicável (Demo)` para `DEMO_INTERNAL`.
- Ações perigosas continuam bloqueadas para Demo.

---

## Critérios de Aceitação — Verificação

| Critério | Status |
|---|---|
| DEMO_INTERNAL nunca aparece como TRIAL na UI | ✅ |
| DEMO_INTERNAL nunca mostra dias negativos de trial | ✅ |
| `/super-admin` e `/super-admin/tenants` exibem o mesmo status | ✅ |
| Filtro Demo funciona | ✅ |
| Filtro Trial ativo exclui Demo | ✅ |
| Filtro Trial vencido exclui Demo | ✅ |
| Modal exibe Trial como "Não aplicável" para Demo | ✅ |
| Ações perigosas continuam bloqueadas para Demo | ✅ |
| Frontend tsc passa | ✅ |
| Frontend build passa | ✅ |
| Nenhuma auth alterada | ✅ |
| Nenhuma migration desnecessária | ✅ |
