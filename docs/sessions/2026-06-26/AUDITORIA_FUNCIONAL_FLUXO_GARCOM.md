# Auditoria Funcional e Correção do Fluxo Operacional do Garçom

**Data:** 2026-06-26  
**Escopo:** fluxo operacional real do garçom (criar pedido → cozinha → pronto → retirada → entrega → cliente não encontrado → analytics/medalhas).  
**Base:** leitura direta do código-fonte. Sem inferências.

---

## 1. Resumo Executivo

O fluxo operacional do garçom está implementado, mas possui falhas de consistência entre camadas e um bug concreto no endpoint `PATCH /pedidos/item/:id/retirar` que retorna **HTTP 400** em operação normal. A causa raiz é uma combinação de:

1. **Atualização atômica em `retirarItem` pode retornar 0 linhas afetadas** quando o item já foi retirado por outro garçom ou quando o estado está inconsistente; o frontend não trata essa mensagem de erro específica.
2. **O frontend `/dashboard/operacional/pedidos-prontos` primeiro retira e depois entrega em duas chamadas.** Se a primeira retirada falha com a mensagem `"Item não está disponível para retirada..."`, o fluxo quebra em vez de seguir para entrega.
3. **Falta de idempotência:** `retirarItem` e `marcarComoEntregue` não são idempotentes para o mesmo garçom.
4. **Campos de pedido (`entreguePor`, `entregueEm`, `tempoTotalMinutos`) nunca são populados** pelo fluxo de entrega, apesar de existirem na entidade e nos tipos do frontend.
5. **Analytics e medalhas usam `retiradoEm` como proxy de entrega**, distorcendo KPIs.
6. **Máquina de estados ausente:** `updateItemStatus` permite transições inválidas (ex: `PRONTO → ENTREGUE` sem `RETIRADO`).

---

## 2. Fluxo Encontrado vs. Fluxo Esperado

### 2.1 Cenário 1 — Entrega normal

| Passo | Onde está implementado | Problema encontrado |
|---|---|---|
| Garçom cria/identifica cliente | `garcom/novo-pedido/page.tsx` | ✅ Busca por nome/CPF + criação rápida. |
| Cria/reutiliza comanda | `pedido.service.ts:329-421` | ⚠️ Sem bloqueio/constraint para evitar comandas duplicadas em concorrência. |
| Vincula mesa/ponto de entrega | `pedido.service.ts:352-354` | ✅ `mesaId` é salvo; ponto de entrega do cliente é herdado. |
| Cria pedido | `pedido.service.ts:398-408` | ✅ Itens em `FEITO`, total calculado com Decimal.js. |
| Cozinha altera status | `pedido.service.ts:623-734` | ⚠️ `updateItemStatus` aceita qualquer transição; `ENTREGUE` direto é permitido. |
| Painel do garçom mostra prontos | `findProntos` em `pedido.service.ts:758-820` | ✅ Retorna cliente, mesa, ponto, produtos, tempo de espera. |
| Garçom retira | `pedido.service.ts:978-1190` | ❌ **HTTP 400** quando o update atômico retorna 0 linhas. |
| Registra garçom/horário/ambiente/tempo de reação | `pedido.service.ts:1048-1098` | ✅ Salva `retiradoPorGarcomId`, `retiradoEm`, `ambienteRetiradaId`, `tempoReacaoMinutos`. |
| WebSocket de retirada | `pedido.service.ts:1169-1186` | ✅ Emite `item_retirado` e `status_atualizado`. |
| Garçom entrega | `pedido.service.ts:1195-1371` | ⚠️ Registra item-level, mas **não atualiza `Pedido.entreguePor`/`entregueEm`/`tempoTotalMinutos`**. |
| WebSocket de entrega | `pedido.service.ts:1347-1367` | ✅ Emite `item_entregue` e `status_atualizado`. |
| Analytics/medalhas atualizados | `analytics.service.ts`, `medalha.service.ts` | ❌ Usam `retiradoEm` como se fosse entrega. |

