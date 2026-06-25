# Relatório Sprint 1.4 — Correção do TabBar Mobile do GERENTE

**Data:** 2026-06-19  
**Arquivo alterado:** `frontend/src/components/mobile/TabBar.tsx`  
**Tipo:** Correção de UX (bug visual sem impacto de segurança)

---

## Estado Anterior

O `TabBar.tsx` definia um único array `adminTabs` compartilhado entre `ADMIN` e `GERENTE`:

```ts
// Tabs para ADMIN/GERENTE
const adminTabs: TabItem[] = [
  { label: 'Início', icon: Home,           href: '/dashboard' },
  { label: 'Mesas',  icon: UtensilsCrossed, href: '/dashboard/operacional/mesas' },
  { label: 'Pedidos', icon: ShoppingBag,   href: '/dashboard/gestaopedidos' },
  { label: 'Gestão', icon: Settings,       href: '/dashboard/admin/mesas' },  // ← PROBLEMA
  { label: 'Perfil', icon: User,           href: '/dashboard/perfil' },
];

// switch:
case 'ADMIN':
case 'GERENTE':
  return adminTabs;  // ← ambos recebiam o mesmo array
```

---

## Risco Encontrado

Após a **Sprint 1.2** (2026-06-19), o layout `/dashboard/admin/layout.tsx` passou a envolver todas as rotas `/dashboard/admin/*` com `RoleGuard(['ADMIN'])`.

Consequência: GERENTE clicava na aba "Gestão" e era redirecionado para o card "Acesso Negado" do RoleGuard — **UX completamente quebrada**.

Classificação de risco (conforme Sprint 1.3): **🔴 Alto** — link visível que leva a tela de erro, sem fluxo alternativo.

---

## Arquivos Analisados

| Arquivo | Conclusão |
|---|---|
| `frontend/src/components/mobile/TabBar.tsx` | ⚠️ Bug confirmado — `adminTabs` compartilhado, contém `/dashboard/admin/mesas` |
| `frontend/src/components/layout/MobileMenu.tsx` | ✅ Já correto — todos os links `/dashboard/admin/*` têm `roles: ['ADMIN']` exclusivamente; GERENTE não os recebe |
| `frontend/src/components/layout/Sidebar.tsx` | ✅ Já correto — idem MobileMenu, GERENTE não vê links admin |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_2_FRONTEND_ROUTE_GUARDS.md` | ✅ Confirmou que layout admin bloqueia GERENTE via RoleGuard |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_3_AUDITORIA_GERENTE.md` | ✅ Identificou TabBar como código legado de prioridade 🔴 |

---

## Arquivos Alterados

**1 arquivo modificado:** `frontend/src/components/mobile/TabBar.tsx`

### Mudanças realizadas

**1. Separação de arrays — criação de `gerenteTabs`:**

```ts
// Tabs para ADMIN
const adminTabs: TabItem[] = [
  { label: 'Início',  icon: Home,            href: '/dashboard' },
  { label: 'Mesas',   icon: UtensilsCrossed, href: '/dashboard/operacional/mesas' },
  { label: 'Pedidos', icon: ShoppingBag,     href: '/dashboard/gestaopedidos' },
  { label: 'Gestão',  icon: Settings,        href: '/dashboard/admin/mesas' },  // mantido para ADMIN
  { label: 'Perfil',  icon: User,            href: '/dashboard/perfil' },
];

// Tabs para GERENTE — somente rotas operacionais/supervisão (sem /dashboard/admin/*)
const gerenteTabs: TabItem[] = [
  { label: 'Início',  icon: Home,            href: '/dashboard' },
  { label: 'Mesas',   icon: UtensilsCrossed, href: '/dashboard/operacional/mesas' },
  { label: 'Pedidos', icon: ShoppingBag,     href: '/dashboard/gestaopedidos' },
  { label: 'Caixa',   icon: Receipt,         href: '/caixa' },
  { label: 'Perfil',  icon: User,            href: '/dashboard/perfil' },
];
```

**2. Separação dos cases no switch:**

```ts
// Antes:
case 'ADMIN':
case 'GERENTE':
  return adminTabs;

// Depois:
case 'ADMIN':
  return adminTabs;
case 'GERENTE':
  return gerenteTabs;
```

