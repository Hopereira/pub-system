# Relatório de Auditoria — Menu Mobile/Hambúrguer

**Data:** 2026-05-16  
**Ambiente:** Produção — `pub-demo.pubsystem.com.br/dashboard`  
**Tipo:** Auditoria técnica (sem alteração de código)

---

## Evidência do problema

| Item | Valor |
|------|-------|
| URL | `https://pub-demo.pubsystem.com.br/dashboard` |
| Viewport | Samsung Galaxy S8+ / 360×740 |
| Perfil testado | SUPER_ADMIN (superadmin@pubsystem.com.br) |
| Sintoma | Menu hambúrguer abre, mas conteúdo fica branco/vazio |
| Console | Sem erro JS relatado |
| APIs | Dashboard responde 200 |

---

## Documentação consultada

| Documento | Status |
|-----------|--------|
| `docs/README.md` | ✅ Lido |
| `docs/architecture/frontend-stack.md` | ✅ Lido |
| `docs/current/PERMISSOES.md` | ✅ Lido |
| `docs/current/ARQUITETURA.md` | Referenciado |

---

## Arquivos analisados

| Arquivo | Motivo |
|---------|--------|
| `frontend/src/components/layout/MobileMenu.tsx` | Componente principal do menu mobile |
| `frontend/src/components/layout/Header.tsx` | Renderiza MobileMenu |
| `frontend/src/components/layout/Sidebar.tsx` | Referência para comparação |
| `frontend/src/layouts/DashboardLayout.tsx` | Estrutura geral do layout |
| `frontend/src/components/mobile/TabBar.tsx` | Bottom navigation (z-index) |
| `frontend/src/components/ui/sheet.tsx` | Componente Sheet (drawer) |
| `frontend/src/context/AuthContext.tsx` | Fonte de `user.cargo` |
| `frontend/src/hooks/usePlanFeatures.tsx` | Feature gates |
| `frontend/src/types/auth.ts` | Definição de UserRole |
| `frontend/src/app/globals.css` | CSS variables e dark mode |

---

## Fluxo de renderização do menu mobile

| Etapa | Arquivo | Linha | Evidência |
|-------|---------|-------|-----------|
| `DashboardLayout` renderiza `Header` | `DashboardLayout.tsx` | 18 | `<Header />` |
| `Header` importa e renderiza `MobileMenu` | `Header.tsx` | 16, 37 | `import { MobileMenu }` / `<MobileMenu />` |
| `MobileMenu` usa `Sheet` do Radix UI | `MobileMenu.tsx` | 21-26 | `import { Sheet, SheetContent, SheetTrigger }` |
| Botão hambúrguer com `md:hidden` | `MobileMenu.tsx` | 165 | `className="md:hidden"` |
| `SheetContent side="left" w-72 p-0` | `MobileMenu.tsx` | 170 | `<SheetContent side="left" className="w-72 p-0">` |
| `nav` com `roleLinks.map(...)` | `MobileMenu.tsx` | 174, 204 | renderiza links filtrados por cargo |
| `usePlanFeatures` controla links bloqueados | `MobileMenu.tsx` | 95, 205 | `const { hasFeature } = usePlanFeatures()` |

---

## ⚠️ CAUSA RAIZ CONFIRMADA — Lista vazia para SUPER_ADMIN

### Evidência direta

O filtro de cargo na linha 144-146 do `MobileMenu.tsx`:

```typescript
// MobileMenu.tsx linha 144-146
const roleLinks = allLinks.filter(link =>
  user?.cargo && link.roles.includes(user.cargo)
);
```

O `baseNavLinks` do `MobileMenu.tsx` (linhas 54-86) **NÃO contém nenhum link com `roles: ['SUPER_ADMIN']`**:

```typescript
// MobileMenu.tsx — baseNavLinks completo (linhas 54-86)
// GARCOM: /garcom, /dashboard/mapa/visualizar, /dashboard/gestaopedidos, /garcom/qrcode-comanda
// CAIXA/ADMIN/GERENTE: /caixa, /caixa/terminal, /caixa/comandas-abertas, /caixa/gestao
// COZINHEIRO/COZINHA/BARTENDER: /cozinha
// ADMIN/GERENTE: /dashboard, /dashboard/gestaopedidos, /dashboard/operacional/mesas...
// ADMIN: /dashboard/admin/mesas, /dashboard/admin/cardapio, ..., /dashboard/relatorios
```

