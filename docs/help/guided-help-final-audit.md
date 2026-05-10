# Auditoria Final — Ajuda Teleguiada + Checklist do Tenant

**Data:** 2026-05-10
**Auditor:** Cascade
**Resultado:** ✅ APROVADO PARA PRODUÇÃO

---

## Bugs encontrados e corrigidos

### BUG-F1 (CRÍTICO) — Dupla instância de `useTenantSetupChecklist`
- **Onde:** `dashboard/page.tsx` chamava `useTenantSetupChecklist()` e `TenantSetupChecklist.tsx` também
- **Impacto:** 12 requisições HTTP desnecessárias ao montar o dashboard (6 endpoints × 2 instâncias)
- **Fix:** Removida a instância do `dashboard/page.tsx`. Botão de reabertura movido para dentro do `TenantSetupChecklist`, que retorna um mini-botão quando `isDismissed=true` em vez de `null`
- **Arquivos:** `dashboard/page.tsx`, `TenantSetupChecklist.tsx`

### BUG-F2 — `admin-ambientes-tipo-info` duplicado no DOM
- **Onde:** `ambientes/page.tsx` linha 298 — `data-help-id="admin-ambientes-tipo-info"` fixo em **todas** as linhas do map
- **Impacto:** N atributos duplicados no DOM, `querySelector` correto mas antipadrão
- **Fix:** Convertido para `{...(index === 0 ? { 'data-help-id': 'admin-ambientes-tipo-info' } : {})}` — padrão adotado em toda Entrega 3
- **Arquivo:** `ambientes/page.tsx`

*(BUG-E de `admin-pontos-toggle` já foi corrigido na Entrega 3)*

---

## Auditoria de Permissões

| Cargo | Ajuda (tours) | Checklist | Convite |
|---|---|---|---|
| ADMIN | ✅ | ✅ | ✅ |
| GERENTE | ✅ | ✅ | ✅ |
| CAIXA | ❌ (redirecionado antes do dashboard) | ❌ | ❌ |
| GARCOM | ❌ (redirecionado antes do dashboard) | ❌ | ❌ |
| COZINHEIRO/BARTENDER | ❌ (redirecionado antes do dashboard) | ❌ | ❌ |
| SUPER_ADMIN | ❌ (redirecionado para /super-admin) | ❌ | ❌ |

Verificação: `GuidedHelpButton`, `GuidedHelpInvite`, `HowToUseButton`, `TenantSetupChecklist` — todos checam `['ADMIN', 'GERENTE'].includes(user.cargo)`. ✅

---

## Auditoria de localStorage

| Chave | Escrita por | Comportamento |
|---|---|---|
| `pubsystem.guidedHelp.enabled` | `enableHelp`, `disableHelp`, `toggleHelp` | Liga/desliga ajuda |
| `pubsystem.guidedHelp.dismissed` | `skipTour` (via botão Pular/X do overlay), `dismissInvite(true)` | Permanente |
| `pubsystem.guidedHelp.completedInitialTour` | `closeTour`, `nextStep` ao último | Permanente |
| `pubsystem.guidedHelp.version` | Inicialização do provider | Migração futura |
| `pubsystem.setupChecklist.completed` | `markManualDone` | JSON array de IDs manuais |
| `pubsystem.setupChecklist.dismissed` | `dismiss` (botão X), `reopen` (reset) | Reversível |
| `pubsystem.setupChecklist.expanded` | `expand`, `collapse` | Accordion state |

### Comportamentos verificados

| Ação | Efeito no LS |
|---|---|
| Botão X no overlay do tour | `cancelTour()` → **NÃO** grava dismissed ✅ |
| Botão "Pular" no overlay | `cancelTour()` → **NÃO** grava dismissed ✅ |
| Tecla Esc | `cancelTour()` → **NÃO** grava dismissed ✅ |
| Botão "Concluir" (último step) | `closeTour()` → grava `completedInitialTour=true` ✅ |
| "Não mostrar novamente" no convite | `dismissInvite(true)` → grava `dismissed=true` ✅ |
| "Depois" no convite | `dismissInvite(false)` → **NÃO** grava dismissed ✅ |
| Botão X no checklist | `dismiss()` → grava `setupChecklist.dismissed=true` ✅ |
| Botão "Retomar configuração" | `reopen()` → grava `dismissed=false`, `expanded=true` ✅ |

