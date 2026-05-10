# Auditoria Frontend — Fase 15

## Páginas criadas

| Página | Rota | Guards | Status |
|--------|------|--------|--------|
| Slug | `/dashboard/admin/configuracoes/slug` | (protected) layout | ✅ |
| Backup | `/dashboard/admin/configuracoes/backup` | (protected) layout | ✅ |
| Mídias | `/dashboard/admin/configuracoes/midias` | (protected) layout | ✅ |

Todas dentro do route group `(protected)` — herdam o middleware de autenticação do layout pai.

## Sidebar

- 3 links adicionados: `Slug e URL Pública`, `Backup / Exportação`, `Mídias e Fotos`
- Todos com `roles: ['ADMIN']` — invisíveis para outros cargos
- Ícones: `Link2`, `Download`, `ImageIcon` (Lucide) — importados corretamente
- Links existentes não foram alterados ou removidos ✅

## Permissões no frontend

O sidebar usa `user.cargo === 'ADMIN'` para mostrar/ocultar links. Mesmo que um usuário não-ADMIN acesse a URL diretamente, o backend recusa com 403 (guards JWT + RolesGuard).

## Análise de estado e UX

### Página Slug

| Ponto | Avaliação |
|-------|-----------|
| Loading state | ✅ Spinner durante carregamento |
| Error 404 (empresa não cadastrada) | ✅ Mensagem específica após fix de auditoria |
| Error genérico | ✅ toast.error fallback |
| Double-confirm antes de alterar | ✅ Implementado |
| Preview da nova URL | ✅ Mostrado em tempo real |
| Botão desabilitado se slug não mudou | ✅ `watchedSlug === info?.slug` |
| Sanitização de input | ✅ `.toLowerCase().replace(/\s+/g, '-')` no onChange |

### Página Backup

| Ponto | Avaliação |
|-------|-----------|
| Loading por botão | ✅ Estado individual por tipo |
| Botões desabilitados durante export | ✅ `disabled={loadingType !== null}` |
| Download automático | ✅ `URL.createObjectURL + a.click()` |
| Revoke URL após download | ✅ `URL.revokeObjectURL(url)` — sem memory leak |
| Erro no export | ✅ toast.error |
| Aviso de segurança | ✅ Alert com lista do que não é exportado |

### Página Mídias

| Ponto | Avaliação |
|-------|-----------|
| Loading inicial | ✅ Spinner centralizado |
| Botão Atualizar | ✅ Com animação spin durante reload |
| Filtros (Todos/Órfãos/Em uso) | ✅ Estado local, sem re-fetch |
| Empty state | ✅ Mensagem contextual por filtro |
| Alerta de órfãos | ✅ Aparece só quando `orphans.length > 0` |
| Preview de imagem | ✅ `next/image` com `unoptimized` (URL externa GCS) |
| Imagem quebrada | ✅ `onError` oculta o `<img>` |
| Botão "Em uso" desabilitado | ✅ `canDelete=false` desabilita o botão |
| AlertDialog antes de deletar | ✅ Confirmação em dois passos |
| Feedback de deleção | ✅ toast.success + remove item da lista localmente |
| Erro de deleção | ✅ toast.error com mensagem do backend |

## Memory leaks

- `URL.createObjectURL` em backup: revogado após download ✅
- `useCallback` em `loadMedia`: dependencies corretas `[]` ✅
- Sem subscriptions/intervals/eventListeners sem cleanup ✅
- Sem `useEffect` com closure stale ✅

## Componentes duplicados

- `MediaCard` é interno à página de mídias — não duplica componentes existentes ✅
- Nenhum componente de upload criado (reaproveitamento do fluxo existente) ✅
- `tenantSettingsService.ts` é novo serviço específico, não duplica `empresaService.ts` ✅

## Hydration issues (Next.js SSR)

Todas as 3 páginas usam `'use client'` explícito. Nenhuma usa `window`, `document` ou APIs do browser em render inicial (apenas em callbacks/effects). **Sem risco de hydration mismatch** ✅

## Imports quebrados

Verificado com `tsc --noEmit` — 0 erros ✅

## Race conditions frontend

### Página Mídias — delete durante reload

Se usuário clica "Atualizar" e "Remover" simultaneamente:
- Ambos são independentes
- Delete retorna 200 e remove item da lista local
- Reload atualiza a lista completa

**Sem race condition crítica** — React state updates são síncronos por evento. ✅

## Acessibilidade

- AlertDialog usa Radix UI — acessível por teclado ✅
- Botões têm texto descritivo ✅
- Loading states comunicam estado ao usuário ✅