### 2.2 Cenário 2 — Cliente não encontrado

| Passo | Implementação | Problema |
|---|---|---|
| Item já está `RETIRADO` | `pedido.service.ts:872-877` | ✅ Validação correta. |
| Registra `DEIXADO_NO_AMBIENTE` | `pedido.service.ts:926-930` | ✅ Status alterado. |
| WebSocket | `pedido.service.ts:959-969` | ✅ Emite `item_deixado_no_ambiente`. |
| Painel da cozinha | `findProntos` filtra `status = PRONTO` | ✅ Item some da fila de prontos. |
| Fila de "aguardando retirada pelo cliente" | — | ❌ **Não existe endpoint/tela específica** para listar itens `DEIXADO_NO_AMBIENTE`. |

---

## 3. Bugs Encontrados (com evidência de código)

### Bug 1 — HTTP 400 na retirada (principal)

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1074-1089`

```ts
const retirarUpdate = await this.itemPedidoRepository.rawRepository
  .createQueryBuilder()
  .update(ItemPedido)
  .set(retirarSetValues)
  .where(
    'id = :id AND status = :status AND retirado_por_garcom_id IS NULL',
    { id: itemPedidoId, status: PedidoStatus.PRONTO },
  )
  .execute();

if (retirarUpdate.affected === 0) {
  throw new BadRequestException(
    'Item não está disponível para retirada. ' +
      'Verifique se outro garçom já o retirou.',
  );
}
```

**Condição que dispara:**
- O item está `PRONTO` no momento da leitura, mas no instante do `UPDATE` a linha já não satisfaz uma das condições (`status = 'PRONTO'` ou `retirado_por_garcom_id IS NULL`).
- Isso ocorre em operação normal quando:
  1. O frontend chama `retirarItem` duas vezes (por exemplo, em telas diferentes ou por re-renderização) e a segunda chamada chega depois da primeira ter atualizado a linha.
  2. O item já foi retirado por outro garçom entre o carregamento da lista e o clique.
  3. Há dados inconsistentes (status `PRONTO` mas `retirado_por_garcom_id` preenchido).

**Impacto:** O frontend `/dashboard/operacional/pedidos-prontos` chama `retirarItem` e depois `marcarComoEntregue`. Se a retirada falha com essa mensagem, o fluxo inteiro de entrega é abortado (`@d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\dashboard\operacional\pedidos-prontos\page.tsx:184-203` trata apenas `"Status atual: RETIRADO"`, não `"Item não está disponível..."`).

**Correção (plano):**
1. Tornar `retirarItem` idempotente: se o item já estiver `RETIRADO` pelo mesmo garçom, retornar o item sem erro.
2. Após o `UPDATE` atômico retornar 0, recarregar o item e verificar se foi retirado pelo mesmo garçom; se sim, retornar; se por outro, lançar erro com código claro.
3. No frontend, tratar o código/mensagem de "já retirado" como não-fatal e seguir para entrega.

### Bug 2 — `Pedido.entreguePor`, `entregueEm`, `tempoTotalMinutos` nunca são populados

**Local:** `marcarComoEntregue` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1195-1371`

O método atualiza `ItemPedido` (campos `garcomEntregaId`, `entregueEm`, `tempoEntregaMinutos`, `tempoEntregaFinalMinutos`), mas **não atualiza** a entidade `Pedido` (`@d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\pedido.entity.ts:71-85`).

Consequência: os helpers `getGarcomEntregaLabel` e `getTempoEntregaLabel` no frontend dependem de `item.garcomEntrega` (funciona), mas o campo `pedido.entreguePor` e `pedido.tempoTotalMinutos` estão sempre vazios para consumidores que usem a API `GET /pedidos/:id` ou relatórios.

### Bug 3 — `updateItemStatus` permite transições inválidas

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:623-734`

Não existe máquina de estados. Um item pode ir de `PRONTO` direto para `ENTREGUE`, pulando `RETIRADO`, deixando `retiradoPorGarcomId` e `tempoReacaoMinutos` nulos. Isso quebra analytics e medalhas.

### Bug 4 — Analytics e Medalhas contam retiradas como entregas

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts:492-624` (`getRankingGarcons`)

