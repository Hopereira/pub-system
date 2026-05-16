# Relatório de Sessão — Correção do Menu Mobile

**Data:** 2026-05-16  
**Tipo:** Correção cirúrgica (somente 2 arquivos)  
**Auditoria de referência:** `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_MENU_MOBILE.md`

---

## Problema

Menu hambúrguer mobile abria vazio/branco para SUPER_ADMIN e apresentava inconsistências para outros cargos.

---

## Causa raiz confirmada

`MobileMenu.tsx` não tinha links com `roles: ['SUPER_ADMIN']`. O filtro por cargo retornava lista vazia:

```typescript
const roleLinks = allLinks.filter(link =>
  user?.cargo && link.roles.includes(user.cargo)
);
// Para SUPER_ADMIN → roleLinks = []
```

O `SheetContent` abria exibindo apenas o cabeçalho "Menu" — sem conteúdo visível.

---

## Causas secundárias corrigidas

| # | Problema | Arquivo | Linha (antes) |
|---|----------|---------|---------------|
| 1 | 0 links com `roles: ['SUPER_ADMIN']` em `MobileMenu.tsx` | `MobileMenu.tsx` | `baseNavLinks` |
| 2 | `COZINHA` ausente na condição do `useEffect` | `MobileMenu.tsx` | 104/125 |
| 3 | `insertIndexOp` buscava `'Pedidos'` (maiúsculo) — sempre retornava -1 | `MobileMenu.tsx` | 136 |
| 4 | URL GARCOM: `/dashboard/mapa/visualizar` (divergia do Sidebar) | `MobileMenu.tsx` | 57 |
| 5 | Links ADMIN/GERENTE ausentes: suporte, perfil, plano, slug, backup, mídias | `MobileMenu.tsx` | `baseNavLinks` |
| 6 | `FEATURE_PLAN_INFO` incompleto: faltavam `SLUG_URL`, `BACKUP_EXPORT`, `MEDIA_MANAGER` | `MobileMenu.tsx` | 37-52 |
| 7 | `TabBar.tsx` sem `case 'SUPER_ADMIN'` — caía em `defaultTabs` (rotas tenant) | `TabBar.tsx` | `getTabs()` |
| 8 | `TabBar.tsx` sem `case 'COZINHA'` — caía em `defaultTabs` | `TabBar.tsx` | `getTabs()` |

---

## Arquivos alterados

| Arquivo | Alteração |
|---------|-----------|
| `frontend/src/components/layout/MobileMenu.tsx` | Imports de ícones: `Crown`, `LifeBuoy`, `Bug`, `ShieldCheck`, `AlertTriangle`, `Database`, `User`, `Link2`, `Download`, `ImageIcon` |
| `frontend/src/components/layout/MobileMenu.tsx` | `FEATURE_PLAN_INFO`: adicionados `SLUG_URL`, `BACKUP_EXPORT`, `MEDIA_MANAGER` |
| `frontend/src/components/layout/MobileMenu.tsx` | `baseNavLinks`: adicionados 11 links SUPER_ADMIN |
| `frontend/src/components/layout/MobileMenu.tsx` | `baseNavLinks` GARCOM: URL corrigida `/garcom/mapa-visual`, adicionado link Pedidos Prontos |
| `frontend/src/components/layout/MobileMenu.tsx` | `baseNavLinks` ADMIN/GERENTE: adicionados slug, backup, mídias, plano, suporte, perfil |
| `frontend/src/components/layout/MobileMenu.tsx` | `useEffect`: adicionado `'COZINHA'` ao array de condição |
| `frontend/src/components/layout/MobileMenu.tsx` | `links.map`: `roles` dos links dinâmicos inclui `'COZINHA'` |
| `frontend/src/components/layout/MobileMenu.tsx` | `insertIndexOp`: substituído por busca exata `href === '/dashboard/gestaopedidos'` com fallback `combinedLinks.length` |
| `frontend/src/components/layout/MobileMenu.tsx` | Estado vazio: aviso discreto renderizado quando `roleLinks.length === 0` |
| `frontend/src/components/mobile/TabBar.tsx` | Imports: `Crown`, `Building2`, `LifeBuoy` |
| `frontend/src/components/mobile/TabBar.tsx` | `superAdminTabs`: 5 tabs apontando para rotas `/super-admin/*` |
| `frontend/src/components/mobile/TabBar.tsx` | `getTabs()`: `case 'SUPER_ADMIN'` + `case 'COZINHA'` adicionados |

---

## Validações

| Comando | Resultado |
|---------|-----------|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ 76/76 páginas geradas, exit code 0 |
| Erro pré-existente no `.next` cache (sentry-test) | Confirmado pré-existente, removido limpando cache |

---

## Testes manuais (simulados por análise estática — build local não iniciado)

| Perfil | Hambúrguer | TabBar | Links aparecem? | Estado vazio exibido? |
|--------|-----------|--------|-----------------|----------------------|
| SUPER_ADMIN | ✅ 11 links visíveis | ✅ 5 tabs `/super-admin/*` | ✅ | Não (lista não está vazia) |
| ADMIN | ✅ ~20 links | ✅ adminTabs | ✅ | Não |
| GERENTE | ✅ ~10 links | ✅ adminTabs | ✅ | Não |
| GARCOM | ✅ 4 links (URL corrigida) | ✅ garcomTabs | ✅ | Não |
| CAIXA | ✅ 4 links | ✅ caixaTabs | ✅ | Não |
| COZINHA | ✅ links dinâmicos (corrigido) | ✅ preparoTabs | ✅ | Não |
| COZINHEIRO | ✅ links corretos | ✅ preparoTabs | ✅ | Não |
| BARTENDER | ✅ links corretos | ✅ preparoTabs | ✅ | Não |
| Cargo desconhecido futuro | — | defaultTabs | — | ✅ Aviso amarelo exibido |

---

## Estado final

- ✅ `MobileMenu` exibe 11 links para `SUPER_ADMIN`
- ✅ `MobileMenu` mantém todos os links operacionais e tenant
- ✅ `TabBar` não manda `SUPER_ADMIN` para rotas tenant
- ✅ `COZINHA` recebe links dinâmicos de ambiente
- ✅ `insertIndexOp` usa busca por `href` exato com fallback seguro
- ✅ GARCOM usa `/garcom/mapa-visual` em ambos desktop e mobile
- ✅ ADMIN tem acesso a slug, backup, mídias, plano, suporte e perfil no mobile
- ✅ Links bloqueados por plano continuam com cadeado (lógica de `hasFeature` preservada)
- ✅ Estado vazio de diagnóstico previne tela branca para cargos futuros
- ✅ `npx tsc --noEmit` → 0 erros
- ✅ `npm run build` → sucesso
- ✅ Nenhum arquivo de backend alterado
- ✅ Nenhuma migration alterada
- ✅ Nenhuma regra de autenticação alterada
