# Fix — Botão "Ajuda" invisível no frontend do tenant

**Data:** 2026-05-10
**Status:** ✅ CORRIGIDO E APROVADO

---

## Causa raiz

O frontend publicado em `pub-demo.pubsystem.com.br` usa a rota `/t/[slug]/dashboard`, que é servida pelo layout em `src/app/t/[slug]/layout.tsx` — um componente **completamente independente** com seu próprio sidebar e header inline, **sem `GuidedHelpProvider`, sem `GuidedHelpButton`, sem `AuthContext`**.

O layout `(protected)/layout.tsx` (com todos os providers corretos) só é aplicado em rotas `/dashboard/*` direto — não em `/t/[slug]/dashboard`.

Logo, o ADMIN que acessa via slug de tenant nunca via o botão Ajuda.

---

## Diagnóstico

| Componente | Problema |
|---|---|
| `(protected)/layout.tsx` | ✅ Correto — tem `GuidedHelpProvider`, `GuidedHelpOverlay`, `GuidedHelpInvite` |
| `DashboardLayout.tsx` | ✅ Correto — usa `Header` com `GuidedHelpButton` |
| `Header.tsx` | ✅ Correto — importa e renderiza `GuidedHelpButton` |
| `t/[slug]/layout.tsx` | ❌ **Sem nenhum provider de ajuda** — header e sidebar inline sem botão Ajuda |

Problema secundário identificado: todos os componentes de ajuda verificavam `user.cargo` diretamente (string comparison manual), sem fallback para `user.role` e sem normalização de case — o que tornava a checagem frágil para tokens com campo diferente.

---

## Correções aplicadas

### 1. `canSeeTenantAdminHelp` centralizado em `types/auth.ts`

```ts
export const canSeeTenantAdminHelp = (user: User | null): boolean => {
  if (!user) return false;
  const raw = user.cargo || user.role || '';
  const normalized = String(raw).toUpperCase();
  if (normalized === 'SUPER_ADMIN') return false;
  return normalized === 'ADMIN' || normalized === 'GERENTE';
};
```

- Usa `cargo` com fallback para `role`
- Normaliza para UPPERCASE — imune a variações do token
- Exclui SUPER_ADMIN explicitamente

### 2. `TenantHelpButton` — novo componente

`src/components/help/TenantHelpButton.tsx`

- **Não depende de `AuthContext`** — recebe `user` como prop (compatível com o estado local do `TenantLayout`)
- Usa `useGuidedHelp()` diretamente
- Mesmo dropdown de 4 opções do `GuidedHelpButton`:
  1. Conhecer módulos do sistema
  2. Como usar esta tela? (desabilitado se sem steps)
  3. Checklist de configuração (CustomEvent)
  4. Reiniciar tour inicial
- Prop `showLabel` para exibir texto no sidebar desktop

### 3. `t/[slug]/layout.tsx` — injeção do provider e botão

- Adicionado `GuidedHelpProvider` envolvendo todo o layout
- Adicionado `GuidedHelpOverlay` fora do `<main>` (portal para body)
- **Sidebar desktop**: `TenantHelpButton` com `showLabel` no rodapé do sidebar, acima do botão Sair, visível apenas para ADMIN/GERENTE
- **Header mobile**: `TenantHelpButton` sem label, ao lado do hamburger, visível apenas para ADMIN/GERENTE

### 4. Componentes atualizados para `canSeeTenantAdminHelp`

| Componente | Antes | Depois |
|---|---|---|
| `GuidedHelpButton` | `ALLOWED_ROLES.includes(user.cargo)` | `canSeeTenantAdminHelp(user)` |
| `GuidedHelpInvite` | `ALLOWED_ROLES.includes(user.cargo)` | `canSeeTenantAdminHelp(user)` |
| `HowToUseButton` | `['ADMIN','GERENTE'].includes(user.cargo)` | `canSeeTenantAdminHelp(user)` |

---

## Por que `TenantSetupChecklist` não foi adicionado ao TenantLayout

O `TenantSetupChecklist` usa `useAuth()` — que depende de `AuthProvider`. O `TenantLayout` não usa `AuthProvider` (usa `localStorage` diretamente). Injetar `AuthProvider` no TenantLayout causaria conflito com o sistema de sessão por aba (`sessionStorage`) do `AuthContext`.

O checklist permanece disponível apenas para usuários que acessam via `/dashboard` (com `AuthProvider`). O botão Ajuda no TenantLayout permite acesso ao tour de módulos, guia de tela e tour inicial — cobrindo os recursos principais.

---

## Posicionamento visual

### Desktop (sidebar lateral)

```
┌─────────────────────┐
│ 🍺 Pub System       │
│ ADMIN               │
├─────────────────────┤
│ 📊 Dashboard        │
│ 📦 Pedidos          │
│ ...                 │
├─────────────────────┤
│ [Ajuda ▼]           │  ← TenantHelpButton com showLabel
│ [Sair]              │
└─────────────────────┘
```

### Mobile (header fixo)

```
┌─────────────────────────────┐
│ 🍺 Pub System  [?▼] [☰]    │  ← TenantHelpButton ícone + hamburger
└─────────────────────────────┘
```

---

## localStorage e permissões

- **localStorage não oculta o botão** — o botão aparece independentemente de `dismissed`/`completed`
- **GARÇOM/CAIXA/COZINHEIRO** — `canSeeTenantAdminHelp` retorna `false` → botão não aparece
- **SUPER_ADMIN** — excluído explicitamente no helper → botão não aparece
- **ADMIN/GERENTE** — botão sempre visível enquanto logado

---

## Build

- `tsc --noEmit` ✅ — 0 erros
- `npm run build` ✅ — 69/69 páginas

---

## Testes manuais recomendados

- [ ] Acessar `pub-demo.pubsystem.com.br/t/[slug]/dashboard` como ADMIN
- [ ] Confirmar botão "Ajuda" visível no sidebar (desktop) e header (mobile)
- [ ] Clicar → dropdown com 4 opções abre
- [ ] "Conhecer módulos do sistema" → tour inicia
- [ ] "Como usar esta tela?" → ativo se há steps para a rota
- [ ] "Checklist de configuração" → evento disparado (funciona apenas se TenantSetupChecklist estiver montado)
- [ ] "Reiniciar tour inicial" → tour P0 inicia
- [ ] Login como GARÇOM → botão não aparece
- [ ] Login como CAIXA → botão não aparece
- [ ] Mobile → botão visível ao lado do hamburger
