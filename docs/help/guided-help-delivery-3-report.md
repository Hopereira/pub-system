# Ajuda Teleguiada — Entrega 3 — Relatório

**Data:** 2026-05-10
**Status:** ✅ Build passando

---

## Objetivo

Adicionar ajuda contextual para ações operacionais do administrador: botões de editar, excluir, toggle e badges informativos nas tabelas de gestão.

---

## Regras seguidas

- ✅ Sem alteração de backend
- ✅ Sem migration
- ✅ Sem alteração de endpoints ou regras de negócio
- ✅ Nenhum dropdown/menu existente foi quebrado
- ✅ Comportamento dos botões preservado
- ✅ `data-help-id` somente na primeira linha do map (`index === 0`) — evita duplicatas no DOM
- ✅ IDs únicos em toda a base

---

## Steps adicionados (P2)

### Funcionários — `/dashboard/admin/funcionarios`

| ID | Selector | Título |
|---|---|---|
| `funcionarios-cargo-badge` | `admin-funcionarios-cargo` | Cargos e permissões |
| `funcionarios-edit-btn` | `admin-funcionarios-edit` | Editar funcionário |
| `funcionarios-delete-btn` | `admin-funcionarios-delete` | Excluir funcionário |

### Cardápio — `/dashboard/admin/cardapio`

| ID | Selector | Título |
|---|---|---|
| `cardapio-edit-btn` | `admin-cardapio-edit` | Editar produto |
| `cardapio-delete-btn` | `admin-cardapio-delete` | Remover produto |

### Mesas — `/dashboard/admin/mesas`

| ID | Selector | Título |
|---|---|---|
| `mesas-status-badge` | `admin-mesas-status` | Status da mesa |
| `mesas-edit-btn` | `admin-mesas-edit` | Editar mesa |
| `mesas-delete-btn` | `admin-mesas-delete` | Excluir mesa |

### Ambientes — `/dashboard/admin/ambientes`

| ID | Selector | Título |
|---|---|---|
| `ambientes-edit-btn` | `admin-ambientes-edit` | Editar ambiente |
| `ambientes-delete-btn` | `admin-ambientes-delete` | Excluir ambiente |

### Pontos de Entrega — `/dashboard/admin/pontos-entrega`

| ID | Selector | Título |
|---|---|---|
| `pontos-edit-btn` | `admin-pontos-edit` | Editar ponto |
| `pontos-delete-btn` | `admin-pontos-delete` | Excluir ponto |

---

## `data-help-id` adicionados nas páginas

| Arquivo | Selector | Técnica |
|---|---|---|
| `FuncionariosTable.tsx` | `admin-funcionarios-cargo`, `admin-funcionarios-edit`, `admin-funcionarios-delete` | `index === 0` no map |
| `ProdutosTable.tsx` | `admin-cardapio-edit`, `admin-cardapio-delete` | `index === 0` no map |
| `mesas/page.tsx` | `admin-mesas-status`, `admin-mesas-edit`, `admin-mesas-delete` | `index === 0` no map |
| `ambientes/page.tsx` | `admin-ambientes-edit`, `admin-ambientes-delete` | `index === 0` no map |
| `pontos-entrega/page.tsx` | `admin-pontos-toggle`, `admin-pontos-edit`, `admin-pontos-delete` | `index === 0` no map (+ corrige duplicata original do toggle) |

### Correção de bug identificada durante Entrega 3

> **BUG-E (extra):** `admin-pontos-toggle` estava com `data-help-id` fixo em **todas** as linhas do map (sem `index === 0`), gerando N atributos duplicados no DOM. Corrigido para `index === 0`.

---

## Contagem total de steps

| Prioridade | Rotas | Steps |
|---|---|---|
| P0 | dashboard, empresa, funcionários, cardápio, mesas | 11 |
| P1 | ambientes, pontos-entrega, slug, backup, mídias | 16 |
| P2 | funcionários, cardápio, mesas, ambientes, pontos-entrega | 12 |
| **Total** | **10 rotas** | **39 steps** |

---

## Arquitetura mantida

- `p0TourSteps` — inalterado (11 steps, tour global do Header)
- `allSteps` — expandido automaticamente (os arrays P2 são parte dos arrays existentes)
- `getStepsForRoute` — inalterado, filtra por rota + role
- IDs únicos — confirmado (39 IDs distintos)

---

## Build

- `tsc --noEmit` ✅
- `npm run build` ✅ (69/69 páginas)

---

## Checklist de testes manuais

- [ ] Login ADMIN → Funcionários → "Como usar esta tela?" → percorrer 5 steps incluindo cargo, editar, excluir
- [ ] Login ADMIN → Cardápio → percorrer steps incluindo editar e remover produto
- [ ] Login ADMIN → Mesas → percorrer steps incluindo status, editar e excluir mesa
- [ ] Login ADMIN → Ambientes → percorrer steps incluindo editar e apagar
- [ ] Login ADMIN → Pontos de Entrega → percorrer steps incluindo toggle, editar e excluir
- [ ] Login GERENTE → verificar que steps com roles=['ADMIN'] não aparecem
- [ ] Login GARÇOM/CAIXA/COZINHEIRO → botão "Como usar esta tela?" não deve aparecer
- [ ] Mobile (< 640px) → overlay não quebra, tooltip posiciona corretamente
- [ ] Botões de editar/excluir continuam funcionando normalmente
- [ ] Menus e dropdowns existentes não foram afetados

---

## Resultado esperado

✅ APROVADO PARA ENTREGA 4 (se testes manuais passarem)