```ts
const whereClause: any = {
  retiradoEm: MoreThanOrEqual(dataInicio),
};
```

O ranking chama as entradas de "entregas" mas usa `retiradoEm`. Um item `DEIXADO_NO_AMBIENTE` ou `CANCELADO` após retirada também conta.

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts:155-185`

```ts
const itens = await this.itemPedidoRepository.find({
  where: { retiradoPorGarcomId: garcomId },
  order: { retiradoEm: 'ASC' },
});
```

Não verifica `status = ENTREGUE`. Medalhas podem ser concedidas por itens que nunca chegaram ao cliente.

### Bug 5 — Frontend `/garcom` classifica pedido vazio como entregue

**Local:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts:195-204`

```ts
export function temItensEntregues(pedido: Pedido): boolean {
  return (
    pedido.itens?.every(
      (i) => i.status === ENTREGUE || i.status === CANCELADO || i.status === DEIXADO_NO_AMBIENTE,
    ) ?? false
  );
}
```

`.every()` retorna `true` para arrays vazios. Um pedido sem itens seria movido para "Pedidos Entregues" erroneamente.

### Bug 6 — Painel de pedidos prontos não mostra horário de pronto/retirada/entrega nem tempo de reação

**Local:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\components\pedidos\PedidoProntoCard.tsx`

O card mostra:
- cliente, mesa/ponto, produtos, tempo de espera (desde `pedido.data`, não desde `prontoEm`).

Não mostra:
- horário que ficou pronto (`prontoEm`)
- horário de retirada (`retiradoEm`)
- horário de entrega (`entregueEm`)
- tempo de reação (`tempoReacaoMinutos`)
- tempo de entrega (`tempoEntregaFinalMinutos`)

A página `/garcom` também não exibe esses dados nos cards de pedidos entregues (usa `getTempoEntregaLabel` que depende dos campos, mas não exibe os horários).

### Bug 7 — Filtro por ambiente em `findAll` feito em JavaScript

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:512-563`

A query já filtra SQL com `produto.ambiente.id = :ambienteId`, mas depois aplica outro filtro JS em memória, removendo itens de outros ambientes. Isso é desnecessário, carrega dados que serão descartados e pode causar inconsistência de cache.

### Bug 8 — Índices faltantes para queries de analytics

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts`

Há apenas `idx_item_pedido_status`. Não há índices para `retirado_por_garcom_id`, `garcom_entrega_id`, `deixado_por_garcom_id`, `ambiente_retirada_id`, `retirado_em`, `entregue_em`. As queries de analytics e ranking fazem full scan em produção.

### Bug 9 — `isPontoDeRetirada` não é usado

**Local:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\ambiente\entities\ambiente.entity.ts:39-44` e `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1058-1061`

A flag existe no banco mas `retirarItem` sempre usa `produto.ambiente` como ambiente de retirada, ignorando a flag.

---

## 4. Divergências Frontend ↔ Backend

| Campo | Backend salva? | Backend retorna? | Frontend exibe? | Nota |
|---|---|---|---|---|
| `cliente` | Sim (comanda.cliente) | Sim | Sim | OK |
| `mesa` | Sim (comanda.mesa) | Sim | Sim | OK |
| `pontoEntrega` | Sim (comanda.pontoEntrega) | Sim | Sim | OK |
| `ambiente` do produto | Sim (produto.ambiente) | Sim | Sim | OK (no card) |
| `garçom que criou` | Sim (`criadoPor`) | Sim | Sim | OK |
| `garçom que retirou` | Sim (`retiradoPorGarcom`) | Sim | Não | Não aparece no card de prontos |
| `garçom que entregou` | Sim (`garcomEntrega`) | Sim | Sim | Exibe via `getGarcomEntregaLabel` |
| `horário pronto` | Sim (`prontoEm`) | Sim | Não | Não exibido no card de prontos |
| `horário retirada` | Sim (`retiradoEm`) | Sim | Não | Não exibido explicitamente |
| `horário entrega` | Sim (`entregueEm`) | Sim | Sim | Exibe via `getHorarioEntregaLabel` |
| `tempo reação` | Sim (`tempoReacaoMinutos`) | Sim | Não | Não exibido no card de prontos |
| `tempo entrega` | Sim (`tempoEntregaMinutos` / `tempoEntregaFinalMinutos`) | Sim | Sim | Exibe via `getTempoEntregaLabel` |
| `Pedido.entreguePor` | Sim (coluna) | Sim | Não | Nunca populado pelo backend |
| `Pedido.tempoTotalMinutos` | Sim (coluna) | Sim | Não | Nunca populado pelo backend |

