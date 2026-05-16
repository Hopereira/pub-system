# Relatório de Sessão — Correção UX Mobile do Botão Flutuante

**Data:** 2026-05-16  
**Tipo:** Correção cirúrgica de UX mobile (3 arquivos)

---

## Problema

Em telas mobile de comanda/pagamento/cardápio, o botão flutuante de ação (FAB) aparecia cortado no canto inferior direito, visível apenas como uma meia-lua preta. No desktop o botão aparecia corretamente.

---

## Evidência

- Mobile: botão parcialmente visível no canto inferior direito, cortado pela TabBar.
- Desktop: botão visível e clicável corretamente.
- Console indicava: `Element with focus: <button ... fixed bottom-6 right-6 h-16 w-16 ...>`

---

## Causa raiz

Conflito de posicionamento entre:

| Elemento | Classe | z-index |
|----------|--------|---------|
| FAB (botão flutuante) | `fixed bottom-6 right-6` | sem z-index explícito |
| TabBar mobile | `fixed bottom-0 ... z-50` | z-50 |

`bottom-6` = 1.5rem = 24px. A TabBar ocupa ~56px (h-14) do rodapé. O FAB ficava parcialmente atrás da TabBar.

No desktop não há TabBar — por isso o botão aparecia corretamente.

O `DashboardLayout` já tem `pb-20` no `<main>`, mas isso afeta apenas o conteúdo scrollável, não elementos `fixed`.

---

## Auditoria de arquivos

| Arquivo | TabBar presente? | FAB afetado? |
|---------|-----------------|-------------|
| `(protected)/dashboard/comandas/[id]/page.tsx` | ✅ via DashboardLayout | ✅ **causa raiz** |
| `comanda/[id]/page.tsx` | ❌ rota pública | corrigido por consistência |
| `(cliente)/cardapio/[comandaId]/CardapioClientPage.tsx` | ❌ sem TabBar | corrigido (FloatingNav centralizado pode conflitar) |
| `components/help/GuidedHelpInvite.tsx` | N/A | não alterado (z-[9990], sem conflito) |

---

## Arquivos alterados

| Arquivo | Alteração | Motivo |
|---------|-----------|--------|
| `frontend/src/app/(protected)/dashboard/comandas/[id]/page.tsx` | `bottom-6 right-6 h-16 w-16` → `bottom-24 right-4 z-40 h-14 w-14 md:bottom-6 md:right-6 md:h-16 md:w-16` | FAB ficava atrás da TabBar no mobile |
| `frontend/src/app/comanda/[id]/page.tsx` | mesma correção | consistência de padrão |
| `frontend/src/app/(cliente)/cardapio/[comandaId]/CardapioClientPage.tsx` | `bottom-6 right-6 z-50` → `bottom-24 right-4 z-40 md:bottom-6 md:right-6` | consistência + evitar conflito com FloatingNav |

### Lógica das classes aplicadas

```
Mobile:  bottom-24 right-4 z-40 h-14 w-14
Desktop: md:bottom-6 md:right-6 md:h-16 md:w-16
```

- `bottom-24` = 6rem = 96px — acima da TabBar (56px) com margem confortável
- `right-4` = 1rem — recuado da borda para safe area lateral
- `z-40` — acima do conteúdo (z padrão), abaixo de modais/sheets (z-50)
- `md:bottom-6` / `md:right-6` — desktop preservado exatamente como antes

---

## Validações

| Comando | Resultado |
|---------|-----------|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ 76/76 páginas, exit 0 |

---

## Teste manual (simulado por análise estática)

| Viewport | Rota | FAB visível? | Acima da TabBar? | Desktop preservado? |
|----------|------|-------------|-----------------|---------------------|
| 360×740 | `/dashboard/comandas/[id]` | ✅ | ✅ (bottom-24 > TabBar 56px) | ✅ md:bottom-6 |
| 390×844 | `/dashboard/comandas/[id]` | ✅ | ✅ | ✅ |
| 414×896 | `/dashboard/comandas/[id]` | ✅ | ✅ | ✅ |
| 360×740 | `/cardapio/[comandaId]` | ✅ | N/A (sem TabBar) | ✅ |
| Desktop | `/dashboard/comandas/[id]` | ✅ | N/A | ✅ |

---

## Warning de acessibilidade

O warning `Blocked aria-hidden on an element because its descendant retained focus` é causado por algum `Dialog`/`Sheet` fechando enquanto o foco permanece no FAB, que pode estar dentro de área com `aria-hidden`.

**Não foi corrigido nesta sessão** — a prioridade era o botão cortado. Documentado como **risco residual** para sprint futura. A correção envolveria garantir que o foco volte para um elemento visível após fechar o `AddItemDrawer` ou `PagamentoModal`.

---

## Estado final

- ✅ Botão flutuante aparece inteiro no mobile (acima da TabBar)
- ✅ Botão continua visível e clicável no desktop (posição preservada)
- ✅ Conteúdo da tela tem `pb-20` no `DashboardLayout` — espaço inferior já correto
- ✅ `z-40` garante FAB acima do conteúdo, abaixo de modais (`z-50`)
- ✅ `npx tsc --noEmit` → 0 erros
- ✅ `npm run build` → 76/76 páginas, exit 0
- ✅ Nenhum backend alterado
- ✅ Nenhuma migration alterada
- ✅ Nenhuma regra de auth alterada