---

## Auditoria do Checklist

### Itens automáticos (API)

| Item | API | Critério |
|---|---|---|
| empresa | `getEmpresa()` | `nomeFantasia` + (`telefone` OU `endereco` OU `cnpj`) |
| funcionario | `getFuncionarios()` | `length > 0` |
| ambiente | `getAmbientes()` | `length > 0` |
| mesa | `getMesas()` | `length > 0` |
| produto | `getProdutos()` | `length > 0` |
| slug | `getSlug()` | `slug !== null` |

### Itens manuais (localStorage)

| Item | Botão "Feito" | Persiste após reload |
|---|---|---|
| backup | ✅ | ✅ localStorage |
| midias | ✅ | ✅ localStorage |
| caixa | ✅ | ✅ localStorage |
| pedido | ✅ | ✅ localStorage |

### Comportamentos verificados

- `Promise.allSettled`: cada API é independente; se uma falhar, as demais são avaliadas ✅
- Sem try/catch que engula o `cancelled` — flag verificada antes de `setAutoCompleted` ✅
- Dependência `[]` no `useEffect` das APIs → **executado uma única vez** (sem refetch infinito) ✅
- Tenant novo (sem LS_EXPANDED): `isExpanded=true` por padrão ✅
- Tenant antigo (com LS_EXPANDED=false): respeita estado salvo ✅
- `getStepsForRoute` chamado no render por item (10x por render) — aceitável, função pura e O(N) pequeno ✅

---

## Auditoria de IDs dos Steps

**Total de steps:** 41 (documentação anterior dizia 39 — recontagem correta: 41)

| Arquivo | IDs | Únicos |
|---|---|---|
| dashboardSteps | dashboard-sidebar, dashboard-overview | ✅ |
| empresaSteps | empresa-form, empresa-cnpj, empresa-save | ✅ |
| funcionariosSteps | funcionarios-table, funcionarios-new, funcionarios-cargo-badge, funcionarios-edit-btn, funcionarios-delete-btn | ✅ |
| cardapioSteps | cardapio-table, cardapio-new, cardapio-edit-btn, cardapio-delete-btn | ✅ |
| mesasSteps | mesas-table, mesas-new, mesas-status-badge, mesas-edit-btn, mesas-delete-btn | ✅ |
| ambientesSteps | ambientes-table, ambientes-new, ambientes-tipo, ambientes-edit-btn, ambientes-delete-btn | ✅ |
| pontosEntregaSteps | pontos-table, pontos-new, pontos-toggle, pontos-edit-btn, pontos-delete-btn | ✅ |
| slugSteps | slug-warning, slug-input, slug-save, slug-current-url | ✅ |
| backupSteps | backup-header, backup-export-empresa, backup-export-cardapio, backup-export-operacional, backup-export-all | ✅ |
| midiasSteps | midias-header, midias-filters, midias-orphans | ✅ |

**Colisões:** 0 ✅

---

## Auditoria de `data-help-id` por selector