**SUPER_ADMIN não aparece em nenhum `roles[]` do `MobileMenu.tsx`.**

Resultado: `roleLinks` retorna array vazio `[]` para SUPER_ADMIN. A `nav` renderiza, mas sem nenhum item. O `SheetContent` abre e exibe apenas o `SheetHeader` com "Menu" — sem conteúdo visível.

### Confirmação via Sidebar.tsx

O `Sidebar.tsx` **possui** 11 links com `roles: ['SUPER_ADMIN']` (linhas 99-109):

```typescript
// Sidebar.tsx linhas 99-109 — INEXISTENTE no MobileMenu
{ href: '/super-admin', label: 'Dashboard SaaS', icon: Crown, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/tenants', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/pagamentos', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/planos', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/planos/gestao', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/configuracoes', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/suporte', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/erros', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/auditoria', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/incidentes', ... roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/backups', ... roles: ['SUPER_ADMIN'] },
```

**Nenhum destes links existe no `MobileMenu.tsx`.**

---

## Comparação Sidebar vs MobileMenu

| Link | Sidebar | MobileMenu | Divergência |
|------|---------|------------|-------------|
| `/super-admin` (Dashboard SaaS) | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/tenants` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/pagamentos` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/planos` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/planos/gestao` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/configuracoes` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/suporte` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/erros` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/auditoria` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/incidentes` | ✅ | ❌ | **AUSENTE no mobile** |
| `/super-admin/backups` | ✅ | ❌ | **AUSENTE no mobile** |
| `/garcom/mapa-visual` | ✅ | ❌ GARCOM | URL diferente: mobile usa `/dashboard/mapa/visualizar` |
| `/dashboard/operacional/pedidos-prontos` | ✅ GARCOM | ❌ | Ausente no mobile para GARCOM |
| `/cozinha` | ✅ roles: COZINHA,COZINHEIRO,BARTENDER | roles: COZINHEIRO,COZINHA,BARTENDER | ✅ OK (mesmos) |
| `/dashboard/admin/configuracoes/slug` | ✅ (SLUG_URL) | ❌ | **Ausente no mobile** |
| `/dashboard/admin/configuracoes/backup` | ✅ (BACKUP_EXPORT) | ❌ | **Ausente no mobile** |
| `/dashboard/admin/configuracoes/midias` | ✅ (MEDIA_MANAGER) | ❌ | **Ausente no mobile** |
| `/dashboard/configuracoes/plano` (Meu Plano) | ✅ ADMIN | ❌ | **Ausente no mobile** |
| `/dashboard/suporte` | ✅ todos tenant | ❌ | **Ausente no mobile** |
| `/dashboard/perfil` | ✅ todos tenant | ❌ | **Ausente no mobile** |

---

## Auditoria de cargos

| Cargo | Existe no sistema | Links no Sidebar | Links no MobileMenu | Risco |
|-------|:-----------------:|:----------------:|:-------------------:|-------|
| SUPER_ADMIN | ✅ (`types/auth.ts`) | ✅ 11 links | ❌ **0 links** | 🔴 **CRÍTICO** — menu completamente vazio |
| ADMIN | ✅ | ✅ ~18 links | ✅ ~14 links | 🟡 Parcial — faltam 4 links |
| GERENTE | ✅ | ✅ ~7 links | ✅ ~7 links | 🟡 Parcial — faltam suporte e perfil |
| GARCOM | ✅ | ✅ 4 links | ✅ 4 links | 🟡 URL diferente para mapa visual |
| CAIXA | ✅ | ✅ 4 links | ✅ 4 links | ✅ OK |
| COZINHEIRO | ✅ | ✅ 3 links + dinâmico | ✅ 1 link + dinâmico | 🟡 Falta Pedidos Prontos |
| COZINHA | ✅ (alias legado) | ✅ | ✅ | ✅ OK |
| BARTENDER | ✅ | ✅ | ✅ | ✅ OK |

**Inconsistência adicional — `COZINHA`:**
- `Sidebar.tsx` linha 177: `['COZINHA', 'COZINHEIRO', 'BARTENDER']` para `fetchOperationalLinks`
- `MobileMenu.tsx` linha 104: `['COZINHEIRO', 'BARTENDER']` — **COZINHA ausente no `if` do useEffect**

Resultado: cargo `COZINHA` nunca busca links operacionais dinâmicos no mobile, enquanto busca no desktop.

---

## Auditoria de plano/features no mobile

| Feature | Sidebar | MobileMenu | Comportamento | Risco |
|---------|---------|------------|---------------|-------|
| `PONTOS_ENTREGA` | ✅ link com cadeado | ✅ link com cadeado | Igual | ✅ OK |
| `EVENTOS` | ✅ | ✅ | Igual | ✅ OK |
| `CARDAPIO_DIGITAL` | ✅ | ✅ | Igual | ✅ OK |
| `ANALYTICS` | ✅ | ✅ | Igual | ✅ OK |
| `SLUG_URL` | ✅ (PRO+) | ❌ ausente | Mobile não exibe nem bloqueado | 🟡 ADMIN mobile não sabe que feature existe |
| `BACKUP_EXPORT` | ✅ (PRO+) | ❌ ausente | Idem | 🟡 |
| `MEDIA_MANAGER` | ✅ (PRO+) | ❌ ausente | Idem | 🟡 |
| `FEATURE_PLAN_INFO` em MobileMenu | ✅ definido | Falta `SLUG_URL`, `BACKUP_EXPORT`, `MEDIA_MANAGER` | MobileMenu.tsx linha 37-52 não tem estas 3 | 🟡 Se adicionados, precisam do mapa |
| Fallback `PLAN_FALLBACK` | N/A | N/A | `usePlanFeatures` usa `PLAN_FALLBACK` se API falhar | ✅ Não bloqueia menus sem feature |
| `planInfo = null` durante loading | N/A | `hasFeature` retorna `false` se `planInfo` null | Links com feature ficam "bloqueados" até API responder | 🟡 Flash de links bloqueados no carregamento |

**Nota importante:** Para SUPER_ADMIN, `usePlanFeatures` chama `GET /plan/features` — essa rota provavelmente retorna erro 403/400 para SUPER_ADMIN (sem tenantId). Isso não causa tela branca (o menu já está vazio por causa das roles), mas pode gerar erro silencioso no console.

---

## Auditoria visual/CSS

| Elemento | Classe atual | Risco | Evidência |
|----------|-------------|-------|-----------|
| `SheetContent` bg | `bg-background` (via `sheetVariants` em `sheet.tsx` linha 34) | **Causa visual do "branco"** — `--background` é branco no light mode (`oklch(1 0 0)`) | `globals.css` linha 77 |
| `SheetContent` text | Herda do body (`text-foreground`) | Texto escuro sobre fundo branco — OK em light mode | `globals.css` linha 120 |
| Links normais no nav | `text-gray-600` | Visível em light mode, mas... | `MobileMenu.tsx` linha 226 |
| Links normais dark | `dark:text-gray-400` | No dark mode (`document.documentElement.classList.toggle('dark')` via botão Header) — texto escuro poderia se tornar visível/invisível dependendo do estado | `Header.tsx` linha 30 |
| `SheetContent` padding | `p-0` (sobrescreve o `p-6` do sheetVariants) | OK — é intencional | `MobileMenu.tsx` linha 170 |
| `TabBar` z-index | `z-50` + `fixed bottom-0` | `z-50` igual ao `z-50` do `SheetContent` — possível conflito em alguns browsers | `TabBar.tsx` linha 91 / `sheet.tsx` linha 34 |
| `SheetOverlay` z-index | `z-50` | Overlay e TabBar no mesmo z-level | `sheet.tsx` linha 24 |
| `Header` z-index | `z-10` | Abaixo do Sheet — OK | `Header.tsx` linha 34 |
| Botão hambúrguer ícone | `Menu` Lucide | Não tem classe de cor explícita — herda do Button ghost | `MobileMenu.tsx` linha 166 |
| `nav` max-height | `max-h-[calc(100vh-80px)]` | Com lista vazia, nav tem altura 0 — confirmado | `MobileMenu.tsx` linha 174 |

**Conclusão CSS:** O drawer **abre corretamente** com fundo branco (`bg-background`). Quando a lista está vazia (SUPER_ADMIN), o `nav` tem altura 0. Visualmente só aparece o cabeçalho "Menu" — interpretado como "menu branco/vazio". **Não é um problema de cor — é lista vazia.**

### Dark mode via botão Header

O botão de toggle dark mode em `Header.tsx` linha 30 usa:
```typescript
document.documentElement.classList.toggle('dark');
```
Isso **não persiste** — cada reload reseta para light mode. Em dark mode ativo, se o `SheetContent` tiver `bg-background` (fundo escuro) e o texto de links usar apenas `text-gray-600` (sem `dark:text-gray-600`), os links podem ficar **invisíveis em dark mode**. Porém esta é uma causa secundária — o problema principal é lista vazia.

---

## Auditoria de z-index/overlay

| Elemento | z-index/classe | Risco |
|----------|---------------|-------|
| `TabBar` | `z-50 fixed bottom-0` | Mesma camada que `SheetContent` — em alguns browsers mobile, TabBar pode cobrir a parte inferior do drawer |
| `SheetOverlay` | `z-50 fixed inset-0` | Overlay cobre tela toda incluindo TabBar |
| `SheetContent` | `z-50 fixed` | Mesmo nível que TabBar |
| `Header` | `z-10 sticky top-0` | Abaixo do Sheet — correto |
| Conteúdo principal `main` | sem z-index explícito | Correto |

**Risco real:** Se `SheetContent` (z-50) e `TabBar` (z-50) estão no mesmo nível, e o Sheet usa Radix Portal (renderiza no `body`), o Sheet normalmente aparece acima. Porém em alguns browsers móveis isso pode variar. **Para SUPER_ADMIN isso é irrelevante — o problema é a lista vazia antes de qualquer questão de z-index.**

---

## Auditoria de erros JavaScript

| Possível erro | Arquivo | Evidência | Impacto |
|---------------|---------|-----------|---------|
| `getAmbientes()` falha para SUPER_ADMIN | `MobileMenu.tsx` linha 100, 125 | `if (['ADMIN', 'COZINHEIRO', 'BARTENDER'].includes(user.cargo))` — SUPER_ADMIN **não entra neste bloco**, `fetchOperationalLinks` não é chamado | Sem impacto (não gera erro) |
| `usePlanFeatures` GET /plan/features com SUPER_ADMIN | `usePlanFeatures.tsx` linha 88 | SUPER_ADMIN não tem `tenantId` — backend provavelmente retorna erro. Hook usa `PLAN_FALLBACK` | Console pode logar erro silencioso, mas não causa tela branca |
| `roleLinks.map(...)` em lista vazia | `MobileMenu.tsx` linha 204 | `[].map(...)` retorna `[]` sem erro — nav renderiza sem children | Sem erro JS, conteúdo visualmente vazio |
| `link.href.includes('Pedidos')` no insertIndexOp | `MobileMenu.tsx` linha 136 | Procura string `'Pedidos'` em hrefs — nenhum href contém `'Pedidos'`. `findIndex` retorna `-1`. `splice(-1 + 1 = 0, 0, ...)` insere no início da lista | **Bug secundário**: links dinâmicos são inseridos na posição 0 (início) em vez da posição correta |

### Bug no `insertIndexOp`

```typescript
// MobileMenu.tsx linha 136
const insertIndexOp = combinedLinks.findIndex(link => link.href.includes('Pedidos')) + 1;
// findIndex procura 'Pedidos' no href — mas os hrefs são:
// '/garcom', '/dashboard/mapa/visualizar', '/dashboard/gestaopedidos' (sem maiúscula)
// findIndex retorna -1 → insertIndexOp = 0 → links dinâmicos vão para posição 0

