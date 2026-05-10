# Auditoria Final — Realtime Garçom + Cozinha

**Data:** 2026-05-10  
**Status:** ✅ Corrigido

---

## 1. Comparação de Payloads: Gestão de Pedidos vs /garcom

### Gestão de Pedidos (`MapaPedidos.tsx`)
- **Endpoint:** `GET /pedidos` via `getPedidos()` (sem filtro = todos os status)
- **Service:** `findAll()` com `leftJoinAndSelect` em todas as relações
- **Campos usados no card:**
  - `item.garcomEntrega?.nome` — garçom que entregou (nível do item)
  - `item.retiradoPorGarcom?.nome` — garçom que retirou
  - `item.tempoEntregaMinutos`, `item.tempoPreparoMinutos`
  - `pedido.comanda.mesa.numero`, `pedido.comanda.cliente.nome`

### /garcom (`garcom/page.tsx`) — ANTES do fix
- **Endpoint prontos:** `GET /pedidos/prontos` via `getPedidosProntos()` → `findProntos()`
  - Retorna formato `PedidoPronto[]` (sem `criadoPor`, sem `garcomEntrega`)
- **Endpoint entregues:** `GET /pedidos?status=ENTREGUE` via `getPedidos({ status: ENTREGUE })`
  - Retornava `Pedido[]` mas **`entreguePor` não estava no JOIN do select**

### Campos faltantes (ANTES do fix)

| Campo | Gestão | /garcom (antes) | /garcom (depois) |
|-------|--------|-----------------|------------------|
| `item.garcomEntrega` | ✅ | ✅ join, ❌ select parcial | ✅ |
| `pedido.entreguePor` | N/A | ❌ sem join | ✅ join + select |
| `item.tempoEntregaFinalMinutos` | ✅ | ❌ sem select | ✅ |
| `item.tempoReacaoMinutos` | ✅ | ❌ sem select | ✅ |
| `item.tempoPreparoMinutos` | ✅ | ❌ sem select | ✅ |

---

## 2. Root Causes Identificados

### Bug A — "Entregue por: Não registrado"
**Causa:** `findAll()` não incluía `pedido.entreguePor` no `leftJoinAndSelect` nem no `.select([])`.  
**Fix:** Adicionado `leftJoinAndSelect('pedido.entreguePor', 'entreguePor')` + `'entreguePor.id'`, `'entreguePor.nome'` no select.

### Bug B — "Tempo: N/A"
**Causa:** O select de `itemPedido` omitia `tempoEntregaFinalMinutos`, `tempoReacaoMinutos` e `tempoPreparoMinutos`. O `getTempoEntrega()` local usava função `formatarTempoEntrega` que retornava `'N/A'` em vez de `'Não registrado'`.  
**Fix:** Adicionados os campos no select. Helper substituído por `getTempoEntregaLabel()` do normalizador central.

### Bug C — Cozinha não remove pedido entregue sem F5
**Causa:** `OperacionalClientPage.tsx` linha 118 chamava `fetchDados()` após receber `item_entregue`. Esse re-fetch retornava os dados do banco **antes da transação confirmar** (race condition), sobrescrevendo o estado otimista que já havia removido o pedido.  
**Fix:** Removido o `fetchDados()` do handler. O estado otimista via `setPedidos` com `itens: []` já é suficiente para remover o card.

### Bug D — Helpers locais divergentes
**Causa:** `/garcom/page.tsx` tinha helpers `getGarcomEntrega`, `getTempoEntrega`, `formatarTempoEntrega` com lógica diferente da Gestão de Pedidos.  
**Fix:** Criado `frontend/src/utils/normalizePedidoOperacional.ts` como fonte da verdade.

---

## 3. Eventos WebSocket por tela

