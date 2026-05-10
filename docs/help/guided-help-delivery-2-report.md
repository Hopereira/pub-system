# Guided Help — Entrega 2 Report

**Data:** 2026-05-10  
**Build:** `tsc --noEmit` ✅ | `npm run build` ✅  

---

## Escopo

Implementação dos guias "Como usar esta tela?" para as rotas admin/gerente P0 e P1 ainda não cobertas pela Entrega 1.

---

## Arquivos criados

| Arquivo | Conteúdo |
|---|---|
| `src/help/steps/dashboardSteps.ts` | 2 steps (sidebar, overview) |
| `src/help/steps/empresaSteps.ts` | 3 steps (form, cnpj, save) |
| `src/help/steps/funcionariosSteps.ts` | 2 steps (table, new) |
| `src/help/steps/cardapioSteps.ts` | 2 steps (table, new) |
| `src/help/steps/mesasSteps.ts` | 2 steps (table, new) |
| `src/help/steps/ambientesSteps.ts` | 3 steps (table, new, tipo) |
| `src/help/steps/pontosEntregaSteps.ts` | 3 steps (table, new, toggle) |
| `src/help/steps/configuracoesSteps.ts` | slugSteps(4) + backupSteps(4) + midiasSteps(3) |

**Total: 28 steps em 8 arquivos.**

---

## Arquivos modificados

### `src/help/tenantAdminHelpSteps.ts`
- Convertido em barrel: re-exporta todos os steps por tela.
- `p0TourSteps` agora composto por spread dos arrays P0.
- `allSteps` agrega P0 + P1 para lookup por rota.
- `getStepsForRoute` usa `allSteps` (cobre todas as rotas).

### `src/components/help/HowToUseButton.tsx`
- Quando `stepsForRoute.length === 0`: exibe `<span>` discreta com ícone e tooltip, em vez de retornar `null`.
- Texto "Como usar esta tela?" oculto em mobile (`hidden sm:inline`) — ícone sempre visível.

### Páginas com `HowToUseButton` adicionado

| Página | Componente/Arquivo |
|---|---|
| `/dashboard` | `dashboard/page.tsx` |
| `/dashboard/admin/empresa` | `empresa/page.tsx` |
| `/dashboard/admin/funcionarios` | `FuncionarioPageClient.tsx` |
| `/dashboard/admin/cardapio` | `ProdutoPageClient.tsx` |
| `/dashboard/admin/mesas` | `mesas/page.tsx` |
| `/dashboard/admin/ambientes` | `ambientes/page.tsx` |
| `/dashboard/admin/pontos-entrega` | `pontos-entrega/page.tsx` |
| `/dashboard/admin/configuracoes/slug` | `slug/page.tsx` |
| `/dashboard/admin/configuracoes/backup` | `backup/page.tsx` |
| `/dashboard/admin/configuracoes/midias` | `midias/page.tsx` |

### `data-help-id` adicionados por página

**ambientes/page.tsx**
- `admin-ambientes-new` — botão "Adicionar Novo Ambiente"
- `admin-ambientes-table` — wrapper da tabela
- `admin-ambientes-tipo-info` — célula de badge de tipo

**pontos-entrega/page.tsx**
- `admin-pontos-new` — botão "Novo Ponto"
- `admin-pontos-table` — wrapper da tabela
- `admin-pontos-toggle` — botão ativar/desativar

**slug/page.tsx**
- `admin-slug-current-url` — div da URL pública atual
- `admin-slug-warning` — Alert de atenção
- `admin-slug-input` — campo Input do novo slug
- `admin-slug-save` — botão confirmar alteração

**backup/page.tsx**
- `admin-backup-header` — CardHeader
- `admin-backup-export-${type}` — card de cada opção (empresa, cardapio, operacional, all)

**midias/page.tsx**
- `admin-midias-header` — CardHeader
- `admin-midias-filters` — grupo de botões de filtro
- `admin-midias-orphans-alert` — alerta de arquivos órfãos

---

## Permissões

| Role | Vê botão | Recebe steps |
|---|---|---|
| ADMIN | ✅ | Todos os steps |
| GERENTE | ✅ | Apenas steps com `roles: ['ADMIN', 'GERENTE']` (dashboard) |
| CAIXA / GARÇOM / COZINHEIRO | ❌ | — |
| SUPER_ADMIN | ❌ | — |

Quando o role tem acesso à tela mas não há steps definidos (ex: GERENTE em `/empresa`), o botão aparece no estado desabilitado/discreta com tooltip "Guia desta tela ainda não disponível".

