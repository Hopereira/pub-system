> ⚠️ **Documento histórico — arquivado em 2026-05-24.**  
> Fix aplicado em 2026-05-10. Preservado para rastreabilidade.

# Fix — Realtime Pedidos (Cozinha/Garçom/Entregues)

## Data: 2026-05-10

---

## Bugs corrigidos

### Bug 1 — CRÍTICO: `/garcom` nunca recebia eventos WebSocket
**Causa raiz:** `useGarcomNotification` criava `io(backendUrl)` sem `auth.token` no handshake.
O `BaseTenantGateway.joinTenantRoom()` extrai o `tenantId` do JWT para colocar o cliente no
room `tenant_{tenantId}`. Sem o token, o cliente ficava desconectado (ou num room sem tenant)
e nunca recebia eventos `status_atualizado`.

**Fix:** Substituído `useGarcomNotification` pelo `usePedidosSubscription` (que usa o
`SocketContext` autenticado) na página `/garcom/page.tsx`.

Adicionado upsert/remove incremental por `pedido.id` nas listas de `pedidosProntos` e
`pedidosEntregues`, sem nenhum `loadPedidos()` desnecessário:

```ts
// Move pedido entre listas sem F5
if (temItensEntregues(pedidoAtualizado)) {
  setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
  setPedidosEntregues(prev => upsertPedido(prev, pedidoAtualizado).slice(0, 5));
} else if (temItensProntos(pedidoAtualizado)) {
  setPedidosProntos(prev => upsertPedido(prev, pedidoAtualizado));
} else {
  setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
}
```

---

### Bug 2 — `garcomEntrega` null no payload do evento WS de entrega
**Causa raiz:** `marcarComoEntregue()` e `retirarItem()` recarregavam o pedido para o evento
WS sem incluir `criadoPor` nem `itens.retiradoPorGarcom` nas relações.

**Fix:** Em `pedido.service.ts`, as relações do pedido recarregado nos dois métodos agora
incluem `criadoPor`, `itens.garcomEntrega` e `itens.retiradoPorGarcom`.

---

### Bug 3 — Duplo clique no botão "Entregar"
**Causa raiz:** Nenhuma proteção contra duplo clique no `PedidoProntoCard`.

**Fix:**
- Estado `entregandoIds: Set<string>` adicionado à `PedidosProntosPage`.
- Passado como prop ao `PedidoProntoCard` → botão `disabled` enquanto o item está sendo entregue.
- Remoção otimista do card após sucesso (WS confirma depois).
- `loadPedidos()` chamado apenas em caso de erro.

---

### Bug 4 — `criadoPor` nunca carregado no `findAll`
**Causa raiz:** Query `findAll()` em `pedido.service.ts` não incluía `criadoPor`
(garçom que criou o pedido) nem `itemPedido.retiradoEm` nas colunas selecionadas.

**Fix:** Adicionados à query:
```ts
.leftJoinAndSelect('pedido.criadoPor', 'criadoPor')
// ...
'itemPedido.retiradoEm',
'criadoPor.id',
'criadoPor.nome',
```

---

### Bug 5 — Página `/garcom` usava `getPedidos()` ao invés de `getPedidosProntos()`
**Causa raiz:** `carregarDados()` buscava todos os pedidos e filtrava no frontend.

**Fix:** Usa `getPedidosProntos()` para a lista de prontos e
`getPedidos({ status: ENTREGUE })` para os últimos entregues.

---

### Bug 6 — Race condition em `usePedidosSubscription`
**Causa raiz:** Dois eventos chegando em < 3s podiam não acionar o `useEffect` dos consumers
se o estado já fosse não-nulo.

**Fix:** Estado interno mudou para `{ pedido, ts: Date.now() }` — o `ts` garante que objetos
com a mesma referência de pedido ainda mudam o estado e acionam `useEffect`.

---

## Fluxo corrigido — antes vs depois

### Antes
```
Cozinha marca PRONTO
  → backend emite status_atualizado (tenant room) ✅
  → garcom/page.tsx (socket sem token, fora do room) ❌ NÃO RECEBE
  → pedidos-prontos/page.tsx (SocketContext) ✅ recebe, loadPedidos() ← reload full
```

