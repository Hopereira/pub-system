> ⚠️ **Documento histórico — arquivado em 2026-05-24.**  
> Preservado para rastreabilidade. Consulte `docs/current/TROUBLESHOOTING.md` para problemas atuais de WebSocket.

# Realtime Pedidos — Garçom / Cozinha / Entregues

## ⚠️ LEIA ANTES DE CRIAR QUALQUER CONEXÃO WEBSOCKET

> **Regra absoluta do projeto:**
> Todo código frontend que precisa de eventos WebSocket **DEVE** usar o `SocketContext`
> via `useSocket()` ou um hook derivado (`usePedidosSubscription`, `useAmbienteNotification`, etc).
> **Nunca** instanciar `io(url)` diretamente em páginas ou hooks de negócio.
> Ver seção [Padrão correto](#padrão-correto--o-único-aceito) abaixo.

---

## 1. Root Cause

### Problema principal
A página `/garcom` usava o hook `useGarcomNotification`, que criava uma conexão
Socket.IO **sem token JWT**:

```ts
// ❌ ERRADO — useGarcomNotification.ts (forma antiga, removida)
const socket = io(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000');
// sem `auth: { token }` → backend desconecta ou não coloca no room do tenant
```

O `BaseTenantGateway.joinTenantRoom()` no backend extrai o `tenantId` do JWT para
associar o cliente ao room `tenant_{tenantId}`. Sem o token, o cliente:
- é desconectado pelo backend (modo strict), **ou**
- fica em nenhum room e **nunca recebe eventos**.

**Resultado:** Eventos `status_atualizado` e `novo_pedido` chegavam ao backend,
eram emitidos corretamente para `tenant_{id}`, mas **zero clientes na página `/garcom`
recebiam** — tela travada, nunca atualizava sem F5.

### Problemas secundários descobertos na mesma auditoria

| # | Sintoma | Causa |
|---|---------|-------|
| 2 | `garcomEntrega` e `criadoPor` `null` no card de entregue | Relações não carregadas no pedido recarregado para WS |
| 3 | Duplo clique entregava item duas vezes | Sem proteção no botão durante a requisição |
| 4 | Nome do garçom criador não aparecia | `criadoPor` ausente no `findAll` query |
| 5 | `/garcom` fazia `getPedidos()` (todos) ao invés de `getPedidosProntos()` | Overhead + inconsistência com `/pedidos-prontos` |
| 6 | Dois eventos em < 3s perdiam o segundo | Race condition no `usePedidosSubscription` |

---

## 2. Eventos WebSocket envolvidos

### Emitidos pelo backend (`pedidos.gateway.ts`)

| Evento | Room | Quando |
|--------|------|--------|
| `novo_pedido` | `tenant_{tenantId}` | Pedido criado (cliente ou garçom) |
| `status_atualizado` | `tenant_{tenantId}` | Qualquer mudança de status de item |
| `status_atualizado_ambiente:{id}` | `tenant_{tenantId}` | Idem, por ambiente |
| `status_atualizado` | `comanda_{comandaId}` | Para clientes públicos (sem JWT) |
| `item_retirado` | `tenant_{tenantId}` | PRONTO → RETIRADO |
| `item_entregue` | `tenant_{tenantId}` | RETIRADO → ENTREGUE |

### Consumidos pelo frontend

| Hook | Escuta | Usado em |
|------|--------|----------|
| `usePedidosSubscription` | `novo_pedido`, `status_atualizado` | `/garcom`, `/pedidos-prontos`, `MapaPedidos` |
| `useAmbienteNotification` | `novo_pedido_ambiente:{id}`, `status_atualizado_ambiente:{id}` | `/operacional/[ambienteId]` (cozinha) |
| `useComandaSubscription` | `status_atualizado` (room comanda) | Portal do cliente (público, sem JWT) |

---

## 3. Hooks — o que foi substituído e por quê

### `useGarcomNotification` → **REMOVIDO**

```ts
// ❌ Padrão antigo — NÃO USE
// frontend/src/hooks/useGarcomNotification.ts
import { io } from 'socket.io-client';

export const useGarcomNotification = ({ onNovoPedidoPronto, onItemEntregue }) => {
  useEffect(() => {
    const socket = io(backendUrl); // ← SEM auth.token
    socket.on('status_atualizado', handler);
    return () => socket.disconnect();
  }, []);
};
```

**Por que falha:** O gateway lê `client.handshake.auth.token` para extrair o `tenantId`
e chamar `client.join('tenant_' + tenantId)`. Sem token = sem room = sem eventos.

### `usePedidosSubscription` — PADRÃO CORRETO

```ts
// ✅ Padrão correto
import { useSocket } from '@/context/SocketContext';

export const usePedidosSubscription = () => {
  const { isConnected, subscribe, unsubscribe } = useSocket(); // ← autenticado
  // ...
};
```

O `SocketContext` cria **uma única conexão** com `auth: { token }` no handshake,
garante reconexão com token atualizado, e compartilha essa conexão via Context API.

---

## 4. Padrão correto — o único aceito

### ✅ Para páginas autenticadas (ADMIN, GARCOM, COZINHEIRO, etc.)

```ts
// Sempre use o hook derivado existente ou crie um novo baseado em useSocket()
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';

const { novoPedido, pedidoAtualizado, isConnected } = usePedidosSubscription();
```

```ts
// Ou diretamente via useSocket() se precisar de eventos específicos
import { useSocket } from '@/context/SocketContext';

const { subscribe, unsubscribe, isConnected } = useSocket();

useEffect(() => {
  subscribe('meu_evento', handler);
  return () => unsubscribe('meu_evento', handler);
}, [subscribe, unsubscribe, handler]);
```

### ✅ Para páginas públicas (portal do cliente, sem JWT)

```ts
// useComandaSubscription cria seu próprio io() público — único caso permitido
// porque o cliente público não tem JWT
import { useComandaSubscription } from '@/hooks/useComandaSubscription';
```

### ❌ Nunca faça isso em páginas/hooks de negócio

```ts
// ❌ PROIBIDO em qualquer página ou hook que não seja useComandaSubscription
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000');           // sem token
const socket = io(url, { auth: {} });                // token vazio
const socket = io(url, { auth: { token: null } });   // token null
```

---

## 5. Queries ajustadas no backend

### `findAll()` — `pedido.service.ts`

```ts
// Adicionados:
.leftJoinAndSelect('pedido.criadoPor', 'criadoPor')
// ...
.select([
  // ...existentes...
  'itemPedido.retiradoEm',     // ← novo
  'criadoPor.id',              // ← novo
  'criadoPor.nome',            // ← novo
])
```

### `marcarComoEntregue()` — relações do pedido recarregado para WS

```ts
// Antes — faltava criadoPor e retiradoPorGarcom
relations: ['comanda', 'itens', 'itens.produto', 'itens.garcomEntrega']

// Depois — payload WS completo
const relacoes = [
  'comanda', 'comanda.mesa', 'comanda.cliente', 'comanda.pontoEntrega',
  'criadoPor',                  // ← quem fez o pedido
  'itens', 'itens.produto', 'itens.produto.ambiente',
  'itens.garcomEntrega',        // ← quem entregou (relação, não só id)
  'itens.retiradoPorGarcom',    // ← quem retirou
];
```

Idem para `retirarItem()`.

---

## 6. Anti-duplicação — regras implementadas

### `/garcom/page.tsx`

```ts
// Upsert: substitui pedido existente pelo id, adiciona se não existir
function upsertPedido(lista: Pedido[], pedido: Pedido): Pedido[] {
  const idx = lista.findIndex(p => p.id === pedido.id);
  if (idx >= 0) {
    const next = [...lista];
    next[idx] = pedido;
    return next;
  }
  return [pedido, ...lista];
}

// Remove por id — nunca filtra por status (evita estado stale)
function removePedido(lista: Pedido[], pedidoId: string): Pedido[] {
  return lista.filter(p => p.id !== pedidoId);
}

// Lógica de roteamento entre listas no useEffect
if (temItensEntregues(pedidoAtualizado)) {
  setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
  setPedidosEntregues(prev => upsertPedido(prev, pedidoAtualizado).slice(0, 5));
} else if (temItensProntos(pedidoAtualizado)) {
  setPedidosProntos(prev => upsertPedido(prev, pedidoAtualizado));
} else {
  // cancelado / status intermediário
  setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
}
```

### `/pedidos-prontos/page.tsx`

```ts
// Anti-duplo-clique: botão desabilitado enquanto item está sendo entregue
const [entregandoIds, setEntregandoIds] = useState<Set<string>>(new Set());

const handleMarcarEntregue = async (itemId: string) => {
  if (entregandoIds.has(itemId)) return;           // guard
  setEntregandoIds(prev => new Set(prev).add(itemId));
  try {
    await retirarItem(itemId, user.id);
    await marcarComoEntregue(itemId, user.id);
    // Remove otimisticamente — WS confirma depois
    setPedidos(prev => prev.filter(p => !p.itens.some(i => i.id === itemId)));
  } catch {
    loadPedidos(); // só recarrega em erro
  } finally {
    setEntregandoIds(prev => { const n = new Set(prev); n.delete(itemId); return n; });
  }
};
```

### `usePedidosSubscription` — anti-race condition

```ts
// Envolve com timestamp para forçar re-render mesmo com mesmo pedidoId em < 3s
interface PedidoEvento { pedido: Pedido; ts: number; }

const handlePedidoAtualizado = useCallback((pedido: Pedido) => {
  setAtualizadoEvento({ pedido, ts: Date.now() }); // ts muda a cada evento
}, []);

return {
  pedidoAtualizado: atualizadoEvento?.pedido ?? null,
  // ...
};
```

---

## 7. Testes manuais

### Cenário 1 — Pedido pronto aparece sem F5 (valida Bug 1)
1. Logar como **GARCOM** no tenant A → abrir `/garcom`
2. Verificar badge **"Ao vivo"** verde no header
3. Logar como **COZINHEIRO** no tenant A → marcar item como `PRONTO`
4. ✅ Card aparece em "Pedidos Prontos" **sem F5**
5. Logar como GARCOM no **tenant B** → confirmar que **NÃO** aparece nada (isolamento)

### Cenário 2 — Entrega remove card sem F5 (valida Bug 1 + Bug 3)
1. Abrir `/dashboard/operacional/pedidos-prontos` como GARCOM
2. Clicar botão ✓ (entregar) em um item
3. ✅ Botão desabilita imediatamente (anti-duplo-clique)
4. ✅ Card some da lista **sem F5**
5. Voltar para `/garcom` → card aparece em "Pedidos Entregues" com garçom + tempo

### Cenário 3 — Dados completos no card de entregue (valida Bugs 2 e 4)
Card de entregue deve exibir:
- ✅ Mesa ou Ponto de Entrega
- ✅ Nome do cliente (ou "Cliente Avulso")
- ✅ Garçom que criou o pedido (`criadoPor.nome`)
- ✅ Garçom que entregou (`garcomEntrega.nome`)
- ✅ Itens com quantidade (`2x Hamburguer`)
- ✅ Tempo de entrega calculado (`12 min`)
- ✅ Horário da entrega (`Entregue às 14:32`)

### Cenário 4 — Duplo clique não duplica entrega (valida Bug 3)
1. Clicar rapidamente duas vezes no botão ✓
2. ✅ Segunda chamada ignorada (botão já `disabled`)
3. ✅ Backend recebe apenas uma requisição

### Cenário 5 — MapaPedidos (ADMIN) continua correto
1. Abrir `/dashboard/gestaopedidos` como ADMIN
2. Cozinha marca item como PRONTO
3. ✅ Card atualiza no mapa sem F5 (já usava upsert por id)
4. Garçom entrega
5. ✅ Status muda para ENTREGUE no mapa sem F5

### Cenário 6 — Multi-garçom, mesmo tenant
1. Dois garçons logados no mesmo tenant
2. Garçom A entrega item
3. ✅ Garçom B vê o card sumir da lista de prontos em tempo real

---

## 8. Checklist para PR/Code Review

Antes de aprovar qualquer PR que toque em WebSocket, verifique:

- [ ] Nenhum `io(url)` novo fora de `SocketContext.tsx` ou `useComandaSubscription.ts`
- [ ] Novos hooks que precisam de WS usam `useSocket()` de `@/context/SocketContext`
- [ ] Eventos novos no backend emitem para `tenant_{tenantId}` (nunca broadcast global)
- [ ] Relações do pedido recarregado para WS incluem `criadoPor`, `itens.garcomEntrega`, `itens.retiradoPorGarcom`
- [ ] Listas de pedidos no frontend usam `upsertPedido` / `removePedido` (não `loadPedidos()` no event handler)
- [ ] Botões de ação têm proteção contra duplo clique (`disabled` durante requisição)
- [ ] Badge "Ao vivo" / "Desconectado" visível nas páginas operacionais

---

## 9. Arquivos de referência

| Arquivo | Papel |
|---------|-------|
| `frontend/src/context/SocketContext.tsx` | **Fonte da verdade** — única conexão WS autenticada |
| `frontend/src/hooks/usePedidosSubscription.ts` | Hook base para páginas de pedidos |
| `frontend/src/hooks/useAmbienteNotification.ts` | Hook para cozinha (por ambiente) |
| `frontend/src/hooks/useComandaSubscription.ts` | Único hook que pode criar `io()` próprio (cliente público) |
| `backend/src/common/tenant/gateways/base-tenant.gateway.ts` | Lógica de joinTenantRoom com JWT |
| `backend/src/modulos/pedido/pedidos.gateway.ts` | Métodos de emissão isolados por tenant |
