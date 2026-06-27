# Auditoria de Performance - Realtime Multi-Tenant

Data: 2026-06-27

## Causa do gargalo

As telas principais ja recebiam eventos WebSocket, mas algumas ainda reagiam com refetch completo:

- `/dashboard/operacional/pedidos-prontos`: `status_atualizado` e `novo_pedido` chamavam `loadPedidos()`, que executa `/pedidos/prontos` e `/pedidos?status=RETIRADO`.
- `/dashboard/gestaopedidos` em modo supervisao: `status_atualizado` e `novo_pedido` chamavam `/pedidos`.
- `/dashboard/operacional/pedidos-prontos` tambem fazia carga duplicada no mount: `loadInitialData()` e, em seguida, `loadPedidos()` pelo efeito do filtro inicial.

Com cozinha, garcom e admin abertos, uma unica mudanca de status podia gerar multiplos GETs de listas inteiras no mesmo tenant.

## Isolamento multi-tenant

O backend ja usa room `tenant_<tenantId>` no gateway base e nos eventos de pedido:

- `novo_pedido`
- `status_atualizado`
- eventos por ambiente
- `item_retirado`
- `item_entregue`
- `item_deixado_no_ambiente`
- `item_retirado_pelo_cliente`

A correcao manteve esse modelo e adicionou filtro defensivo no frontend: evento incremental com `tenantId` diferente de `user.empresaId` e ignorado antes de alterar estado local.

## Payload incremental

Os eventos de item agora carregam dados suficientes para atualizacao local:

- `tenantId`
- `pedidoId`
- `itemPedidoId`
- `statusAnterior`
- `statusNovo`
- `pedidoStatus`
- timestamps de pronto/retirado/entregue/deixado
- garcom id/nome
- produto basico
- comanda, cliente, mesa e ponto de entrega basicos
- ambiente de retirada
- tempos operacionais

Tambem foi adicionado o evento `pedido_item_status_atualizado`, emitido na mesma room do tenant, sem remover os eventos legados.

## Antes e depois esperado

Antes:

- `PRONTO -> RETIRADO` em `/pedidos-prontos`: 1 PATCH + 2 GETs por evento recebido + possiveis GETs extras por abas abertas.
- Supervisao/admin: 1 GET `/pedidos` a cada `status_atualizado`.
- Mount de `/pedidos-prontos`: carga inicial + segunda carga redundante.

Depois:

- WebSocket aplica delta em memoria nas telas principais.
- `/pedidos-prontos` atualiza a lista usando o `Pedido` recebido em `status_atualizado`.
- Supervisao atualiza/adiciona o pedido recebido sem chamar `/pedidos`.
- Fallback de `/pedidos-prontos` fica atrasado e debounced apos acao manual; se o WebSocket chegar, o fallback e cancelado.
- Mount de `/pedidos-prontos` nao dispara a segunda carga automatica.

Meta operacional por mudanca de status:

- 1 PATCH.
- 0 GET quando o WebSocket chega normalmente.
- Ate 1 refresh logico como fallback por cliente afetado se o evento nao chegar.
- Nenhum broadcast global entre tenants.

## Arquivos alterados

- `backend/src/modulos/pedido/pedido.service.ts`
- `frontend/src/hooks/usePedidosSubscription.ts`
- `frontend/src/types/pedido-realtime.ts`
- `frontend/src/utils/pedidoRealtime.ts`
- `frontend/src/utils/__tests__/pedidoRealtime.test.ts`
- `frontend/src/app/(protected)/dashboard/gestaopedidos/SupervisaoPedidos.tsx`
- `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx`
- `frontend/src/app/(protected)/garcom/page.tsx`

## Validacao local

Executado:

- `npm --prefix backend run build`
- `npm --prefix frontend run typecheck`
- `npm --prefix frontend test -- pedidoRealtime.test.ts`
- `npm --prefix frontend run build`

Observacoes:

- O primeiro build frontend falhou por bloqueio de rede ao buscar Google Fonts via `next/font/google`.
- Reexecutado com rede liberada e o build passou.
- Permanecem apenas avisos existentes de Sentry `onRouterTransitionStart` e root do Turbopack por lockfiles multiplos.

## Risco residual

- Algumas areas antigas ainda usam sockets diretos fora do `SocketContext` (`caixa`, hooks de comanda publica/admin). Elas nao fazem parte do fluxo principal `PRONTO -> RETIRADO -> ENTREGUE`, mas devem ser migradas em uma etapa separada para padronizar reconexao e metricas.
- O evento `status_atualizado` ainda envia pedido completo por compatibilidade. A proxima etapa pode reduzir esse payload apos todas as telas consumirem `pedido_item_status_atualizado`.
