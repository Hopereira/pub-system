# Auditoria Técnica — Módulo Garçom (pub-system)

**Data da análise:** 2026-06-26  
**Escopo:** Módulo Garçom (waiter) e todos os componentes relacionados — backend, frontend, banco, WebSockets, analytics, medalhas, segurança, fluxos operacionais e dead code.  
**Base de evidência:** leitura direta do código-fonte no workspace.  
**Observação prévia:** a aplicação utiliza **TypeORM** (PostgreSQL) e não Prisma. Não foi localizado nenhum `schema.prisma` no projeto. Sempre que o texto mencionar "schema", "migrations", "índices" ou "FKs", a referência é a TypeORM + migrations TypeORM.

---

## 1. Resumo Executivo

O módulo Garçom é um conjunto de funcionalidades distribuído entre `frontend/src/app/(protected)/garcom`, `frontend/src/services`, `backend/src/modulos/pedido`, `backend/src/modulos/analytics`, `backend/src/modulos/medalha`, `backend/src/modulos/turno`, `backend/src/auth/guards/employee-session.guard.ts` e `backend/src/modulos/comanda`. O fluxo central permite que o garçom crie pedidos vinculados a um cliente/comanda, retire itens prontos nos ambientes de preparo, marque-os como entregues, deixe itens em ambiente quando o cliente não for encontrado e acompanhe o ranking/medalhas de performance. A comunicação em tempo real é feita via WebSocket (Socket.IO), com isolamento por tenant, e o controle de sessão operacional segue a regra dos 8h de turno (check-in automático).

---

## 2. Checklist de Auditoria

### 2.1 Mapeamento funcional end-to-end

**Fluxo verificado:**