---

## Checklist manual recomendado

- [ ] Login como ADMIN → visitar cada rota → botão "Como usar esta tela?" aparece e abre guia correto
- [ ] Login como GERENTE → `/dashboard` → guia abre (steps com role GERENTE)
- [ ] Login como GERENTE → `/empresa` → botão aparece em estado discreta (sem steps para GERENTE)
- [ ] Login como GARÇOM → nenhum botão visível
- [ ] Mobile (< 640px) → apenas ícone, sem texto
- [ ] Overlay posiciona corretamente em cada elemento anchorado
- [ ] Se elemento não existe na tela, overlay não quebra (sem highlight, tooltip centralizado)
- [ ] Navegação entre steps (anterior/próximo/fechar) funciona
- [ ] `localStorage` não é alterado pelo botão "Como usar esta tela?" (apenas pelo tour global)

---

## Auditoria pós-entrega — 2026-05-10

### Bugs encontrados e corrigidos

| ID | Severidade | Descrição | Correção |
|---|---|---|---|
| BUG-A | 🔴 Alta | Step `backup-export-operacional` faltante — o `data-help-id` `admin-backup-export-operacional` existia na página mas não havia step correspondente | Adicionado step em `configuracoesSteps.ts` (backupSteps agora tem 5 steps) |
| BUG-B | 🔴 Alta | `skipTour` no overlay gravava `LS_DISMISSED = 'true'`, impedindo que o `GuidedHelpInvite` reaparecesse para o mesmo usuário após pular qualquer tour de rota | Adicionado `cancelTour` no `GuidedHelpContext` (fecha sem persistir). Overlay usa `cancelTour` nos botões X, Pular e Escape. `skipTour` reservado ao dismiss global (GuidedHelpButton) |
| BUG-C | 🟡 Média | `slugSteps` começava com `slug-current-url`, elemento condicional (só existe quando há `publicUrl`). Em tenant novo, primeiro step ficava sem highlight | Reordenado: `slug-warning` → `slug-input` → `slug-save` → `slug-current-url` (condicional ao final) |
| BUG-D | 🟢 Baixa | Texto "Como usar esta tela?" era sempre visível em mobile no estado ativo, mas oculto (`hidden sm:inline`) no estado inativo — comportamento inconsistente | Adicionado `hidden sm:inline` no texto do botão ativo |

### Verificações de arquitetura ✅

| Item | Resultado |
|---|---|
| `p0TourSteps` não duplica steps | ✅ Cada array spread uma única vez |
| `allSteps` contém P0 + P1 | ✅ 10 arrays totais (29 steps) |
| `getStepsForRoute` filtra por rota E role | ✅ Duplo filtro: `s.route === normalized && s.roles.includes(userRole)` |
| IDs duplicados | ✅ Nenhum — 29 IDs únicos verificados |
| `data-help-id` existem nas páginas | ✅ Todos confirmados por grep |
| `admin-sidebar` presente | ✅ `Sidebar.tsx` linha 214 |
| `admin-dashboard-overview` presente | ✅ `dashboard/page.tsx` linha 235 |
| `admin-empresa-form/cnpj/save` presentes | ✅ `empresa/page.tsx` |
| `admin-funcionarios-table/new` presentes | ✅ `FuncionarioPageClient.tsx` |
| `admin-cardapio-table/new` presentes | ✅ `ProdutoPageClient.tsx` |
| `admin-mesas-table/new` presentes | ✅ `mesas/page.tsx` |
| `admin-ambientes-table/new/tipo-info` presentes | ✅ `ambientes/page.tsx` |
| `admin-pontos-table/new/toggle` presentes | ✅ `pontos-entrega/page.tsx` |
| `admin-slug-warning/input/save/current-url` presentes | ✅ `slug/page.tsx` |
| `admin-backup-header/export-{empresa,cardapio,operacional,all}` presentes | ✅ `backup/page.tsx` (dinâmico) |
| `admin-midias-header/filters/orphans-alert` presentes | ✅ `midias/page.tsx` |

### Build pós-correções

- `tsc --noEmit` ✅
- `npm run build` ✅ (69/69 páginas)

---

## Sem breaking changes

- Sidebar, Header e layout protegido: sem alterações.
- Nenhuma migração de banco ou mudança de API.
- Nenhum step novo altera o `p0TourSteps` original (tour do Header).
- `getStepsForRoute` é additive — só adiciona rotas ao lookup.