---

## 5. Plano de Correção

### 5.1 Correção imediata do HTTP 400

**Backend (`pedido.service.ts`):**
1. Antes do `UPDATE` atômico, se `item.status === RETIRADO` e `item.retiradoPorGarcomId === executorId`, retornar o item sem alterar nada (idempotente).
2. Se `item.status === RETIRADO` e `item.retiradoPorGarcomId !== executorId`, lançar `BadRequestException` com `cause: 'POSSE_VIOLADA'`.
3. Após `UPDATE` retornar 0, recarregar o item via `rawRepository` e verificar se foi retirado pelo mesmo garçom; se sim, retornar; se por outro, lançar erro.
4. Persistir `tenantId` corrigido no `UPDATE` atômico se estava nulo.

**Frontend (`pedidos-prontos/page.tsx`):**
1. No `catch` de `retirarItem`, tratar também mensagens que indiquem "já retirado" (`Status atual: RETIRADO` e `POSSE_VIOLADA`/`já retirado`).
2. Tratar o caso de item já retirado por **outro** garçom como erro fatal (não tentar entregar).

### 5.2 Consistência de dados

**Backend (`pedido.service.ts`):**
1. Em `marcarComoEntregue`, quando todos os itens do pedido estiverem `ENTREGUE`, `CANCELADO` ou `DEIXADO_NO_AMBIENTE`, atualizar `Pedido.entreguePorId`, `Pedido.entregueEm`, `Pedido.tempoTotalMinutos`.
2. Em `updateItemStatus`, implementar máquina de estados mínima:
   - `FEITO → EM_PREPARO`
   - `EM_PREPARO → QUASE_PRONTO → PRONTO`
   - `PRONTO → RETIRADO` (apenas via `retirarItem`)
   - `RETIRADO → ENTREGUE` (apenas via `marcarComoEntregue`)
   - `RETIRADO → DEIXADO_NO_AMBIENTE` (apenas via `deixarNoAmbiente`)
   - Qualquer → `CANCELADO`
3. Recalcular `Pedido.status` como agregado dos itens.

### 5.3 Analytics e Medalhas

**Backend (`analytics.service.ts` e `medalha.service.ts`):**
1. Ranking/estatísticas devem usar `status = ENTREGUE` e `entregueEm`/`tempoEntregaFinalMinutos` como critério de entrega, não `retiradoEm`.
2. Medalhas devem verificar `status = ENTREGUE` além de `retiradoPorGarcomId`.

### 5.4 Frontend

1. Corrigir `temItensEntregues` para retornar `false` quando não há itens.
2. Adicionar no `PedidoProntoCard` e na página `/garcom` a exibição de:
   - `prontoEm` (horário que ficou pronto)
   - `retiradoEm` (horário de retirada)
   - `retiradoPorGarcom.nome` (quem retirou)
   - `tempoReacaoMinutos` (tempo entre pronto e retirada)
3. Ajustar `tempoEspera` no card para usar `prontoEm` como base, não `pedido.data`.

### 5.5 Banco de dados

1. Adicionar índices em `itens_pedido`:
   - `idx_item_retirado_por_garcom`
   - `idx_item_garcom_entrega`
   - `idx_item_deixado_por_garcom`
   - `idx_item_retirado_em`
   - `idx_item_entregue_em`
   - `idx_item_ambiente_retirada`

