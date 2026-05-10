# Auditoria — Tour Geral dos Módulos

**Data:** 2026-05-10
**Auditor:** Cascade
**Resultado:** ✅ APROVADO PARA PRODUÇÃO

---

## Bug encontrado e corrigido

### BUG-MT1 (CRÍTICO) — MODULE_TOUR contaminava `completedInitialTour`

**Onde:** `GuidedHelpContext.tsx` — funções `closeTour()` e `nextStep()`

**Problema:** Ambas as funções gravavam `LS_COMPLETED = 'true'` e setavam `hasCompletedInitialTour = true` **independentemente** do tipo de tour em execução. Concluir o MODULE_TOUR marcava o tour inicial como completo, suprimindo o convite (`GuidedHelpInvite`) de forma permanente e errônea.

**Fix cirúrgico aplicado:**
```ts
// closeTour() e nextStep() — antes de gravar LS_COMPLETED:
if (activeSteps[0]?.priority !== 'MODULE_TOUR') {
  safeSetLS(LS_COMPLETED, 'true');
  setHasCompletedInitialTour(true);
}
```

**Impacto do fix:** tours `P0`, `P1`, `P2` continuam gravando `completedInitialTour` normalmente. Apenas `MODULE_TOUR` é excluído. Nenhuma outra lógica foi tocada.

---

## Checklist de auditoria

### 1. Permissões

| Item | Verificação | Status |
|---|---|---|
| ADMIN vê 12 módulos | `getModuleTourSteps('ADMIN')` → filtra `roles.includes('ADMIN')` → 12 steps | ✅ |
| GERENTE vê 4 módulos | `getModuleTourSteps('GERENTE')` → filtra `roles.includes('GERENTE')` → dashboard, pedidos, mesas-mapa, caixa | ✅ |
| GARÇOM não vê ajuda | `GuidedHelpButton` → `!ALLOWED_ROLES.includes(user.cargo)` → `return null` | ✅ |
| CAIXA não vê ajuda | Idem | ✅ |
| COZINHEIRO não vê ajuda | Idem | ✅ |
| SUPER_ADMIN não vê ajuda tenant | Idem (SUPER_ADMIN não está em ALLOWED_ROLES) | ✅ |

### 2. Comportamento do dropdown

| Item | Verificação | Status |
|---|---|---|
| "Conhecer módulos do sistema" inicia MODULE_TOUR | `handleModuleTour()` → `getModuleTourSteps(role)` → `startTour(steps)` | ✅ |
| "Como usar esta tela?" inicia steps da rota atual | `handleHowToUse()` → `getStepsForRoute(pathname, role)` → `startTour(steps)` | ✅ |
| "Como usar esta tela?" desabilitado sem steps | `disabled={!hasRouteSteps}` → UI feedback correto | ✅ |
| "Checklist de configuração" dispara uma única vez | `window.dispatchEvent(new CustomEvent('checklist:reopen'))` — evento síncrono, sem duplicatas | ✅ |
| "Reiniciar tour inicial" inicia P0 | `handleInitialTour()` → `p0TourSteps.filter(role)` → `startTour(steps)` | ✅ |
| Fechar dropdown ao clicar fora | `useEffect` com `mousedown` → `setOpen(false)` | ✅ |

### 3. localStorage — isolamento do MODULE_TOUR

| Ação | `completedInitialTour` | `dismissed` | Status |
|---|---|---|---|
| Concluir MODULE_TOUR (botão "Concluir") | **NÃO altera** — `priority === 'MODULE_TOUR'` verificado | Não altera | ✅ **BUG-MT1 corrigido** |
| Concluir P0 (tour inicial) | Grava `true` | Não altera | ✅ |
| ESC durante MODULE_TOUR | Não altera (usa `cancelTour`) | Não altera | ✅ |
| Botão "Pular" durante MODULE_TOUR | Não altera (usa `cancelTour`) | Não altera | ✅ |
| Botão X durante MODULE_TOUR | Não altera (usa `cancelTour`) | Não altera | ✅ |

### 4. Isolamento do checklist

| Item | Verificação | Status |
|---|---|---|
| MODULE_TOUR não altera checklist | Não toca em `pubsystem.setupChecklist.*` | ✅ |
| "Checklist de configuração" no dropdown → `CustomEvent('checklist:reopen')` | `TenantSetupChecklist` escuta e chama `reopen()` — zero instâncias extras do hook | ✅ |
| Checklist continua independente do tour | Estado do checklist é gerenciado por `useTenantSetupChecklist` — desacoplado | ✅ |

