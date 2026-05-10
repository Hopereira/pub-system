# Ajuda Teleguiada — Entrega 4 — Checklist de Implantação do Tenant

**Data:** 2026-05-10
**Status:** ✅ Build passando

---

## Objetivo

Exibir um checklist visual no dashboard para que novos tenants configurem seu estabelecimento passo a passo, sem qualquer alteração de backend.

---

## Regras seguidas

- ✅ Sem backend novo / sem migration / sem endpoint novo
- ✅ Dados reais de APIs existentes
- ✅ Itens manuais usam localStorage
- ✅ Não bloqueia operação de tenants antigos
- ✅ Somente para ADMIN e GERENTE
- ✅ Build frontend: 69/69 páginas ✅

---

## Arquivos criados

| Arquivo | Descrição |
|---|---|
| `src/hooks/useTenantSetupChecklist.ts` | Hook com toda a lógica de estado, APIs e localStorage |
| `src/components/help/TenantSetupChecklist.tsx` | Componente visual colapsável |

## Arquivos modificados

| Arquivo | Alteração |
|---|---|
| `src/app/(protected)/dashboard/page.tsx` | Import + render do checklist + botão de reabertura |

---

## Itens do checklist

| # | ID | Título | Como é calculado | Manual? |
|---|---|---|---|---|
| 1 | `empresa` | Preencher dados da empresa | `getEmpresa()` — tem `nomeFantasia` + (`telefone` ou `endereco` ou `cnpj`) | Não |
| 2 | `funcionario` | Criar pelo menos 1 funcionário | `getFuncionarios().length > 0` | Não |
| 3 | `ambiente` | Criar pelo menos 1 ambiente | `getAmbientes().length > 0` | Não |
| 4 | `mesa` | Criar pelo menos 1 mesa | `getMesas().length > 0` | Não |
| 5 | `produto` | Criar pelo menos 1 produto | `getProdutos().length > 0` | Não |
| 6 | `slug` | Configurar endereço público | `getSlug().slug !== null` | Não |
| 7 | `backup` | Exportar backup inicial | localStorage | **Sim** |
| 8 | `midias` | Revisar mídias e fotos | localStorage | **Sim** |
| 9 | `caixa` | Abrir o caixa | localStorage | **Sim** |
| 10 | `pedido` | Testar um pedido | localStorage | **Sim** |

---

## localStorage

| Chave | Tipo | Descrição |
|---|---|---|
| `pubsystem.setupChecklist.completed` | JSON array de IDs | IDs marcados manualmente como feito |
| `pubsystem.setupChecklist.dismissed` | `'true'` / `'false'` | Se o checklist foi ocultado |
| `pubsystem.setupChecklist.expanded` | `'true'` / `'false'` | Estado de expansão (accordion) |

### Comportamento

- **Tenant novo** (sem nenhuma chave): expanded = `true` (abre automaticamente)
- **Tenant antigo** (com LS_EXPANDED existente): respeita último estado
- Fechar com X → sets `dismissed = true`. Botão "Configuração" no header do dashboard reabre.
- Itens automáticos (não-manuais) **nunca dependem apenas de localStorage** — sempre re-verificam o backend.

---

## UX

- Card colapsável por clique no header (accordion)
- Barra de progresso (`Progress`) + texto "X de 10 concluídos"
- Cada item pendente tem: botão **Abrir** (navega para a rota) + ícone **Como fazer?** (inicia tour guiado da rota) + botão **Feito** (apenas itens manuais)
- Itens concluídos aparecem com tachado + fundo verde suave
- Ao completar 10/10: banner de celebração
- X no header → oculta; botão "Configuração" no dashboard → reabre
- Mobile: barra de progresso no body do accordeon (hidden no header)

---

## Permissões

- Visível somente para `ADMIN` e `GERENTE`
- GARÇOM, CAIXA, COZINHEIRO: não veem o checklist (redirecionados antes do dashboard)
- SUPER_ADMIN: redirecionado para `/super-admin`

---

## Integração com Ajuda Teleguiada

Cada item com steps disponíveis na rota exibe o ícone `BookOpen` ("Como fazer?"). Ao clicar:
1. `enableHelp()` — ativa ajuda se desativada
2. `getStepsForRoute(helpRoute, userCargo)` — filtra steps da rota
3. `setSteps()` + `startTour()` — inicia tour

Rotas com steps disponíveis: `/empresa`, `/funcionarios`, `/cardapio`, `/mesas`, `/ambientes`, `/slug`, `/backup`, `/midias`, `/pontos-entrega`.

---

## Como adicionar um novo item

1. Adicionar entrada em `STATIC_ITEMS` no hook `useTenantSetupChecklist.ts`
2. Se for calculado por API: adicionar ao `Promise.allSettled` e à lógica de `done.add()`
3. Se for manual: adicionar o ID ao `MANUAL_IDS`
4. Adicionar ícone em `ITEM_ICONS` no componente

---

## Testes manuais esperados

1. Login ADMIN tenant novo → checklist aberto, 0–2 itens concluídos
2. Clicar "Abrir" em empresa → vai para `/dashboard/admin/empresa`
3. Preencher empresa → voltar dashboard → item marcado como concluído
4. Criar produto → item cardápio concluído automaticamente
5. Criar mesa → item mesa concluído automaticamente
6. Clicar "Feito" em Backup → item marcado (localStorage)
7. Clicar "Como fazer?" → tour guiado da rota inicia
8. Clicar X no header do checklist → checklist some, botão "Configuração" aparece no header
9. Clicar "Configuração" → checklist reabre
10. Recolher (chevron) → checklist fecha mas permanece no DOM
11. Login GERENTE → checklist visível
12. Login GARÇOM/CAIXA/COZINHEIRO → redirecionado, sem checklist
13. Mobile (< 640px) → barra de progresso no body do accordion
14. Dashboard continua funcionando normalmente (métricas, KPIs, WebSocket)

---

## Build

- `tsc --noEmit` ✅ — 0 erros
- `npm run build` ✅ — 69/69 páginas