// Sidebar.tsx linha 212 — mesmo bug:
const insertIndexOp = combinedLinks.findIndex(link => link.href.includes('Pedidos')) + 1;
// Igualmente, nenhum href contém 'Pedidos' com P maiúsculo
```

Este bug existe em **ambos** (`Sidebar.tsx` e `MobileMenu.tsx`) mas o impacto é baixo — links dinâmicos aparecem no início, não na posição ideal.

---

## Resultado da reprodução (simulada por análise estática)

| Perfil | Rota | Menu abre? | Links aparecem? | Texto visível? | Causa |
|--------|------|-----------|-----------------|----------------|-------|
| SUPER_ADMIN | `/dashboard` | ✅ Sheet abre | ❌ **0 links** | N/A — lista vazia | `baseNavLinks` sem `SUPER_ADMIN` |
| ADMIN | `/dashboard` | ✅ | ✅ ~14 links | ✅ | OK (com gaps) |
| GERENTE | `/dashboard` | ✅ | ✅ ~7 links | ✅ | OK (com gaps) |
| GARCOM | `/garcom` | ✅ | ✅ 4 links | ✅ | OK |
| CAIXA | `/caixa` | ✅ | ✅ 4 links | ✅ | OK |
| COZINHEIRO | `/cozinha` | ✅ | ✅ 1 link + dinâmico (se ambienteId) | ✅ | OK |
| COZINHA | `/cozinha` | ✅ | ✅ 1 link (sem dinâmico) | ✅ | Bug: não busca links dinâmicos |

---

## Causa raiz confirmada

**`MobileMenu.tsx` — `baseNavLinks` não contém nenhum link com `roles: ['SUPER_ADMIN']`.**

O `roleLinks` (linha 144) filtra por `link.roles.includes(user.cargo)`. Para cargo `SUPER_ADMIN`, nenhum link passa pelo filtro. O array resultante é vazio. O `<nav>` renderiza sem children. O `SheetContent` exibe apenas o cabeçalho "Menu" com fundo branco — interpretado como tela branca/vazia.

**Não é:**
- Problema de CSS ou cor
- Problema de z-index
- Erro JavaScript
- Problema de feature gate
- Problema de plano

**É:** Lista de navegação mobile desatualizada em relação ao Sidebar — o `MobileMenu.tsx` foi criado antes do Super Admin ser implementado e nunca recebeu os links do painel Super Admin.

---

## Causas secundárias confirmadas

1. **`COZINHA` sem links dinâmicos no mobile** — `useEffect` linha 104 não inclui `'COZINHA'` na condição de fetch.
2. **`insertIndexOp` bug** — busca `'Pedidos'` (maiúsculo) em hrefs lowercase — sempre retorna -1, insere links dinâmicos na posição 0.
3. **Links ausentes para ADMIN/GERENTE mobile** — faltam: `/dashboard/suporte`, `/dashboard/perfil`, `/dashboard/configuracoes/plano`, `/dashboard/admin/configuracoes/slug`, `/dashboard/admin/configuracoes/backup`, `/dashboard/admin/configuracoes/midias`.
4. **URL inconsistente GARCOM** — Sidebar usa `/garcom/mapa-visual`, MobileMenu usa `/dashboard/mapa/visualizar`.
5. **`FEATURE_PLAN_INFO` no MobileMenu incompleto** — faltam `SLUG_URL`, `BACKUP_EXPORT`, `MEDIA_MANAGER`.
6. **Dark mode não persistido** — toggle via classList não salva preferência, reseta a cada reload.

---

## Correções recomendadas

### P0 — Corrigir agora

**Adicionar links do SUPER_ADMIN ao `baseNavLinks` do `MobileMenu.tsx`:**

```typescript
// Inserir no início do baseNavLinks em MobileMenu.tsx
{ href: '/super-admin', label: 'Dashboard SaaS', icon: Crown, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/tenants', label: 'Gestão de Empresas', icon: Building2, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/pagamentos', label: 'Config. Pagamentos', icon: Settings, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/planos', label: 'Planos e Faturamento', icon: BarChart2, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/suporte', label: 'Central de Suporte', icon: LifeBuoy, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/erros', label: 'Erros Frontend', icon: Bug, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/auditoria', label: 'Auditoria', icon: ShieldCheck, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/incidentes', label: 'Incidentes', icon: AlertTriangle, roles: ['SUPER_ADMIN'] },
{ href: '/super-admin/backups', label: 'Backups', icon: Database, roles: ['SUPER_ADMIN'] },
```

### P1 — Corrigir na mesma sprint

1. **`COZINHA` no useEffect:** Adicionar `'COZINHA'` ao array de verificação na linha 104.
2. **Links ausentes ADMIN/GERENTE:** Adicionar `/dashboard/suporte`, `/dashboard/perfil`, `/dashboard/configuracoes/plano` ao `MobileMenu.tsx`.
3. **URL GARCOM inconsistente:** Alinhar `/garcom/mapa-visual` vs `/dashboard/mapa/visualizar` — usar a rota funcional.
4. **`insertIndexOp` bug:** Corrigir busca de `'Pedidos'` → `'gestaopedidos'` ou usar índice fixo.
5. **`FEATURE_PLAN_INFO` no MobileMenu:** Adicionar `SLUG_URL`, `BACKUP_EXPORT`, `MEDIA_MANAGER` ao mapa (e os links correspondentes).

### P2 — Melhorias futuras

1. **Sincronizar Sidebar e MobileMenu automaticamente** — considerar um arquivo único de definição de rotas (`nav-links.config.ts`) compartilhado entre os dois componentes.
2. **Persistir dark mode** — usar `localStorage` para a preferência de tema.
3. **z-index TabBar vs Sheet** — garantir que TabBar usa `z-40` e Sheet usa `z-50` explicitamente.
4. **Scroll do drawer** — `pb-20` no main (`DashboardLayout.tsx` linha 20) compensa o TabBar, mas dentro do Sheet, o `max-h-[calc(100vh-80px)]` pode cortar links no final se a lista for longa — considerar `pb-16` ou `pb-20` dentro do nav do Sheet.

---

## Riscos de corrigir sem cuidado

| Risco | Descrição |
|-------|-----------|
| Duplicar lista de rotas | Se copiar/colar do Sidebar sem sincronizar, os dois vão divergir novamente na próxima feature |
| Adicionar imports sem usar | `Crown`, `Bug`, `ShieldCheck`, `AlertTriangle`, `Database`, `LifeBuoy` não são importados no `MobileMenu.tsx` — a correção precisa adicioná-los |
| SUPER_ADMIN e `usePlanFeatures` | Para SUPER_ADMIN sem `tenantId`, `GET /plan/features` pode retornar erro — o fallback `PLAN_FALLBACK` bloqueia features com `feature` definida. Links Super Admin não têm `feature`, então não serão afetados. |
| TabBar para SUPER_ADMIN | `TabBar.tsx` usa `defaultTabs` para `SUPER_ADMIN` (case não coberto) — exibe "Início → /dashboard" e "Perfil" que redirecionam para rotas tenant (erro 403). Isso é um bug separado mas relacionado. |

---

## Arquivos que precisarão mudar na próxima etapa

| Arquivo | Motivo |
|---------|--------|
| `frontend/src/components/layout/MobileMenu.tsx` | **Principal** — adicionar links SUPER_ADMIN, corrigir COZINHA, corrigir insertIndexOp, adicionar links faltantes ADMIN |
| `frontend/src/components/mobile/TabBar.tsx` | Adicionar case `SUPER_ADMIN` com tabs do painel Super Admin |

---

## Critérios para a próxima correção

- [ ] Menu abre para SUPER_ADMIN com links visíveis
- [ ] Links do painel Super Admin presentes no mobile
- [ ] COZINHA busca links dinâmicos igual ao desktop
- [ ] GARCOM com URLs consistentes entre desktop e mobile
- [ ] ADMIN/GERENTE com links de suporte e perfil no mobile
- [ ] Dark mode não causa texto invisível
- [ ] TabBar não cobre o drawer (z-index correto)
- [ ] Build passa sem erros de TypeScript
- [ ] Todos os imports de ícones presentes no arquivo

---

## Prompt cirúrgico recomendado para a correção

```
Corrigir MobileMenu.tsx para que SUPER_ADMIN receba links de navegação:

1. Adicionar imports de ícones faltantes: Crown, Database, Bug, ShieldCheck, AlertTriangle, LifeBuoy, Link2, Download, ImageIcon.
2. Adicionar ao baseNavLinks (início do array) os 9+ links do SUPER_ADMIN espelhando Sidebar.tsx.
3. Corrigir useEffect linha 104: adicionar 'COZINHA' ao array ['COZINHEIRO', 'BARTENDER'].
4. Corrigir insertIndexOp: substituir link.href.includes('Pedidos') por link.href.includes('gestaopedidos').
5. Adicionar links ausentes para ADMIN: /dashboard/admin/configuracoes/slug (SLUG_URL), /dashboard/admin/configuracoes/backup (BACKUP_EXPORT), /dashboard/admin/configuracoes/midias (MEDIA_MANAGER), /dashboard/configuracoes/plano, /dashboard/suporte, /dashboard/perfil.
6. Adicionar entradas faltantes em FEATURE_PLAN_INFO: SLUG_URL, BACKUP_EXPORT, MEDIA_MANAGER.
7. Corrigir TabBar.tsx: adicionar case 'SUPER_ADMIN' com tabs do painel Super Admin.
8. NÃO alterar sheet.tsx, Header.tsx, AuthContext.tsx, Sidebar.tsx, backend, migrations.
```
