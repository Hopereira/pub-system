# Relatório Micro Sprint 3.9.1 — Implementação Fluxos B e C: Cliente Retirou no Ambiente de Preparo

**Data:** 2026-06-29  
**Branch:** hotfix/garcom-realtime-mapa-dashboard  
**Status:** ✅ COMPLETO

---

## 1. Objetivo

Implementar os Fluxos B e C de retirada pelo cliente no ambiente de preparo, evoluindo minimamente o endpoint existente `PATCH /pedidos/item/:id/cliente-retirou` e o método `PedidoService.marcarComoRetiradoPeloCliente`, sem criar novos endpoints, novos statuses, nem contaminar `garcomEntregaId`, rankings, medalhas ou analytics com executores não-GARCOM.

---

## 2. Fluxos Implementados

| Fluxo | Transição | Executor | garcomEntregaId |
|-------|-----------|----------|-----------------|
| **A** (existente, intocado) | PRONTO → RETIRADO → ENTREGUE | GARCOM | ✅ gravado |
| **B** (novo) | PRONTO → DEIXADO_NO_AMBIENTE → ENTREGUE | GARCOM / COZINHEIRO / BARTENDER / ADMIN | Somente se GARCOM |
| **C** (novo) | PRONTO → ENTREGUE (direto) | COZINHEIRO / BARTENDER / ADMIN | ❌ não gravado |

---

## 3. Alterações

### 3.1 `backend/src/modulos/pedido/pedido.controller.ts`

**Motivação:** O endpoint `cliente-retirou` estava restrito a `ADMIN` e `GARCOM`. Os papéis de preparo (cozinheiro, bartender) precisam acionar o Fluxo B e C diretamente do painel operacional.

**Mudança:**
```ts
// Antes
@Roles(Cargo.ADMIN, Cargo.GARCOM)

// Depois
@Roles(Cargo.ADMIN, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
```

**Impacto em outros endpoints:** Zero — alteração cirúrgica em único decorator.

---

### 3.2 `backend/src/modulos/pedido/pedido.service.ts`

**Método:** `marcarComoRetiradoPeloCliente`

#### a) Import adicionado
```ts
import { Cargo } from '../funcionario/enums/cargo.enum';
```

#### b) Statuses aceitos — expandidos para Fluxo C
```ts
// Antes: só DEIXADO_NO_AMBIENTE
// Depois:
const statusesPermitidosClienteRetirou = [PedidoStatus.DEIXADO_NO_AMBIENTE, PedidoStatus.PRONTO];
if (!statusesPermitidosClienteRetirou.includes(item.status)) {
  throw new BadRequestException('Apenas itens com status DEIXADO_NO_AMBIENTE ou PRONTO podem ser marcados como retirados pelo cliente.');
}
```

#### c) Determinação do cargo do executor
```ts
const isGarcom = garcom.cargo === Cargo.GARCOM;
```

#### d) Verificação de posse — relaxada para não-GARCOM
```ts
// Antes: qualquer executor com deixadoPorGarcomId diferente era bloqueado
// Depois: posse só é validada para GARCOM no Fluxo B
if (isGarcom && item.status === PedidoStatus.DEIXADO_NO_AMBIENTE && item.deixadoPorGarcomId && item.deixadoPorGarcomId !== executorId) {
  throw new BadRequestException('POSSE_VIOLADA');
}
```

#### e) `garcomEntregaId` — condicional (não contamina analytics)
```ts
// Antes: item.garcomEntregaId = executorId (sempre)
// Depois:
if (isGarcom) {
  item.garcomEntregaId = executorId;
}
```

#### f) `Pedido.entreguePorId` — condicional (não contamina ranking)
```ts
if (isGarcom) {
  pedidoAtualizado.entreguePorId = executorId;
}
```

#### g) `statusAnteriorItem` — capturado antes da mutação
```ts
const statusAnteriorItem = item.status;
item.status = PedidoStatus.ENTREGUE;
```
Usado no payload WebSocket para refletir corretamente PRONTO→ENTREGUE (Fluxo C) ou DEIXADO_NO_AMBIENTE→ENTREGUE (Fluxo B).