### 5.6 Testes

1. Adicionar testes para:
   - Retirada idempotente (mesmo garçom).
   - Retirada recusada quando outro garçom já retirou.
   - Entrega atualizando `Pedido.entreguePor`/`tempoTotalMinutos`.
   - Transição inválida `PRONTO → ENTREGUE` via `updateItemStatus` retornando 400.
   - Analytics usando apenas itens `ENTREGUE`.

---

## 6. Arquivos que precisam ser alterados

1. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts`
2. `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\dashboard\operacional\pedidos-prontos\page.tsx`
3. `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts`
4. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts`
5. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts`
6. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts` (índices)
7. `d:\Ficando_rico\Projetos\pub-system\frontend\src\components\pedidos\PedidoProntoCard.tsx`
8. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.spec.ts`
9. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts`
10. `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\pedidoService.ts`
11. `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\page.tsx`

---

## 8. Correções Aplicadas (2026-06-26)

### 8.1 Backend

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts`

- `retirarItem` tornou-se idempotente para o mesmo garçom.
- Após `UPDATE` atômico retornar 0 linhas, o item é recarregado e, se já estiver retirado pelo mesmo garçom, retorna sucesso; se por outro, lança `BadRequestException` com `cause: 'POSSE_VIOLADA'`.
- Correção de `tenantId` agora é persistida no `UPDATE` atômico.
- `marcarComoEntregue` tornou-se idempotente para itens já `ENTREGUE`.
- `marcarComoEntregue` atualiza `Pedido.entreguePorId`, `Pedido.entregueEm` e `Pedido.tempoTotalMinutos` quando todos os itens do pedido estão finalizados.
- `updateItemStatus` agora possui máquina de estados: bloqueia transições inválidas (ex: `PRONTO → ENTREGUE`) e exige que retirada, entrega e "deixado no ambiente" usem os endpoints específicos.
- `calcularStatusPedido` introduzido: recalcula `Pedido.status` com base nos itens em `updateItemStatus`, `retirarItem`, `marcarComoEntregue` e `deixarNoAmbiente`.
- `findProntos` agora calcula `tempoEspera` a partir do `prontoEm` mais antigo dos itens prontos, em vez de `pedido.data`.
- `listarItensDeixadosNoAmbiente`: novo método que retorna itens `DEIXADO_NO_AMBIENTE` com cliente, mesa/ponto de entrega, comanda, pedido, produto, quantidade, ambiente de retirada, garçom que deixou, motivo e `tenantId`.
- `marcarComoRetiradoPeloCliente`: novo método que transiciona `DEIXADO_NO_AMBIENTE → ENTREGUE`, calcula tempos de entrega, atualiza `Pedido.status` e emite `status_atualizado` + `item_retirado_pelo_cliente` via WebSocket.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts`

- `GET /pedidos/itens/deixados-no-ambiente` — lista itens aguardando retirada pelo cliente (roles: ADMIN, GERENTE, GARCOM).
- `PATCH /pedidos/item/:id/cliente-retirou` — marca item deixado no ambiente como entregue/retirado pelo cliente (roles: ADMIN, GARCOM).

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts`

- `getRankingGarcons` e `getEstatisticasGarcom` agora usam `status = ENTREGUE`, `garcomEntrega` e `entregueEm` como critérios de entrega real.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts`

- `calcularEstatisticas` filtra por `status = ENTREGUE` e `garcomEntregaId`, usando `entregueEm` para estatísticas diárias.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts`

- Adicionados índices: `idx_item_retirado_por_garcom`, `idx_item_garcom_entrega`, `idx_item_deixado_por_garcom`, `idx_item_ambiente_retirada`, `idx_item_retirado_em`, `idx_item_entregue_em`, `idx_item_status_entregue_em`.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations\1751600000000-AddItemPedidoEntregaIndexes.ts`

- Migration criada para aplicar/remover os novos índices de forma controlada.

