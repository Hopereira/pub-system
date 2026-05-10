# Auditoria — Realtime Pedidos (Cozinha/Garçom/Entregues)

## Data: 2026-05-10

---

## 1. Fluxo de Status

```
FEITO → EM_PREPARO → QUASE_PRONTO → PRONTO → RETIRADO → ENTREGUE
                                           ↘ DEIXADO_NO_AMBIENTE
CANCELADO (qualquer ponto)
```

- **PRONTO**: cozinha marcou via `PATCH /pedidos/item/:id/status` (updateItemStatus)
- **RETIRADO**: garçom pegou via `PATCH /pedidos/item/:id/retirar`
- **ENTREGUE**: garçom entregou via `PATCH /pedidos/item/:id/marcar-entregue`

---

## 2. Endpoints que mudam status

| Endpoint | Status alvo | Emite evento WS? |
|----------|------------|-----------------|
| `PATCH /pedidos/item/:id/status` | qualquer | ✅ `status_atualizado` |
| `PATCH /pedidos/item/:id/retirar` | RETIRADO | ✅ `status_atualizado` |
| `PATCH /pedidos/item/:id/marcar-entregue` | ENTREGUE | ✅ `status_atualizado` + `item_entregue` |
| `PATCH /pedidos/item/:id/deixar-no-ambiente` | DEIXADO_NO_AMBIENTE | ❌ só emite p/ room de comanda |

---

## 3. Eventos WebSocket emitidos hoje

| Evento | Room | Payload |
|--------|------|---------|
| `status_atualizado` | `tenant_{tenantId}` | Pedido completo |
| `status_atualizado_ambiente:{id}` | `tenant_{tenantId}` | Pedido completo |
| `status_atualizado` | `comanda_{comandaId}` | Pedido completo |
| `item_entregue` | `tenant_{tenantId}` | itemId, pedidoId, garcomNome, tempos |
| `item_entregue` | `comanda_{tenantId}_{comandaId}` | itemId, garcomNome |
| `novo_pedido` | `tenant_{tenantId}` | Pedido completo |

---

## 4. Telas e como escutam WS

| Tela | Hook | Problema |
|------|------|---------|
| `/garcom` | `useGarcomNotification` | **BUG: cria Socket.IO próprio SEM token JWT** — gateway desconecta ou não coloca no room do tenant → nunca recebe eventos |
| `/pedidos-prontos` | `usePedidosSubscription` → `SocketContext` | ✅ Correto — escuta `status_atualizado` e chama `loadPedidos()` |
| `/gestaopedidos` (MapaPedidos) | `usePedidosSubscription` → `SocketContext` | ✅ Correto — faz upsert incremental por `pedido.id` |
| `/dashboard/operacional/[ambienteId]` (cozinha) | `useAmbienteNotification` | Escuta `status_atualizado_ambiente:{id}` mas também sem token em alguns casos |

---

## 5. Bugs encontrados

### Bug 1 — CRÍTICO: /garcom não recebe eventos WS
**Causa raiz:** `useGarcomNotification` cria `io(backendUrl)` sem `auth.token`. O gateway
`BaseTenantGateway.joinTenantRoom()` lê o token para extrair tenantId; sem token, o cliente
não entra no `room tenant_{tenantId}` e não recebe nenhum evento.

**Resultado:** Eventos `status_atualizado` nunca chegam → tela não atualiza → precisa F5.

### Bug 2 — `garcomEntrega` null no payload do evento ENTREGUE
**Causa raiz:** Em `marcarComoEntregue()`, o pedido é recarregado para o evento WS com relações
que NÃO incluem `garcomEntrega` nos itens. Itens chegam com `garcomEntregaId` preenchido mas
a relação `garcomEntrega` é null → frontend mostra "Não informado".

### Bug 3 — Duplo clique no botão Entregar
**Causa raiz:** `PedidoProntoCard` não desabilita o botão durante o processo de 2 passos
(retirar → entregar). Dois cliques rápidos chamam `marcarComoEntregue` duas vezes.

### Bug 4 — `criadoPor`/`entreguePor` nunca carregados
**Causa raiz:** A query `findAll()` inclui `garcomEntrega` e `retiradoPorGarcom` nos itens
mas NÃO carrega `pedido.criadoPor` nem `pedido.entreguePor` nas relações do pedido pai.

### Bug 5 — Página /garcom usa `getPedidos()` ao invés de `getPedidosProntos()`
**Causa raiz:** `carregarDados()` chama `getPedidos()` (todos os status) e filtra no frontend.
Isso retorna muito dado desnecessário e é inconsistente com a tela `/pedidos-prontos`.

---

## 6. Onde ocorre duplicação

- `MapaPedidos` está correto — usa `upsert por id`
- `/garcom` nunca recebe WS então não duplica (mas também não atualiza)
- `/pedidos-prontos` chama `loadPedidos()` no evento WS (reload total, sem duplicação)

---

## 7. Campos faltantes no payload

- `pedido.criadoPor` (quem criou o pedido — garçom responsável)
- `pedido.entreguePor` (quem entregou o pedido inteiro)
- `item.garcomEntrega` (relação, não apenas ID) no evento WS de ENTREGUE

---

## 8. Tenant isolation

✅ Gateway emite apenas para `tenant_{tenantId}` — correto
✅ `findProntos` usa `createQueryBuilder` do `BaseTenantRepository` — correto
⚠️ `useGarcomNotification` sem token não entra no room do tenant — a corrigir