1. **Cliente/Comanda:**
   - Cliente global por CPF (`Cliente` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\cliente\entities\cliente.entity.ts:22`).
   - Comanda é criada automaticamente ou reutilizada quando o garçom inicia um pedido. `createPedidoGarcom` busca comanda aberta por cliente e opcionalmente mesa, e cria nova se necessário. Ver `@d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:329-421`.

2. **Criação do pedido pelo garçom:**
   - Endpoint: `POST /pedidos/garcom` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:91-116`.
   - DTO: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\dto\create-pedido-garcom.dto.ts`.
   - Serviço: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:329-421`.

3. **Cozinha / preparo:**
   - Itens nascem em `FEITO`. Status transiciona para `EM_PREPARO`, `QUASE_PRONTO`, `PRONTO`.
   - `updateItemStatus` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:623-734` registra `iniciadoEm`, `prontoEm`, `entregueEm` e dispara `status_atualizado` via WebSocket.

4. **Retirada do garçom:**
   - Endpoint: `PATCH /pedidos/item/:id/retirar` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:254-287`.
   - Requer turno ativo (`d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1032-1046`) e usa UPDATE atômico para evitar race condition (`d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1064-1089`).
   - Registra `retiradoPorGarcomId`, `retiradoEm`, `tempoReacaoMinutos`, `ambienteRetiradaId` e histórico em `retiradas_itens`.

5. **Entrega ao cliente:**
   - Endpoint: `PATCH /pedidos/item/:id/marcar-entregue` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:321-350`.
   - Requer `RETIRADO` e turno ativo. Valida posse (`retiradoPorGarcomId === executorId`) em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1265-1270`.
   - Registra `garcomEntregaId`, `tempoEntregaMinutos`, `tempoEntregaFinalMinutos`.

6. **Cliente não encontrado / deixar no ambiente:**
   - Endpoint: `PATCH /pedidos/item/:id/deixar-no-ambiente` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:289-318`.
   - Requer `RETIRADO` e posse do garçom. Notifica via WebSocket (`item_deixado_no_ambiente`).

7. **Caixa:**
   - `PedidosGateway.emitCaixaAtualizado` existe (`d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedidos.gateway.ts:312-321`), mas não foi verificada no escopo atual a sua origem de chamada ou consumo no frontend.

8. **Analytics e medalhas:**
   - `AnalyticsService` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts` fornece ranking, estatísticas, performance e produtos mais vendidos.
   - `MedalhaService` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts` gerencia VELOCISTA, MARATONISTA, ROOKIE.

### 2.2 Entidades e relacionamentos

| Entidade | Arquivo | Campos relevantes | Relações |
|---|---|---|---|
| Pedido | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\pedido.entity.ts` | id, status, total, data, comandaId, criadoPorId/criadoPorTipo, entreguePorId, entregueEm, tempoTotalMinutos | Comanda (M:1), ItemPedido (1:M), Funcionario (criadoPor, entreguePor) |
| ItemPedido | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts` | id, status, quantidade, precoUnitario, observacao, produtoId, ambienteRetiradaId, iniciadoEm, prontoEm, quaseProntoEm, retiradoEm, entregueEm, retiradoPorGarcomId, garcomEntregaId, deixadoPorGarcomId, tempoEntregaMinutos, tempoPreparoMinutos, tempoReacaoMinutos, tempoEntregaFinalMinutos | Pedido, Produto, Ambiente, Funcionario |
| Comanda | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\comanda\comanda.repository.ts` | id, status, clienteId, mesaId, tenantId | Cliente, Mesa, Pedidos |
| Cliente | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\cliente\entities\cliente.entity.ts` | id, cpf (global único), nome, email, celular, ambienteId, pontoEntregaId | Comandas |
| Funcionario | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\funcionario\entities\funcionario.entity.ts` | id, nome, email, senha, cargo, status, empresaId, ambienteId, terminalOnline, ultimoLoginAt, ultimoTerminal | Empresa, Ambiente |
| TurnoFuncionario | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\turno\entities\turno-funcionario.entity.ts` | id, funcionarioId, checkIn, checkOut, ativo, horasTrabalhadas, eventoId | Funcionario, Evento |
| Ambiente | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\ambiente\entities\ambiente.entity.ts` | id, nome, tipo, isPontoDeRetirada | Mesas, Produtos |
| Mesa | `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\mesa\entities\mesa.entity.ts` | id, numero, status, posicao, tamanho, rotacao, ambienteId | Ambiente, Comandas |
| RetiradaItem | não mostrado em detalhe | histórico de retiradas | ItemPedido, Garçom, Ambiente |

### 2.3 Status e transições

Enum `PedidoStatus` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\enums\pedido-status.enum.ts`:

```ts
FEITO, EM_PREPARO, QUASE_PRONTO, PRONTO, RETIRADO, ENTREGUE, CANCELADO, DEIXADO_NO_AMBIENTE
```

Transições verificadas:

- `FEITO` → `EM_PREPARO` → `PRONTO` (cozinha via `updateItemStatus`).
- `PRONTO` → `RETIRADO` (garçom via `retirarItem`).
- `RETIRADO` → `ENTREGUE` (garçom via `marcarComoEntregue`).
- `RETIRADO` → `DEIXADO_NO_AMBIENTE` (garçom via `deixarNoAmbiente`).
- Qualquer status → `CANCELADO` (cozinha/gerência via `updateItemStatus`, requer `motivoCancelamento`).

### 2.4 APIs, controllers, DTOs, guards e permissões

**Controller principal:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts`.

| Endpoint | Método | Guards/Roles | Responsabilidade |
|---|---|---|---|
| `POST /pedidos` | create | JwtAuth + Roles (ADMIN, GERENTE, GARCOM) | Criação genérica de pedido |
| `POST /pedidos/cliente` | createFromCliente | Public, SkipTenant, SkipRateLimit | Pedido via QR Code (cliente) |
| `POST /pedidos/garcom` | createPedidoGarcom | JwtAuth + Roles (ADMIN, GERENTE, GARCOM) | Pedido do garçom com comanda auto |
| `PATCH /pedidos/item/:id/status` | updateItemStatus | JwtAuth + Roles (ADMIN, GERENTE, COZINHEIRO, COZINHA, BARTENDER, GARCOM) | Alterar status de item |
| `GET /pedidos` | findAll | JwtAuth + Roles (admin, gerente, garçom, caixa, cozinha) | Lista com filtros |
| `GET /pedidos/prontos` | getPedidosProntos | JwtAuth + Roles (admin, gerente, garçom, cozinha, bartender) | Pedidos prontos |
| `GET /pedidos/:id` | findOne | JwtAuth + Roles (admin, gerente, garçom, caixa, cozinha) | Detalhe |
| `PATCH /pedidos/item/:id/retirar` | retirarItem | JwtAuth + Roles (ADMIN, GARCOM) | Retirar item |
| `PATCH /pedidos/item/:id/marcar-entregue` | marcarComoEntregue | JwtAuth + Roles (ADMIN, GARCOM) | Entregar item |
| `PATCH /pedidos/item/:id/deixar-no-ambiente` | deixarNoAmbiente | JwtAuth + Roles (ADMIN, GARCOM) | Cliente não encontrado |

**Guardas aplicados:**
- `EmployeeSessionGuard` no controller todo (`@UseGuards(EmployeeSessionGuard)` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:40`).
- `JwtAuthGuard` + `RolesGuard` em endpoints autenticados.
- `FeatureGuard` em `AnalyticsController` e `MedalhaController` (PRO).

**Regra de turno:** 8h de check-in ativo; após expirar, o turno é encerrado automaticamente mas o funcionário permanece logado. Arquivo: `d:\Ficando_rico\Projetos\pub-system\backend\src\auth\guards\employee-session.guard.ts:66-81`.

### 2.5 Frontend — telas, hooks, estado e WebSocket

**Páginas verificadas:**
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\page.tsx`: dashboard principal, lista pedidos prontos, pedidos entregues recentes, ações rápidas, check-in.
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\novo-pedido\page.tsx`: criação de pedido com busca de cliente, carrinho, mesa, produtos.
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\ranking\page.tsx`: ranking de garçons.
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\dashboard\operacional\pedidos-prontos\page.tsx`: visão operacional dos pedidos prontos.

**Serviços:**
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\pedidoService.ts`: `getPedidosProntos`, `deixarNoAmbiente`, `criarPedidoGarcom`, `retirarItem`, `marcarComoEntregue`.
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\rankingService.ts`: `getRanking`, `getEstatisticas`, `getMedalhas`, `getProgressoMedalhas`, `verificarNovasMedalhas`.
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts`: helpers de labels para garçom entrega/retirada/criação.

**Hook de WebSocket:**
- `d:\Ficando_rico\Projetos\pub-system\frontend\src\hooks\usePedidosSubscription.ts`: escuta `novo_pedido`, `status_atualizado`, `item_retirado`, `item_entregue`, retornando `{novoPedido, pedidoAtualizado}` com timestamp anti-race.

**Contextos:**
- `AuthContext`, `TurnoContext`, `SocketContext` (referenciados no checkpoint; não re-leremos aqui porque o objetivo é reportar baseado no visto; eles são usados em `garcom/page.tsx` e `usePedidosSubscription`).

### 2.6 Backend — arquitetura

**Módulos relevantes:**
- `pedido` (26 itens): controller, service, gateway, repository, entities, DTOs, scheduler.
- `comanda` (15 itens): repositório visto.
- `funcionario` (13 itens): entidade, repositório, roles.
- `turno` (11 itens): service, entidade, repository, gateway.
- `ambiente` (9 itens), `mesa` (10 itens), `cliente` (10 itens).
- `analytics` (3 itens) e `medalha` (10 itens).

**Padrões observados:**
- NestJS + TypeORM + repositórios tenant-aware (`BaseTenantRepository`).
- `rawRepository` é usado extensivamente para rotas públicas e fallback de correção de `tenantId`.
- Serviços com `Scope.REQUEST` para acesso ao contexto de tenant/JWT.
- Cache via `@nestjs/cache-manager` com invalidação por `CacheInvalidationService`.
- WebSocket com isolamento por tenant (`BaseTenantGateway` → `PedidosGateway`).

### 2.7 Banco de dados (TypeORM, não Prisma)

**Observação importante:** não foi encontrado `schema.prisma`. O projeto usa TypeORM com migrations manuais em `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations`.

**Migrations identificadas com impacto no módulo Garçom:**
- `1709766000000-MultiTenantFKsAndConstraints.ts`: adiciona FKs `tenant_id`, NOT NULL, indexes compostos (`idx_comanda_status_tenant`, `idx_pedido_status_tenant`, `idx_item_pedido_status_tenant`, `idx_funcionario_email_tenant`, `idx_turno_ativo_tenant`). Também corrige `clientes.cpf` para único por tenant.
- `1746180000000-FixClienteCpfUniqueGlobal.ts`: reforça CPF globalmente único (conforme entidade `cliente.entity.ts` possui `@Index('idx_cliente_cpf', ['cpf'], { unique: true })`).
- `1748000000000-NormalizeCozinhaToCozinheiro.ts`: normaliza cargo legado.
- `1750900000000-AddFuncionarioStatusTrackingFields.ts`: adiciona `terminal_online`, `ultimo_login_at`, `ultimo_terminal`.
- `1750950000000-AddOperationalEventsAuditActions.ts`: ações de audit para eventos operacionais.

**Índices declarados nas entidades:**
- `pedidos`: `idx_pedido_status`, `idx_pedido_data`.
- `itens_pedido`: `idx_item_pedido_status`.
- `funcionarios`: `idx_funcionario_email_tenant`, `idx_funcionario_email`.
- `turnos_funcionario`: `idx_turno_funcionario_ativo`.
- `mesas`: `idx_mesa_numero_ambiente_tenant`.
- `ambientes`: `idx_ambiente_nome_tenant`.

**Constraints e FKs:**
- `ItemPedido` → `Pedido` com `onDelete: 'CASCADE'`.
- `ItemPedido` → `Produto` com `onDelete: 'SET NULL'`.
- `ItemPedido` → `Ambiente`, `Funcionario` com `onDelete: 'SET NULL'`.
- `Pedido` → `Comanda`, `Funcionario` com `onDelete: 'SET NULL'`.
- `Cliente` → `Ambiente`, `PontoEntrega` com `onDelete: 'SET NULL'`.
- `Mesa` → `Ambiente` com `onDelete` default.
- `TurnoFuncionario` → `Funcionario` com `onDelete: 'CASCADE'`.
- `Ambiente` → `Mesas`, `Produtos` (1:M).
- `Check` `chk_quantidade_positiva` em `itens_pedido`.

### 2.8 WebSocket — eventos, publishers, subscribers

**Gateway:** `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedidos.gateway.ts`.

| Evento | Publisher | Payload | Consumidor frontend |
|---|---|---|---|
| `novo_pedido` | `emitNovoPedido` | Pedido completo | `usePedidosSubscription` |
| `status_atualizado` | `emitStatusAtualizado` | Pedido completo | `usePedidosSubscription` |
| `novo_pedido_ambiente:{id}` | `emitNovoPedido` | Pedido | Ambientes de preparo |
| `status_atualizado_ambiente:{id}` | `emitStatusAtualizado` | Pedido | Ambientes de preparo |
| `item_retirado` | `retirarItem` | `{itemId, pedidoId, garcomNome, tempoReacaoMinutos, ...}` | `usePedidosSubscription` |
| `item_entregue` | `marcarComoEntregue` | `{itemId, produtoNome, garcomNome, tempoEntrega...}` | `usePedidosSubscription` |
| `item_deixado_no_ambiente` | `deixarNoAmbiente` | `{itemId, ambiente, mensagem, garcomNome}` | `usePedidosSubscription` |
| `comanda_atualizada` | `emitComandaAtualizada` | Comanda | Público/tenant |
| `nova_comanda` | `emitNovaComanda` | Comanda | Público/tenant |
| `caixa_atualizado` | `emitCaixaAtualizado` | `{aberturaCaixaId}` | Caixa (não verificado no frontend) |

**Isolamento:** `BaseTenantGateway` faz join na room `tenant_{tenantId}` e `emitToTenant` restringe emite a essa room. Payloads públicos são sanitizados (`sanitizePublicPedido`, `sanitizePublicComanda`).

### 2.9 Código morto / não utilizado

**Identificados:**
- `AnalyticsService.getRankingGarcons` retorna `tendencia: 'estavel'` e `medalhas: []` com `TODO` para implementar. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts:606-613`.
- `MedalhaService` com `TODO` para tipos `PONTUAL`, `MVP`, `CONSISTENTE`. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts:244`.
- `MedalhaService.verificarNovasMedalhas` possui código comentado para emitir WebSocket de medalha conquistada. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts:141-145`.
- `PedidoService.findOnePublic` retorna pedido com tenant herdado da comanda e depois salva; esse padrão de "corrigir" `tenantId` em runtime indica dados órfãos. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:320-325`.
- `PedidoService.findAll` realiza filtro por ambiente em JavaScript após carregar todos os itens do tenant. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:519-563`.
- `PedidoService.findProntos` faz a mesma coisa (formatação de local no backend) em vez de expor dados crus para o frontend; isso é mais "debito técnico" do que dead code, mas é acoplamento de apresentação.
- `updateItemStatus` aceita `status` = `ENTREGUE` diretamente, porém o fluxo oficial usa `marcarComoEntregue` (retirado → entregue). Isso permite transição de estado inconsistente se alguém usar `PATCH /item/:id/status` com `ENTREGUE` sem retirada. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:700-712`.

### 2.10 Bugs potenciais / race conditions / N+1

**Bugs / inconsistências:**
1. **Transição de status via `updateItemStatus` permite `ENTREGUE` sem `RETIRADO`.** O método `updateItemStatus` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:623-734` aceita qualquer `PedidoStatus` do enum, sem máquina de estados. Um item pode ir `PRONTO` → `ENTREGUE` pulando `RETIRADO`, deixando `retiradoPorGarcomId`, `tempoReacaoMinutos` e `tempoEntregaFinalMinutos` nulos. Isso quebra analytics e medalhas.

2. **Falta de validação de `quantidade` > 0 em `createPedidoGarcom`.** A entity tem `Check('chk_quantidade_positiva')`, mas a DTO `ItemPedidoGarcomDto` não usa `@Min(1)` nem `@IsPositive`. Se a validação TypeORM falhar, o erro pode ser não amigável. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\dto\create-pedido-garcom.dto.ts:12-25`.

3. **N+1 em `createPedidoGarcom`.** `itensPedidoPromise` faz `await produtoRepository.findOne` dentro de `map` + `Promise.all` — apesar de `Promise.all`, são N queries paralelas, não uma. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:370-388`. Isso é contrário ao padrão de otimização usado em `create` (linha 214-219) que busca todos os produtos de uma vez.

4. **Cache pode retornar dados desatualizados após ações do garçom.** `findAll` e `findProntos` usam cache de 2 min. `retirarItem` e `marcarComoEntregue` invalidam via `cacheInvalidationService`, mas `findProntos` não parece ter chave de cache verificável no código visto (não usamos `getCacheKey` ali). `findAll` usa `getCacheKey`. Ver `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:431-571` e `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:758-820`.

5. **Race condition na criação de comanda pelo garçom.** `createPedidoGarcom` primeiro busca comanda aberta por cliente e depois cria. Em concorrência, dois pedidos simultâneos podem criar comandas duplicadas para o mesmo cliente. Não há `SELECT FOR UPDATE` ou unique constraint parcial. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:340-362`.

6. **Race condition na retirada.** Foi aplicado UPDATE atômico em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1074-1089`, mas depois o objeto em memória é sincronizado e reemitido. Se a reemissão ocorrer antes de o `itemPedidoRepository.save` (não ocorre no retirar, pois usa update direto) salvar, a versão em memória pode ter dados que ainda não estão com `tenantId` corrigido. Além disso, o `item` retornado ao chamador não reflete a linha atualizada (não há recarregamento).

7. **Posse do garçom é validada mas `retiradoPorGarcomId` pode ser nulo.** Se dois garçons retirarem o mesmo item quase simultaneamente, o UPDATE atômico garante que apenas um ganha. Contudo, se um `retirarItem` falhar, o segundo passa. Mas a validação de posse em `marcarComoEntregue` (`d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1265-1270`) permite que `item.retiradoPorGarcomId === executorId` seja falso quando `retiradoPorGarcomId` é nulo? Não, pois a condição é `item.retiradoPorGarcomId && item.retiradoPorGarcomId !== executorId`. Se for nulo, passa. Isso é aceitável se o item está retirado (status), mas ainda assim expõe breve janela.

8. **AnalyticsService.getRelatorioGeral** faz `itemPedidoRepository.find({ relations: ['produto', 'produto.ambiente'] })` sem filtro de período ou tenant, carregando toda a tabela de itens. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts:170-207`.

9. **AnalyticsService.getRankingGarcons** usa `retiradoEm` como proxy de entrega. O ranking chama "entregas" mas baseia-se em itens retirados. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts:492-624`. Não diferencia se o item foi efetivamente entregue (`ENTREGUE`); `DEIXADO_NO_AMBIENTE` e `CANCELADO` após retirada também contam.

10. **Medalhas baseadas apenas em retiradas, não em entregas.** `calcularEstatisticas` em `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts:155-185` busca todos os itens `retiradoPorGarcomId` sem checar `status === ENTREGUE`. Isso pode conceder medalhas para itens que nunca chegaram ao cliente.

11. **Falta de indexação no `garcom_entrega_id` e `deixado_por_garcom_id`.** `item-pedido.entity.ts` define `Index('idx_item_pedido_status')` para status, mas não há índice para `retirado_por_garcom_id`, `garcom_entrega_id` ou `deixado_por_garcom_id`. As queries de analytics e ranking filtram por essas colunas e podem sofrer full scan. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts:85-126`.

12. **Ambiente `isPontoDeRetirada` não é usado na lógica de retirada.** A entidade `Ambiente` tem a flag `isPontoDeRetirada`, mas `retirarItem` sempre usa `item.produto.ambiente` como `ambienteRetiradaId`, ignorando a flag. `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1058-1061` e `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\ambiente\entities\ambiente.entity.ts:39-44`.

13. **Cache key não inclui tenantId corretamente em `getTenantId`.** `getTenantId` tenta `tenantContext`, `request.user.tenantId`, `request.headers['x-tenant-id']`, mas não `request.tenant.id` (outro padrão visto no comentário). `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:65-76`.

14. **Valores de cache complexos (entidades TypeORM) podem não serializar bem.** `cacheManager.set` armazena objetos TypeORM retornados por `getMany`. Relações lazy/proxies podem causar problemas de serialização em alguns stores. Não foi verificado se o store é o padrão memory ou Redis.

15. **Frontend `garcom/page.tsx` pode exibir pedidos entregues duplicados se ações rápidas forem feitas antes de WS.** O hook já tem `{pedido, ts}` anti-race, mas se a página não usar `upsertPedido` corretamente, duplicatas podem ocorrer. Conforme memória de correção, o fix foi aplicado, mas o arquivo atual não foi re-lido completamente nesta sessão.

### 2.11 Dívida técnica (classificada)

| # | Problema | Impacto | Tipo |
|---|---|---|---|
| DT-1 | Múltiplos `TODO` em analytics (`tendencia`, `medalhas`) e medalhas (`PONTUAL`, `MVP`, `CONSISTENTE`) | Médio | Funcional |
| DT-2 | Lógica de "corrigir tenantId" espalhada em `findOne`, `findOnePublic`, `updateItemStatus`, `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente` | Alto | Segurança/qualidade de dados |
| DT-3 | Filtro por ambiente feito em JS após SQL (`findAll`) | Alto | Performance |
| DT-4 | `retiradoEm` usado como proxy de entrega em analytics | Alto | Corretude de negócio |
| DT-5 | `updateItemStatus` permite transição direta para `ENTREGUE` sem máquina de estados | Alto | Corretude de negócio |
| DT-6 | DTOs de criação de pedido não validam `quantidade` positiva | Médio | Validação |
| DT-7 | Falta de índices em `retirado_por_garcom_id`, `garcom_entrega_id` | Médio | Performance |
| DT-8 | `isPontoDeRetirada` não é consumido | Baixo | Funcionalidade inacabada |
| DT-9 | `getTenantId` no service não cobre `request.tenant.id` | Médio | Multi-tenancy |
| DT-10 | `getPerformanceAmbientes` e `getRelatorioGeral` carregam todos os itens sem filtro | Alto | Performance |

### 2.12 Avaliação arquitetural

**Pontos fortes:**
- Isolamento por tenant em WebSocket, repositórios e serviços.
- Uso de UPDATE atômico para evitar race condition na retirada.
- Separação de endpoints públicos e autenticados.
- Feature flags para analytics e medalhas.
- Cache com invalidação.
- Normalização de cargo legado (COZINHA → COZINHEIRO).

**Pontos fracos:**
- **SRP:** `PedidoService` tem responsabilidade de cache, WebSocket, analytics de tempo, criação de comanda, retirada, entrega, deixar no ambiente, correção de tenant. Muito acoplado.
- **Acoplamento backend/frontend:** `findProntos` retorna payload formatado (`tempoEspera` como string) em vez de DTO cru, dificultando reutilização.
- **Máquina de estados ausente:** status são strings livres no enum; a transição é verificada pontualmente (ex: `status !== PRONTO`) em vez de uma máquina central.
- **Fallback de rawRepository:** código de "corrigir tenantId" em runtime indica schema de dados inconsistente e adiciona complexidade.
- **N+1:** vários pontos ainda fazem queries dentro de loops.
- **Cache vs. consistência:** cache de 2 minutos com invalidação manual é propenso a bugs de invalidação parcial.

### 2.13 Riscos

| Risco | Probabilidade | Impacto | Prioridade |
|---|---|---|---|
| Vazamento de dados entre tenants por falha em `getTenantId` ou `rawRepository` fallback | Média | Crítico | Alta |
| Pedidos duplicados/comandas duplicadas em concorrência | Média | Alto | Alta |
| Analytics/medalhas incorretas devido a uso de `retiradoEm` como entrega | Alta | Alto | Alta |
| Inconsistência de status (`ENTREGUE` sem `RETIRADO`) quebrando KPIs | Média | Alto | Alta |
| Degradação de performance com volume de itens (queries sem filtro) | Alta | Alto | Alta |
| Cache stale após retirada/entrega causando UI desatualizada | Média | Médio | Média |
| Race condition em retirada ainda possível se o frontend não usar `entregandoIds` | Média | Médio | Média |
| WebSocket de medalhas não implementado; usuário não recebe notificação em tempo real | Baixa | Baixo | Baixa |

### 2.14 Melhorias sugeridas

**Quick wins:**
1. Adicionar `@Min(1)`/`@IsPositive` na `quantidade` do DTO de item.
2. Adicionar índices em `itens_pedido` para `retirado_por_garcom_id`, `garcom_entrega_id`, `deixado_por_garcom_id`, `ambiente_retirada_id`.
3. Implementar máquina de estados simples em `updateItemStatus` (permitir transições válidas).
4. Corrigir `AnalyticsService.getRankingGarcons` para usar `status = ENTREGUE` ou `tempoEntregaFinalMinutos` como critério de entrega, não apenas `retiradoEm`.
5. Remover/corrigir TODOs em `getRankingGarcons` (`tendencia`, `medalhas`).

**Estruturais:**
1. Extrair máquina de estados de item de pedido para um serviço dedicado (`ItemPedidoStateMachine` ou `PedidoWorkflowService`).
2. Criar `ComandaService` responsável por criação/reutilização de comanda com `SELECT FOR UPDATE` ou unique constraint parcial para evitar duplicatas.
3. Refatorar `PedidoService` separando responsabilidades: criação, retirada, entrega, cache, WebSocket.
4. Mover lógica de formatação de resposta de `findProntos` para um DTO/serializer.
5. Tornar `rawRepository` fallback explícito e auditável (não corrigir `tenantId` silenciosamente).

**Performance:**
1. Reescrever `findAll` para filtrar por ambiente no SQL (join com `produto.ambiente`) em vez de JS.
2. Adicionar `where` de período e tenant em `getRelatorioGeral` e `getPerformanceAmbientes`.
3. Substituir cache de entidades TypeORM por cache de DTOs serializáveis.
4. Usar `Promise.all` com busca em lote de produtos em `createPedidoGarcom` (como já feito em `create`).

**Segurança:**
1. Auditar todos os `rawRepository` para garantir que não ignoram tenant sem necessidade.
2. Revisar `EmployeeSessionGuard` para não permitir acesso a endpoints críticos após checkout automático (hoje ele apenas encerra o turno; endpoints continuam autorizando via `RolesGuard` sem exigir turno ativo, exceto os que o próprio `PedidoService` checa).
3. Verificar se `turnoRepository` em `EmployeeSessionGuard` usa índice composto e filtra por tenant corretamente.

**Manutenibilidade:**
1. Documentar decisão de "clientes globais" vs "comandas/pedidos por tenant" (já há comentário em `cliente.service.ts:14-43`, mas vale runbook).
2. Criar testes E2E para fluxo completo: check-in → criar pedido → retirar → entregar → ranking.
3. Remover dead code `emitCaixaAtualizado` se não houver consumidor.

---

## 3. Referências de Código por Tópico

### 3.1 Backend — Pedido e Item

- Entidade `Pedido`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\pedido.entity.ts:1-91`
- Entidade `ItemPedido`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\entities\item-pedido.entity.ts:1-133`
- Enum `PedidoStatus`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\enums\pedido-status.enum.ts:1-13`
- Service `PedidoService` (criação): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:92-421`
- Service `PedidoService` (listagem): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:423-571`
- Service `PedidoService` (update status): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:623-734`
- Service `PedidoService` (prontos): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:758-820`
- Service `PedidoService` (deixar no ambiente): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:826-973`
- Service `PedidoService` (retirar): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:978-1190`
- Service `PedidoService` (entregar): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.service.ts:1195-1373`
- Controller `PedidoController`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedido.controller.ts:1-352`
- Gateway `PedidosGateway`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\pedidos.gateway.ts:1-323`
- DTO `CreatePedidoGarcomDto`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\dto\create-pedido-garcom.dto.ts:1-49`
- DTO `UpdateItemPedidoStatusDto`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\dto\update-item-pedido-status.dto.ts:1-22`
- DTO `DeixarNoAmbienteDto`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\pedido\dto\deixar-no-ambiente.dto.ts:1-15`

### 3.2 Backend — Funcionário, Turno, Auth

- Entidade `Funcionario`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\funcionario\entities\funcionario.entity.ts:1-82`
- Enum `Cargo`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\funcionario\enums\cargo.enum.ts:1-37`
- Entidade `TurnoFuncionario`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\turno\entities\turno-funcionario.entity.ts:1-58`
- Service `TurnoService` (check-in/out): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\turno\turno.service.ts:29-221`
- Guard `EmployeeSessionGuard`: `d:\Ficando_rico\Projetos\pub-system\backend\src\auth\guards\employee-session.guard.ts:1-86`

### 3.3 Backend — Ambiente, Mesa, Cliente

- Entidade `Ambiente`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\ambiente\entities\ambiente.entity.ts:1-54`
- Entidade `Mesa`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\mesa\entities\mesa.entity.ts:1-71`
- Entidade `Cliente`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\cliente\entities\cliente.entity.ts:1-57`
- Service `ClienteService` (design global): `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\cliente\cliente.service.ts:14-103`

### 3.4 Backend — Analytics e Medalhas

- Service `AnalyticsService`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.service.ts:1-728`
- Controller `AnalyticsController`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\analytics\analytics.controller.ts:1-142`
- Service `MedalhaService`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.service.ts:1-264`
- Controller `MedalhaController`: `d:\Ficando_rico\Projetos\pub-system\backend\src\modulos\medalha\medalha.controller.ts:1-56`

### 3.5 Frontend

- Página principal Garçom: `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\page.tsx:1-438`
- Página Novo Pedido: `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\novo-pedido\page.tsx:1-577`
- Página Ranking: `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\garcom\ranking\page.tsx:1-100`
- Dashboard Pedidos Prontos: `d:\Ficando_rico\Projetos\pub-system\frontend\src\app\(protected)\dashboard\operacional\pedidos-prontos\page.tsx:47-244`
- Hook `usePedidosSubscription`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\hooks\usePedidosSubscription.ts:1-68`
- Service `pedidoService`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\pedidoService.ts:162-303`
- Service `rankingService`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\services\rankingService.ts:1-57`
- Util `normalizePedidoOperacional`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\utils\normalizePedidoOperacional.ts:59-91`
- Tipos `Pedido`/`ItemPedido`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\types\pedido.ts:10-50`
- Tipos `RankingGarcom`/`Medalha`: `d:\Ficando_rico\Projetos\pub-system\frontend\src\types\ranking.ts:1-64`

### 3.6 Migrations e Banco

- Diretório: `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations`
- Migration multi-tenant: `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations\1709766000000-MultiTenantFKsAndConstraints.ts:1-251`
- Migration fix CPF: `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations\1746180000000-FixClienteCpfUniqueGlobal.ts`
- Migration cargos: `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations\1707660000000-AddMissingCargoEnumValues.ts`
- Migration status tracking: `d:\Ficando_rico\Projetos\pub-system\backend\src\database\migrations\1750900000000-AddFuncionarioStatusTrackingFields.ts`

---

## 4. Conclusão

O módulo Garçom é funcional e já passou por correções importantes (WebSocket autenticado, anti-race, turno de 8h, isolamento por tenant). No entanto, ainda carrega dívidas técnicas significativas relacionadas a: (a) máquina de estados inexistente, (b) uso de `retiradoEm` como proxy de entrega em analytics/medalhas, (c) N+1 e filtros em JS, (d) correções runtime de `tenantId` e (e) TODOs em funcionalidades de gamificação. Os riscos de maior impacto são vazamento de dados, duplicidade de comandas e corrupção dos KPIs de performance. As melhorias sugeridas são classificadas para permitir execução gradual, priorizando segurança, performance e corretude de negócio.

---

**Próxima ação recomendada:** abrir PRs focados nos itens de prioridade alta (DT-2 a DT-5, DT-10) e adicionar testes de regressão para as transições de status e para o ranking/medalhas.