### 8.2 Frontend

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\dashboard\operacional\pedidos-prontos\page.tsx`

- Tratamento de erro da retirada agora reconhece:
  - item já retirado pelo mesmo garçom → segue para entrega;
  - item retirado por outro garçom (`POSSE_VIOLADA`) → aborta com mensagem clara;
  - sem turno ativo → exige check-in;
  - demais erros → relança.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts`

- `temItensEntregues` agora retorna `false` para pedidos sem itens, evitando classificação errada de pedidos vazios como entregues.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\components\pedidos\PedidoProntoCard.tsx`

- Exibe o horário de prontidão (`prontoEm`) e o tempo parado desde o pronto em cada item do card.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\pedidoService.ts`

- `getItensDeixadosNoAmbiente`: chama `GET /pedidos/itens/deixados-no-ambiente`.
- `clienteRetirouItem`: chama `PATCH /pedidos/item/:id/cliente-retirou`.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts`

- `getProntoEmLabel`, `getRetiradoEmLabel`, `getEntregueEmLabel`, `getRetiradoPorGarcomLabel`, `getGarcomEntregaItemLabel`, `getTempoReacaoItemLabel`, `getTempoEntregaItemLabel`.

**Arquivo:** `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\page.tsx`

- Carrega e exibe seção **"Aguardando retirada pelo cliente"** com itens `DEIXADO_NO_AMBIENTE`, incluindo local, cliente, produto, ambiente, garçom, horário, motivo e tempo parado.
- Botão **"Cliente retirou"** chama `clienteRetirouItem` e remove o item da lista com reload dos dados.
- Card **"Pedidos Entregues"** reformulado para exibir rastreabilidade completa por item: pronto às, retirado às, entregue às, retirado por, entregue por, tempo de reação e tempo de entrega.

### 8.3 Testes E2E

**Arquivos:** `backend/test/deixado-no-ambiente.e2e-spec.ts`, `backend/test/posse-entrega.e2e-spec.ts`, `backend/test/pedido.e2e-spec.ts`

- Ajustados para respeitar a nova máquina de estados: `FEITO → EM_PREPARO → PRONTO` em vez de transição direta `FEITO → PRONTO`.
- Teste de fluxo completo em `pedido.e2e-spec.ts` atualizado para validar que `PRONTO → ENTREGUE` direto é rejeitado (400) e que o caminho esperado é `FEITO → EM_PREPARO → PRONTO`.

### 8.4 Banco de dados

**Arquivo:** `backend/src/database/migrations/1751600000000-AddItemPedidoEntregaIndexes.ts`

- Adicionadas colunas ausentes em produção (`synchronize=false`) antes da criação dos índices: `entregue_por_id`, `entregue_em`, `tempo_total_minutos` em `pedidos`; e `ambiente_retirada_id`, `quase_pronto_em`, `retirado_em`, `retirado_por_garcom_id`, `garcom_entrega_id`, `tempoentregaminutos`, `tempo_reacao_minutos`, `tempo_entrega_final_minutos`, `deixado_por_garcom_id`, `deixado_no_ambiente_em`, `entregue_em` em `itens_pedido`.
- Instruções `IF NOT EXISTS` mantêm a migration idempotente para bancos já sincronizados.

## 9. Validação

- ✅ Backend build: `npm run build` — exit 0
- ✅ Backend testes (pedido): `npm test -- --testPathPattern=pedido.service --runInBand` — exit 0 (1499 pass)
- ✅ Backend testes (analytics/medalha): `npm test -- --testPathPattern="analytics|medalha" --runInBand` — exit 0
- ✅ Frontend build: `npm run build` — exit 0
- ✅ E2E ajustados para a máquina de estados do garçom

## 10. Próximas ações recomendadas

1. **Fila de "deixado no ambiente":** considerar tela dedicada ou painel operacional para gerenciar grandes volumes.
2. **Testes de integração/E2E:** validar o fluxo completo `PRONTO → RETIRADO → DEIXADO_NO_AMBIENTE → CLIENTE_RETIROU` em ambiente de staging.
