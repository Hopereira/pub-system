# Relatório de Auditoria — Ajuda Teleguiada Entrega 1

**Data:** 2026-05-10  
**Auditor:** Cascade (revisão pós-implementação)  
**Status final:** ✅ Aprovado com correções aplicadas

---

## 1. Bugs encontrados e corrigidos

| # | Severidade | Arquivo | Descrição | Status |
|---|---|---|---|---|
| BUG-1 | 🔴 Alto | `GuidedHelpInvite.tsx` | Botão "Depois" gravava `dismissed=true` no localStorage, impedindo reabertura do convite em sessões futuras. Deveria apenas fechar temporariamente. | ✅ Corrigido |
| BUG-2 | 🔴 Alto | `GuidedHelpButton.tsx` | Com tour ativo (`isOpen=true`), clicar no botão Ajuda chamava `toggleHelp()`, desligando a feature em vez de fechar o tour. | ✅ Corrigido |
| BUG-3 | 🔴 Alto | `GuidedHelpOverlay.tsx` | Overlay usando `position: absolute` sem `createPortal`, ficando preso dentro do `DashboardLayout` com `overflow: hidden`. Highlight não cobria o viewport corretamente. | ✅ Corrigido |
| BUG-4 | 🟡 Médio | `GuidedHelpOverlay.tsx` | `TOOLTIP_W` fixo em 320px estourava a tela em dispositivos < 360px de largura. | ✅ Corrigido |
| BUG-5 | 🟢 Baixo | `GuidedHelpContext.tsx` | `resizeObserverRef` declarado com `useRef<ResizeObserver>` mas nunca inicializado ou usado, causando import desnecessário de `useRef`. | ✅ Corrigido |
| BUG-6 | 🔴 Alto | `GuidedHelpInvite.tsx` + `GuidedHelpButton.tsx` | `SUPER_ADMIN` não estava na lista de exclusão — recebia convite e botão de ajuda do tenant admin. | ✅ Corrigido |

---

## 2. Resumo das correções aplicadas

### GuidedHelpContext.tsx
- Assinatura de `dismissInvite` alterada para `dismissInvite(permanent?: boolean)`.
- `permanent=true` → grava `LS_DISMISSED` no localStorage e seta `hasDismissed=true`.
- `permanent=false` (padrão) → apenas fecha o card na sessão atual.
- Removido `useRef` do import (não mais utilizado).
- Removida declaração de `resizeObserverRef` que não era usada.

### GuidedHelpInvite.tsx
- Botão **X** (canto): `dismissInvite(false)` — fecha temporariamente.
- Botão **"Depois"**: `dismissInvite(false)` — fecha temporariamente.
- Botão **"Não mostrar novamente"**: `dismissInvite(true)` — persiste no localStorage.
- Constante `ALLOWED_ROLES = ['ADMIN', 'GERENTE']` — exclui SUPER_ADMIN e cargos operacionais.

### GuidedHelpButton.tsx
- Constante `ALLOWED_ROLES` adicionada (excluindo SUPER_ADMIN).
- Lógica de clique corrigida: `isOpen=true` → `skipTour()`, nunca `toggleHelp()`.
- `skipTour` adicionado à desestruturação do hook.
- Ordem de imports corrigida (`import type` antes de `const`).

### GuidedHelpOverlay.tsx
- Envolvido em `createPortal(…, document.body)` — resolve posicionamento correto no viewport.
- Flag `mounted` (useState) garante que `document.body` só é acessado no cliente — sem hydration mismatch.
- `TOOLTIP_W` substituído por `Math.min(320, vw - 16)` — responsivo para telas pequenas.

---

## 3. Checklist de permissões

| Cargo | Vê botão Ajuda | Recebe convite | Tour P0 disponível |
|---|---|---|---|
| ADMIN | ✅ Sim | ✅ Sim (1x por sessão até dispensar) | ✅ 9 steps |
| GERENTE | ✅ Sim | ✅ Sim | ✅ 2 steps (sidebar + dashboard) |
| GARÇOM | ❌ Não | ❌ Não | ❌ Não |
| COZINHEIRO | ❌ Não | ❌ Não | ❌ Não |
| CAIXA | ❌ Não | ❌ Não | ❌ Não |
| SUPER_ADMIN | ❌ Não | ❌ Não | ❌ Não |

---

## 4. Checklist localStorage