**3. Remoção do import `Users` (era unused — warning pré-existente eliminado):**

```ts
// Removido: Users
```

---

## Comportamento Antes/Depois por Cargo

| Cargo | Tabs antes | Tabs depois |
|---|---|---|
| **ADMIN** | Início, Mesas, Pedidos, **Gestão** (`/dashboard/admin/mesas`), Perfil | ✅ Idêntico — sem alteração |
| **GERENTE** | Início, Mesas, Pedidos, **Gestão** (`/dashboard/admin/mesas`) ← 🔴 erro, Perfil | ✅ Início, Mesas, Pedidos, **Caixa** (`/caixa`), Perfil |
| **GARCOM** | Início, Mesas, Pedidos, Perfil | ✅ Idêntico — sem alteração |
| **CAIXA** | Início, Terminal, Comandas, Perfil | ✅ Idêntico — sem alteração |
| **COZINHA/COZINHEIRO/BARTENDER** | Preparo, Prontos, Perfil | ✅ Idêntico — sem alteração |
| **SUPER_ADMIN** | SaaS, Empresas, Planos, Suporte, Config | ✅ Idêntico — sem alteração |

### Justificativa para `gerenteTabs`

Todas as rotas de `gerenteTabs` são rotas que o GERENTE tem permissão real de acesso (confirmado na Sprint 1.3):

| Tab | Rota | GERENTE tem acesso? |
|---|---|---|
| Início | `/dashboard` | ✅ SIM — página principal |
| Mesas | `/dashboard/operacional/mesas` | ✅ SIM — mapa operacional |
| Pedidos | `/dashboard/gestaopedidos` | ✅ SIM — gestão operacional |
| Caixa | `/caixa` | ✅ SIM — `@Roles(ADMIN, GERENTE, CAIXA)` no backend |
| Perfil | `/dashboard/perfil` | ✅ SIM — todos os cargos |

---

## Testes Executados

| Verificação | Resultado |
|---|---|
| `npm run lint` | ✅ exit 0 — 0 erros, 163 warnings (todos pré-existentes, 1 warning `Users` eliminado) |
| `npm run build` | ✅ exit 0 — 78/78 páginas geradas, TypeScript compilado sem erros |

---

## Possíveis Regressões Analisadas

| Cenário | Análise | Conclusão |
|---|---|---|
| ADMIN perde tab "Gestão" | `adminTabs` não foi modificado — apenas separado em array próprio | ✅ Sem regressão |
| GERENTE ainda vê `/dashboard/admin/*` via MobileMenu lateral | `MobileMenu.tsx` já filtrava por `roles: ['ADMIN']` — não alterado | ✅ Sem regressão |
| GERENTE perde acesso a `/caixa` no TabBar | `/caixa` foi adicionado em `gerenteTabs` | ✅ Sem regressão |
| Cargos operacionais afetados | `garcomTabs`, `caixaTabs`, `preparoTabs` não foram tocados | ✅ Sem regressão |
| Import `Receipt` para o ícone de Caixa | Já estava importado na linha 9 (usado em `caixaTabs`) | ✅ Sem import novo necessário |

---

## Conclusão

### GERENTE ainda vê alguma tab para `/dashboard/admin/*`?

**NÃO.** `gerenteTabs` não contém nenhuma rota com prefixo `/dashboard/admin/`.

### ADMIN perdeu alguma tab?

**NÃO.** `adminTabs` permanece idêntico ao array original. A separação foi apenas estrutural.

### Algum cargo operacional foi afetado?

**NÃO.** `garcomTabs`, `caixaTabs`, `preparoTabs`, `superAdminTabs` e `defaultTabs` não foram alterados.

---

## Critério de Aceitação

- [x] GERENTE não vê mais tab para `/dashboard/admin/mesas`
- [x] GERENTE não vê nenhuma tab para `/dashboard/admin/*`
- [x] ADMIN mantém acesso esperado (tab "Gestão" → `/dashboard/admin/mesas`)
- [x] CAIXA/GARCOM/COZINHEIRO/BARTENDER não foram afetados
- [x] Nenhum backend alterado
- [x] Nenhuma migration criada
- [x] Frontend lint passa (exit 0)
- [x] Frontend build passa (exit 0)
- [x] Relatório criado