| Selector | Arquivo | Status |
|---|---|---|
| `admin-sidebar` | `Sidebar.tsx` | ✅ |
| `admin-dashboard-overview` | `dashboard/page.tsx` | ✅ |
| `admin-empresa-form` | `empresa/page.tsx` | ✅ |
| `admin-empresa-cnpj` | `empresa/page.tsx` | ✅ |
| `admin-empresa-save` | `empresa/page.tsx` | ✅ |
| `admin-funcionarios-new` | `FuncionarioPageClient.tsx` | ✅ |
| `admin-funcionarios-table` | `FuncionarioPageClient.tsx` | ✅ |
| `admin-funcionarios-cargo` | `FuncionariosTable.tsx` (index=0) | ✅ |
| `admin-funcionarios-edit` | `FuncionariosTable.tsx` (index=0) | ✅ |
| `admin-funcionarios-delete` | `FuncionariosTable.tsx` (index=0) | ✅ |
| `admin-cardapio-new` | `ProdutoPageClient.tsx` | ✅ |
| `admin-cardapio-table` | `ProdutoPageClient.tsx` | ✅ |
| `admin-cardapio-edit` | `ProdutosTable.tsx` (index=0) | ✅ |
| `admin-cardapio-delete` | `ProdutosTable.tsx` (index=0) | ✅ |
| `admin-mesas-new` | `mesas/page.tsx` | ✅ |
| `admin-mesas-table` | `mesas/page.tsx` | ✅ |
| `admin-mesas-status` | `mesas/page.tsx` (index=0) | ✅ |
| `admin-mesas-edit` | `mesas/page.tsx` (index=0) | ✅ |
| `admin-mesas-delete` | `mesas/page.tsx` (index=0) | ✅ |
| `admin-ambientes-new` | `ambientes/page.tsx` | ✅ |
| `admin-ambientes-table` | `ambientes/page.tsx` | ✅ |
| `admin-ambientes-tipo-info` | `ambientes/page.tsx` (index=0) — **corrigido BUG-F2** | ✅ |
| `admin-ambientes-edit` | `ambientes/page.tsx` (index=0) | ✅ |
| `admin-ambientes-delete` | `ambientes/page.tsx` (index=0) | ✅ |
| `admin-pontos-new` | `pontos-entrega/page.tsx` | ✅ |
| `admin-pontos-table` | `pontos-entrega/page.tsx` | ✅ |
| `admin-pontos-toggle` | `pontos-entrega/page.tsx` (index=0) | ✅ |
| `admin-pontos-edit` | `pontos-entrega/page.tsx` (index=0) | ✅ |
| `admin-pontos-delete` | `pontos-entrega/page.tsx` (index=0) | ✅ |
| `admin-slug-warning` | `slug/page.tsx` | ✅ |
| `admin-slug-input` | `slug/page.tsx` | ✅ |
| `admin-slug-save` | `slug/page.tsx` | ✅ |
| `admin-slug-current-url` | `slug/page.tsx` (condicional: só se publicUrl existe) | ⚠️ condicional |
| `admin-backup-header` | `backup/page.tsx` | ✅ |
| `admin-backup-export-empresa` | `backup/page.tsx` (dinâmico: `admin-backup-export-${opt.type}`) | ✅ |
| `admin-backup-export-cardapio` | `backup/page.tsx` | ✅ |
| `admin-backup-export-operacional` | `backup/page.tsx` | ✅ |
| `admin-backup-export-all` | `backup/page.tsx` | ✅ |
| `admin-midias-header` | `midias/page.tsx` | ✅ |
| `admin-midias-filters` | `midias/page.tsx` | ✅ |
| `admin-midias-orphans-alert` | `midias/page.tsx` (condicional: só se orphans > 0) | ⚠️ condicional |

**⚠️ Elementos condicionais (2):** Quando ausentes do DOM, o overlay exibe scrim fullscreen sem destaque — comportamento de fallback esperado e implementado em `GuidedHelpOverlay.tsx`. Não é um bug.

---

## Auditoria do Overlay

| Item | Status |
|---|---|
| Portal para `document.body` via `createPortal` | ✅ |
| Guard `!mounted` para SSR | ✅ |
| Esc → `cancelTour` (não dismissed) | ✅ |
| ArrowRight/Left → navegação | ✅ |
| Tooltip position clamped a `vw - 16` (mobile) | ✅ |
| Fallback fullscreen quando `targetRect=null` | ✅ |
| Botão X → `cancelTour` | ✅ |
| Botão Pular → `cancelTour` | ✅ |
| Botão Concluir (último step) → `closeTour` | ✅ |
| Listener de `resize` relê posição do elemento | ✅ |

---

## Auditoria de Regressão (telas sem alteração)