### 5. Sidebar

| Item | Verificação | Status |
|---|---|---|
| Links continuam navegando normalmente | `moduleHelpId` adicionado como spread condicional — não altera comportamento do `<Link>` | ✅ |
| `data-help-id` aplicado apenas quando definido | `{...(link.moduleHelpId ? { 'data-help-id': link.moduleHelpId } : {})}` | ✅ |
| Links bloqueados por plano (`LockedNavLink`) | Não recebem `data-help-id` — step cai no fallback do overlay (scrim fullscreen) | ✅ |

### 6. Mobile

| Item | Verificação | Status |
|---|---|---|
| Sidebar `hidden md:block` — não aparece em mobile | Step sem elemento no DOM → `targetRect = null` → overlay exibe scrim fullscreen sem crash | ✅ |
| Dropdown de ajuda não ultrapassa tela | `right-0` fixo no container relativo do Header | ✅ |
| Overlay tooltip clamped em mobile | Lógica existente no `GuidedHelpOverlay` — não alterada | ✅ |

### 7. Módulo ausente no DOM

| Cenário | Comportamento | Status |
|---|---|---|
| Módulo bloqueado por plano (Pontos de Entrega locked) | `querySelector` retorna null → `targetRect = null` → scrim fullscreen | ✅ |
| Módulo de mobile (sidebar oculto) | Idem | ✅ |
| Tour avança normalmente para próximo step | `nextStep()` não verifica `targetRect` — overlay avança mesmo sem destaque | ✅ |

### 8. Integridade com tours existentes

| Item | Verificação | Status |
|---|---|---|
| `p0TourSteps` inalterado | `tenantAdminHelpSteps.ts` — `p0TourSteps` não inclui `adminModulesTourSteps` | ✅ |
| `allSteps` inalterado | `adminModulesTourSteps` não adicionado a `allSteps` | ✅ |
| `getStepsForRoute` inalterado | Filtra `allSteps` por rota — MODULE_TOUR não está em `allSteps` | ✅ |
| `GuidedHelpInvite` inalterado | Usa `hasCompletedInitialTour` e `hasDismissed` — não tocados pelo MODULE_TOUR após fix | ✅ |
| `HowToUseButton` existente inalterado | Continua usando `getStepsForRoute` — sem alteração | ✅ |

### 9. Build

| Check | Resultado |
|---|---|
| `tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ 69/69 páginas |

---

## Resumo dos bugs — Tour dos Módulos

| ID | Severidade | Descrição | Arquivo | Status |
|---|---|---|---|---|
| BUG-MT1 | CRÍTICO | `closeTour` e `nextStep` gravavam `completedInitialTour` ao concluir MODULE_TOUR | `GuidedHelpContext.tsx` | ✅ Corrigido |

---

## Checklist de testes manuais recomendados

- [ ] Login ADMIN → Ajuda → "Conhecer módulos do sistema" → 12 módulos aparecem no tour
- [ ] Concluir o tour de módulos → tour inicial NÃO é marcado como completo (convite ainda aparece para usuário novo)
- [ ] Login GERENTE → Ajuda → "Conhecer módulos do sistema" → apenas 4 módulos (Dashboard, Pedidos, Mesas, Caixa)
- [ ] ESC durante tour de módulos → fecha sem gravar dismissed
- [ ] Login GARÇOM → botão Ajuda não aparece no header
- [ ] Dashboard → Ajuda → "Como usar esta tela?" ativo (steps P0 do dashboard existem)
- [ ] /dashboard/perfil → Ajuda → "Como usar esta tela?" desabilitado (sem steps para essa rota)
- [ ] Ajuda → "Checklist de configuração" → checklist reabre no dashboard
- [ ] Módulo Pontos de Entrega bloqueado por plano → tour avança com scrim fullscreen
- [ ] Mobile (< 768px) → sidebar não visível → tour de módulos funciona com fallback scrim
- [ ] Sidebar continua navegando normalmente com `data-help-id` adicionados
- [ ] Tour P0 original → "Concluir" → `completedInitialTour` gravado corretamente

---

## Resultado

✅ **APROVADO PARA PRODUÇÃO**

1 bug crítico encontrado e corrigido (BUG-MT1). Nenhum backend alterado. Nenhuma migration criada. Build passa com 0 erros.