| Evento | Emitido por | Consumido por | Room |
|--------|-------------|---------------|------|
| `status_atualizado` | `emitStatusAtualizado()` | /garcom, Gestão, pedidos-prontos | `tenant_{id}` |
| `status_atualizado_ambiente:{id}` | `emitStatusAtualizado()` | cozinha (`useAmbienteNotification`) | `tenant_{id}` |
| `item_entregue` | `marcarComoEntregue()` | cozinha (`useAmbienteNotification`) | `tenant_{id}` |
| `novo_pedido` | `emitNovoPedido()` | /garcom, Gestão | `tenant_{id}` |
| `novo_pedido_ambiente:{id}` | gateway | cozinha | `tenant_{id}` |

---

## 4. Fluxo corrigido: garçom entrega → cozinha remove

```
Garçom clica "Entregar"
  → PATCH /pedidos/item/:id/marcar-entregue
  → backend: salva ENTREGUE, emite item_entregue + status_atualizado
  → cozinha recebe item_entregue via useAmbienteNotification
  → handleItemEntregue: setPedidos com { id: pedidoId, itens: [] }
  → useEffect novoPedidoRecebido: itens: [] → temItensVisiveis = false → remove
  → card some sem F5 ✅
  → /garcom recebe status_atualizado via usePedidosSubscription
  → temItensEntregues = true → move prontos→entregues ✅
```

---

## 5. Normalizador Central

**Arquivo:** `frontend/src/utils/normalizePedidoOperacional.ts`

Funções exportadas:

| Função | Retorna |
|--------|---------|
| `getGarcomEntregaLabel(pedido)` | Nome de quem entregou (prioridade: item.garcomEntrega > entreguePor > criadoPor) |
| `getGarcomCriouLabel(pedido)` | Nome de quem criou o pedido |
| `getTempoEntregaLabel(pedido)` | Tempo formatado ("5 min", "1h 12min", "Não registrado") |
| `getMesaLabel(pedido)` | "Mesa 5", "Balcão", ou nome do ponto de entrega |
| `getClienteLabel(pedido)` | Nome do cliente ou "Cliente Avulso" |
| `getItensResumo(pedido, max?)` | "2x Burger, 1x Suco +2" |
| `getHorarioEntregaLabel(pedido)` | "14:30" ou null |
| `temItensProntos(pedido)` | boolean |
| `temItensEntregues(pedido)` | boolean |
| `dedupePedidos(lista)` | lista sem duplicatas por id |
| `upsertPedido(lista, pedido)` | upsert por id |
| `removePedido(lista, id)` | remove por id |

**Regra:** qualquer nova tela deve importar dessas funções. Nunca reimplementar localmente.

---

## 6. Arquivos modificados

| Arquivo | O que mudou |
|---------|-------------|
| `backend/src/modulos/pedido/pedido.service.ts` | `findAll`: join + select `entreguePor`, `tempoEntregaFinalMinutos`, `tempoReacaoMinutos`, `tempoPreparoMinutos`; `marcarComoEntregue`: `entreguePor` nas relações do WS |
| `frontend/src/utils/normalizePedidoOperacional.ts` | **NOVO** — normalizador central |
| `frontend/src/app/(protected)/garcom/page.tsx` | Usa normalizador; dedupe na carga; remove helpers locais |
| `frontend/src/app/(protected)/dashboard/operacional/[ambienteId]/OperacionalClientPage.tsx` | Remove `fetchDados()` do handler `item_entregue` (race condition) |

---

## 7. Checklist de validação manual

- [ ] Garçom entrega → /garcom mostra "Entregue por: {nome correto}"
- [ ] Garçom entrega → /garcom mostra "Tempo: {X min}" (não "N/A")
- [ ] Garçom entrega → cozinha remove card sem F5
- [ ] Gestão de Pedidos continua funcionando normalmente
- [ ] Sem duplicatas na lista de entregues
- [ ] Multi-tenant: garçom do tenant B não vê dados do tenant A
- [ ] tsc: 0 erros | testes: todos passando