#### h) Cache invalidation adicionada
```ts
const tenantParaInvalidar = item.tenantId || this.getTenantId();
if (tenantParaInvalidar) {
  await this.cacheInvalidationService.invalidatePattern(`pedidos:${tenantParaInvalidar}:*`);
}
```

---

### 3.3 `backend/src/modulos/pedido/pedido.service.spec.ts`

#### Correções:
- `mockFuncionario` ganhou campo `cargo: 'GARCOM'` (necessário para `garcom.cargo === Cargo.GARCOM`)
- `let cacheInvalidationService: any` declarado no describe
- `cacheInvalidationService = module.get(CacheInvalidationService)` atribuído no `beforeEach`
- Teste "não estiver DEIXADO_NO_AMBIENTE": alterado de `PRONTO` (agora aceito) para `EM_PREPARO` (ainda rejeitado)

#### Novos testes:
| Teste | Cobertura |
|-------|-----------|
| Fluxo C: PRONTO → ENTREGUE via `cliente-retirou` | Garçom confirma sem DEIXADO_NO_AMBIENTE |
| BARTENDER não contamina `garcomEntregaId` | `result.garcomEntregaId` é `undefined` para não-GARCOM |

---

### 3.4 `frontend/src/components/operacional/PedidoCard.tsx`

- Prop `onClienteRetirou?: (itemPedidoId: string) => Promise<void>` adicionada
- Estado `clienteRetirandoId` para botão `disabled` durante chamada
- Handler `handleClienteRetirouClick` com try/finally e loading state
- **Coluna PRONTO:** exibe botão "Cliente retirou" (verde outline) quando `onClienteRetirou` presente
- **Coluna DEIXADO_NO_AMBIENTE:** exibe botão "Cliente retirou" (laranja) junto ao texto existente

---

### 3.5 `frontend/src/app/(protected)/dashboard/operacional/[ambienteId]/OperacionalClientPage.tsx`

- Import de `clienteRetirouItem` adicionado ao `pedidoService`
- Handler `handleClienteRetirou` com `toast.success`/`toast.error` e `fetchDados()` após sucesso
- Prop `onClienteRetirou={handleClienteRetirou}` passada ao `PedidoCard`

---

## 4. Garantias de Não-Contaminação

| Métrica | Proteção |
|---------|----------|
| `garcomEntregaId` | Só gravado quando `isGarcom === true` |
| `Pedido.entreguePorId` | Só gravado quando `isGarcom === true` |
| Rankings / Medalhas | Consultas por `garcomEntregaId` — não afetadas |
| Analytics SLA | `garcomEntregaId` permanece null para não-GARCOM |
| Fluxo A (GARCOM tradicional) | Método `marcarComoEntregue` intocado |

---

## 5. Validações

| Verificação | Resultado |
|-------------|-----------|
| Backend build (`nest build`) | ✅ exit 0 |
| Backend tests (`jest`) | ✅ 73/73 suítes · 1516/1516 testes |
| Backend lint | ✅ 0 erros · 161 warnings pré-existentes |
| Frontend typecheck (`tsc --noEmit`) | ✅ exit 0 |
| Frontend build (`next build`) | ✅ exit 0 |

---

## 6. Arquivos Modificados

```
backend/src/modulos/pedido/pedido.controller.ts    — roles expandidos
backend/src/modulos/pedido/pedido.service.ts        — lógica Fluxo B+C + cache
backend/src/modulos/pedido/pedido.service.spec.ts   — 2 novos testes + fixes
frontend/src/components/operacional/PedidoCard.tsx  — botão "Cliente retirou"
frontend/src/app/(protected)/dashboard/operacional/[ambienteId]/OperacionalClientPage.tsx  — handler
```

---

## 7. Regras de Negócio Preservadas

- ✅ Fluxo A (GARCOM entrega direta RETIRADO→ENTREGUE) — intocado
- ✅ Nenhum novo endpoint criado
- ✅ Nenhum novo status criado
- ✅ WebSocket reutiliza eventos existentes (`item_retirado_pelo_cliente`, `status_atualizado`)
- ✅ `statusAnterior` no payload WS reflete o status real (PRONTO ou DEIXADO_NO_AMBIENTE)
- ✅ Verificação de turno ativo aplicada a todos os executores
- ✅ Verificação de posse preservada para GARCOM no Fluxo B