| Chave | Tipo | Padrão | Comportamento |
|---|---|---|---|
| `pubsystem.guidedHelp.enabled` | `'true' \| 'false'` | não definido (=false) | Persiste estado ligado/desligado |
| `pubsystem.guidedHelp.completedInitialTour` | `'true'` | não definido | Gravado ao clicar "Concluir" ou avançar pelo último step |
| `pubsystem.guidedHelp.dismissed` | `'true'` | não definido | Gravado **apenas** em "Não mostrar novamente" |
| `pubsystem.guidedHelp.version` | `'1'` | não definido | Migração futura de steps |

**SSR Safety:**
- `safeGetLS` / `safeSetLS` verificam `typeof window === 'undefined'` antes de acessar localStorage.
- `GuidedHelpOverlay` usa flag `mounted` via `useState(false)` + `useEffect(() => setMounted(true))` antes de chamar `createPortal(document.body)`.
- `GuidedHelpProvider` lê localStorage apenas em `useEffect` (client-only).
- **Sem risco de hydration mismatch.**

---

## 5. Checklist overlay

| Item | Resultado |
|---|---|
| Elemento com `data-help-id` encontrado | ✅ highlight + tooltip |
| Elemento ausente (rota diferente) | ✅ tooltip centralizado, sem crash |
| Tooltip fora da tela (horizontal) | ✅ clampado com `Math.max(8, Math.min(...))` |
| Tooltip fora da tela (vertical) | ✅ inverte direção automaticamente |
| Telas pequenas (< 360px) | ✅ `tooltipW = Math.min(320, vw - 16)` |
| Teclado `Esc` | ✅ `skipTour()` |
| Teclado `→` | ✅ `nextStep()` |
| Teclado `←` | ✅ `prevStep()` |
| Botão Próximo | ✅ `nextStep()` |
| Botão Anterior | ✅ `prevStep()` |
| Botão Pular | ✅ `skipTour()` |
| Botão Concluir (último step) | ✅ `closeTour()` + grava completed |
| Scroll automático até elemento | ✅ `scrollIntoView({ behavior: 'smooth', block: 'center' })` |
| Redimensionamento da janela | ✅ `window.addEventListener('resize', ...)` remede posição |
| Portal montado no client | ✅ flag `mounted` + `createPortal(document.body)` |
| Tema escuro | ✅ classes `dark:` aplicadas no tooltip |

---

## 6. Rotas P0 — cobertura de data-help-id

| Rota | Seletores presentes |
|---|---|
| `/dashboard` | `admin-sidebar`, `admin-dashboard-overview` |
| `/dashboard/admin/empresa` | `admin-empresa-form`, `admin-empresa-save` |
| `/dashboard/admin/funcionarios` | `admin-funcionarios-table`, `admin-funcionarios-new` |
| `/dashboard/admin/cardapio` | `admin-cardapio-table`, `admin-cardapio-new` |
| `/dashboard/admin/mesas` | `admin-mesas-table`, `admin-mesas-new` |

---

## 7. Checklist de regressão

| Funcionalidade | Status |
|---|---|
| Login | ✅ Inalterado — help não está na rota pública |
| Dashboard carrega | ✅ |
| Empresa — salvar dados | ✅ Inalterado — apenas `data-help-id` + `Card` wrapper |
| Criar funcionário | ✅ Inalterado — apenas botão com `data-help-id` |
| Criar produto | ✅ Inalterado — apenas botão com `data-help-id` |
| Criar mesa | ✅ Inalterado — apenas botão com `data-help-id` |
| Sidebar | ✅ Apenas `data-help-id` na `<aside>`, sem alteração de layout |
| Header | ✅ `GuidedHelpButton` adicionado, sem quebrar demais ícones |
| Tema claro/escuro | ✅ Overlay usa classes `dark:` |
| Super Admin | ✅ Não recebe ajuda admin |
| Garçom / Cozinha / Caixa | ✅ `return null` por role |
| Mobile | ✅ tooltip responsivo + portal no body |

---

## 8. Build

```
tsc --noEmit    → exit 0, sem erros
npm run build   → exit 0, sem erros
```

---

## 9. Conclusão

**Entrega 1 validada.** Todos os 6 bugs encontrados foram corrigidos sem alterações de comportamento nas funcionalidades existentes. O sistema de ajuda teleguiada está estável, seguro para produção e pronto para a Entrega 2 (P1: Ambientes, Agenda de Eventos, Caixa, Gestão de Pedidos, Mapa de Mesas).