| Tela | Afetada por Entregas 1-4 | Status |
|---|---|---|
| Login | Não | ✅ sem alteração |
| Dashboard | Sim (checklist adicionado) | ✅ BUG-F1 corrigido |
| Empresa | Sim (data-help-id existentes) | ✅ |
| Funcionários | Sim (data-help-id + steps P2) | ✅ |
| Cardápio | Sim (data-help-id + steps P2) | ✅ |
| Mesas | Sim (data-help-id + steps P2) | ✅ |
| Ambientes | Sim (data-help-id + BUG-F2 corrigido) | ✅ |
| Pontos de Entrega | Sim (BUG-E corrigido na Entrega 3) | ✅ |
| Slug | Sim (data-help-id existentes) | ✅ |
| Backup | Sim (data-help-id existentes) | ✅ |
| Mídias | Sim (data-help-id existentes) | ✅ |
| Cozinha / Painel Preparo | Não | ✅ sem alteração |
| Garçom | Não | ✅ sem alteração |
| Caixa | Não | ✅ sem alteração |
| Pedidos / Comandas | Não | ✅ sem alteração |

---

## Checklist de Testes Manuais

- [ ] Login ADMIN → dashboard com checklist aberto (tenant novo)
- [ ] Preencher empresa → reload → item "empresa" concluído automaticamente
- [ ] Criar produto → item "produto" concluído automaticamente
- [ ] Clicar "Feito" em Backup → persiste após reload
- [ ] Clicar "Como fazer?" → tour correto abre para a rota
- [ ] Clicar X no checklist → mini-botão "Retomar configuração" aparece
- [ ] Clicar "Retomar configuração" → checklist reabre expandido
- [ ] Clicar X no overlay do tour → **não** marca dismissed; invite pode reaparecer
- [ ] Clicar "Não mostrar novamente" no convite → dismissed permanente
- [ ] Clicar "Concluir" no último step → `completedInitialTour` gravado
- [ ] Pressionar Esc durante tour → fecha sem dismissed
- [ ] Login GERENTE → checklist e tour visíveis
- [ ] Login GARÇOM → redirecionado para /garcom, sem checklist
- [ ] Login CAIXA → redirecionado para /caixa, sem checklist
- [ ] Mobile (< 640px) → tooltip clamped, progresso no body do accordion
- [ ] Dashboard KPIs funcionando normalmente com checklist presente

---

## Build Final

- `tsc --noEmit` ✅ — 0 erros
- `npm run build` ✅ — 69/69 páginas

---

## Resumo de todos os bugs encontrados e corrigidos (Entregas 1–4 + Auditoria)

| ID | Entrega | Descrição | Arquivo |
|---|---|---|---|
| BUG-1 | 2 | `skipTour` chamado pelo X/Pular do overlay gravava dismissed | `GuidedHelpOverlay.tsx` → `cancelTour` |
| BUG-2 | 2 | `HowToUseButton` sem fallback quando sem steps | `HowToUseButton.tsx` |
| BUG-3 | 2 | Portal do overlay dependia de SSR (sem guard mounted) | `GuidedHelpOverlay.tsx` |
| BUG-4 | 2 | Tooltip transbordava a tela em mobile | `GuidedHelpOverlay.tsx` |
| BUG-E | 3 | `admin-pontos-toggle` sem `index===0` → N duplicatas no DOM | `pontos-entrega/page.tsx` |
| BUG-F1 | Auditoria | Dupla instância de `useTenantSetupChecklist` no dashboard → 12 req extras | `dashboard/page.tsx`, `TenantSetupChecklist.tsx` |
| BUG-F2 | Auditoria | `admin-ambientes-tipo-info` sem `index===0` → N duplicatas no DOM | `ambientes/page.tsx` |

---

## Resultado

✅ **APROVADO PARA PRODUÇÃO**

Nenhum backend foi alterado. Nenhuma migration foi criada. Nenhum endpoint novo foi criado. Todos os bugs encontrados foram corrigidos. Build passa com 0 erros.