### Depois
```
Cozinha marca PRONTO
  → backend emite status_atualizado (tenant room) ✅
  → garcom/page.tsx (SocketContext autenticado) ✅ recebe
      → upsertPedido(pedidosProntos, evento) — sem reload
  → pedidos-prontos/page.tsx ✅ recebe
      → loadPedidos() apenas se não virar do WS
```

```
Garçom clica Entregar
  → PATCH retirar → PATCH marcar-entregue ✅
  → backend emite status_atualizado (tenantRoom) ✅
    payload inclui: criadoPor, itens.garcomEntrega, itens.retiradoPorGarcom ✅
  → garcom/page.tsx: removePedido(prontos) + upsertPedido(entregues) ✅
  → pedidos-prontos/page.tsx: remove otimisticamente, WS confirma ✅
  → MapaPedidos: upsert por id (já estava correto) ✅
  → botão desabilitado durante entrega (anti-duplo-clique) ✅
```

---

## Arquivos modificados

### Backend
| Arquivo | Mudança |
|---------|---------|
| `pedido.service.ts` | `findAll`: +`criadoPor`, +`retiradoEm` na query |
| `pedido.service.ts` | `retirarItem`: relações WS incluem `criadoPor` |
| `pedido.service.ts` | `marcarComoEntregue`: relações WS incluem `criadoPor` + `retiradoPorGarcom` |

### Frontend
| Arquivo | Mudança |
|---------|---------|
| `garcom/page.tsx` | Remove `useGarcomNotification`, usa `usePedidosSubscription`; upsert/remove incremental; helpers completos de tempo/garçom |
| `hooks/usePedidosSubscription.ts` | Usa `{pedido, ts}` para evitar race condition com eventos rápidos |
| `pedidos-prontos/page.tsx` | `entregandoIds` anti-duplo-clique; remoção otimista; `loadPedidos()` só em erro |
| `components/pedidos/PedidoProntoCard.tsx` | Prop `entregandoIds`; botão `disabled` durante entrega |

---

## Anti-duplicação — regras implementadas

1. **upsert por `pedido.id`**: se o pedido já existe na lista, substitui (não adiciona).
2. **`removePedido` antes do upsert na lista de entregues**: garante que não fica em duas listas.
3. **remoção otimista** no botão entregar: remove imediatamente do card, sem esperar WS.
4. **`entregandoIds`**: bloqueia segunda chamada enquanto a primeira está em andamento.

---

## Testes pós-fix

### Validação manual (multi-tenant, multi-garçom)

**Cenário 1 — Pedido pronto aparece em tempo real:**
1. Logar como GARCOM no tenant A → acessar `/garcom`
2. Logar como COZINHEIRO no tenant A → marcar item como PRONTO
3. Verificar: card aparece em "Pedidos Prontos" **sem F5** ✅
4. Badge "Ao vivo" verde visível no header ✅

**Cenário 2 — Entrega remove card em tempo real:**
1. No `/garcom`, clicar "Pedidos Prontos" → vai para `/pedidos-prontos`
2. Clicar botão ✓ em um item → botão desabilita imediatamente ✅
3. Card some da lista **sem F5** ✅
4. Voltar a `/garcom` → card aparece em "Pedidos Entregues" com garçom + tempo ✅

**Cenário 3 — Isolamento multi-tenant:**
1. Garçom tenant A entrega item → tenant B NÃO vê o evento ✅
2. Cozinha tenant B marca PRONTO → garçom tenant A NÃO vê ✅

**Cenário 4 — Dados completos no card:**
- Mesa / Ponto de entrega ✅
- Cliente ✅
- Garçom que criou (criadoPor) ✅
- Garçom que entregou (garcomEntrega) ✅
- Itens com quantidade + nome ✅
- Tempo de entrega calculado ✅

### Testes automatizados
- Backend: 407/407 passando ✅
- Frontend: tsc 0 erros ✅
- Backend: tsc 0 erros ✅
