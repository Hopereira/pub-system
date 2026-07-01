# Sprint 3.9.0 - Auditoria de Dominio: Retirada pelo Cliente no Ambiente de Preparo

**Data:** 2026-06-29  
**Tipo:** Auditoria apenas  
**Escopo:** Fluxos B e C de retirada pelo cliente no ambiente de preparo  
**Restricao:** Nenhuma alteracao de codigo, frontend, backend, testes, migration ou PR.

---

## 1. Conclusao Executiva

O sistema atual possui pecas importantes para suportar retirada pelo cliente:

- status `DEIXADO_NO_AMBIENTE`;
- endpoint `PATCH /pedidos/item/:id/cliente-retirou`;
- evento WebSocket `item_retirado_pelo_cliente`;
- campos de estado atual em `ItemPedido`;
- coluna operacional "Aguardando Retirada";
- conceito de ambiente/ponto de retirada via `Ambiente.isPontoDeRetirada`;
- tabela `RetiradaItem` para historico simples de retirada.

Porem, hoje o dominio nao separa corretamente:

- **entrega fisica pelo garcom**;
- **finalizacao por retirada do cliente no balcao**;
- **funcionario do ambiente que apenas entrega o item ao cliente no balcao**.

O metodo atual `marcarComoRetiradoPeloCliente` finaliza o item, mas grava `garcomEntregaId = executorId` e `Pedido.entreguePorId = executorId`. Isso contamina ranking, medalhas e estatisticas se o executor for `BARTENDER`, `COZINHEIRO` ou `COZINHA`.

Portanto:

### Cenario B

**E impossivel implementar corretamente Fluxos B e C sem uma evolucao minima de dominio/regra de servico.**

Essa evolucao nao precisa, necessariamente, criar migration, status novo ou endpoint novo. Mas precisa impedir que "cliente retirou no balcao" seja persistido como "entrega do garcom" em `garcomEntregaId`.

---

## 2. Situacao Atual

### Fluxo A - Entrega tradicional

Fluxo atual suportado:

```text
PRONTO
  -> RETIRADO
  -> ENTREGUE
```

Responsavel:

- `retiradoPorGarcomId`: garcom que retirou no ambiente.
- `garcomEntregaId`: garcom que entregou ao cliente.
- `entregueEm`: timestamp de entrega.
- `tempoEntregaFinalMinutos`: tempo entre retirada e entrega.

Regra estabilizada:

- apenas o garcom que retirou pode entregar.

Evidencias:

- `marcarComoEntregue` exige status `RETIRADO` e valida posse por `retiradoPorGarcomId`.
- `ItemPedido.garcomEntregaId` existe como autoria de entrega.
- Analytics, ranking e medalhas usam `garcomEntregaId`.

### Fluxo B - Cliente nao encontrado

Fluxo atual parcial:

```text
RETIRADO
  -> DEIXADO_NO_AMBIENTE
  -> ENTREGUE
```

O endpoint `PATCH /pedidos/item/:id/cliente-retirou` existe e faz `DEIXADO_NO_AMBIENTE -> ENTREGUE`.

Limitacoes atuais:

- Controller permite apenas `ADMIN` e `GARCOM`.
- Service exige que o executor seja o mesmo `deixadoPorGarcomId`.
- Service grava `garcomEntregaId = executorId`.
- Se liberar `BARTENDER/COZINHEIRO` sem ajustar a regra, tera 403 removido, mas caira em `POSSE_VIOLADA` ou contaminara `garcomEntregaId`.

### Fluxo C - Cliente ja escolheu retirar no balcao

Fluxo desejado:

```text
Pedido
  -> Cozinha/Bar
  -> Aguardando retirada
  -> Cliente vai ao ambiente
  -> Funcionario entrega
  -> ENTREGUE
```

Hoje nao existe transicao dedicada para:

```text
PRONTO -> ENTREGUE por retirada do cliente no balcao
```

A rota generica `PATCH /pedidos/item/:id/status` bloqueia transicoes para `RETIRADO`, `ENTREGUE` e `DEIXADO_NO_AMBIENTE`, exigindo endpoints especificos. O endpoint `cliente-retirou` hoje aceita somente `DEIXADO_NO_AMBIENTE`.

---

## 3. Respostas Obrigatorias

### 1. Hoje existe conceito de Retirada pelo Cliente diferente de Entrega do Garcom?

Parcialmente.

Existe:

- endpoint `cliente-retirou`;
- evento `item_retirado_pelo_cliente`;
- textos de UI "Aguardando retirada pelo cliente";
- portal cliente mostrando `RETIRAR`.

Mas o estado persistido ainda usa `garcomEntregaId` e `Pedido.entreguePorId`, que pertencem ao conceito de entrega por funcionario/garcom. Nao ha campo ou tipo estruturado que diferencie "retirada pelo cliente" de "entrega do garcom" no estado final do item.

### 2. Hoje `garcomEntregaId` representa entrega fisica ou finalizacao do pedido?

Na pratica, representa **finalizacao/entrega registrada** do item.

No dominio documentado, `garcomEntregaId + entregueEm` significa "entrega do item ao cliente". No codigo atual, tanto `marcarComoEntregue` quanto `marcarComoRetiradoPeloCliente` gravam `garcomEntregaId = executorId`.

Isso faz o campo acumular duas semanticas:

- entrega tradicional pelo garcom;
- finalizacao do item quando cliente retirou.

Essa sobrecarga e segura somente enquanto o executor for realmente `GARCOM`. Ela deixa de ser segura se o executor for `BARTENDER` ou `COZINHEIRO`.

### 3. Analytics assume que `garcomEntregaId` sempre e um GARCOM?

Sim, os nomes, endpoints e calculos assumem garcom.

Locais identificados:

- `backend/src/modulos/analytics/analytics.service.ts`
  - `getRankingGarcons`: agrupa por `item.garcomEntrega`.
  - pontuacao: `totalEntregas * 10`.
  - bonus de entregas rapidas e SLA.
  - `getEstatisticasGarcom`: filtra `status = ENTREGUE` e `garcomEntregaId = garcomId`.

- `backend/src/modulos/medalha/medalha.service.ts`
  - `calcularEstatisticas`: filtra `status = ENTREGUE` e `garcomEntregaId = garcomId`.
  - medalhas `VELOCISTA`, `MARATONISTA` e `ROOKIE` usam esses totais.

- Frontend:
  - tela de garcom filtra entregues por `item.garcomEntregaId === user.id`;
  - pagina de pedidos prontos filtra entregues por `garcomEntregaId`;
  - ranking de garcons consome endpoints baseados nesse conceito.

Impacto: se `garcomEntregaId` receber `BARTENDER/COZINHEIRO`, o ranking de garcons passa a incluir ou tentar incluir funcionarios de preparo como entregadores.

### 4. Existe campo reutilizavel para registrar Funcionario do ambiente sem criar migration?

Nao existe campo semanticamente correto em `ItemPedido`.

Campos existentes:

- `retiradoPorGarcomId`: semanticamente garcom que retirou.
- `garcomEntregaId`: semanticamente garcom/entregador do item.
- `deixadoPorGarcomId`: garcom que declarou cliente nao encontrado.
- `Pedido.entreguePorId`: funcionario que finalizou pedido quando todos os itens foram entregues.

`Pedido.entreguePorId` e `ItemPedido.garcomEntregaId` aceitam FK para `Funcionario`, mas reutiliza-los para funcionario do ambiente contamina semantica e metricas.

Sem migration, a alternativa de menor risco e nao registrar o funcionario do ambiente em `garcomEntregaId`, e usar somente evento/log/historico simples se a rastreabilidade detalhada nao for requisito imediato.

### 5. `RetiradaItem` consegue registrar "Cliente retirou no balcao" sem alteracao?

Tecnicamente, sim, mas semanticamente de forma imperfeita.

A tabela possui:

- `itemPedidoId`;
- `garcomId`;
- `ambienteId`;
- `retiradoEm`;
- `tempoReacaoMinutos`;
- `observacao`.

Ela nao possui:

- tipo de evento;
- `funcionarioId` generico;
- `clienteId`;
- status anterior/novo;
- campo especifico para "cliente retirou".

Como `garcomId` referencia `Funcionario`, um `BARTENDER` ou `COZINHEIRO` poderia ser salvo ali do ponto de vista tecnico, mas o nome da coluna e da relacao continua sendo `garcom`. A unica forma de diferenciar sem migration seria via `observacao`, por exemplo `CLIENTE_RETIROU_BALCAO`, o que e fraco para relatorios estruturados.

### 6. Existe historico operacional que ja comporte esse evento?

Parcialmente.

Historicos existentes:

- campos achatados em `ItemPedido`;
- `RetiradaItem`;
- logs de aplicacao;
- WebSocket;
- documentos ADR apontando para futuro `ItemPedidoHistorico`.

Nenhum historico atual registra de forma estruturada:

- tipo de evento `CLIENTE_RETIROU_NO_BALCAO`;
- funcionario de preparo que entregou;
- cliente que retirou;
- status anterior e novo em tabela append-only.

A ADR-0001 define que, quando houver necessidade real de historico operacional estruturado, o caminho correto sera `ItemPedidoHistorico` append-only, sem Event Sourcing.

### 7. WebSocket ja suporta esse fluxo?

Parcialmente.

Eventos existentes reutilizaveis:

- `status_atualizado`;
- `pedido_item_status_atualizado`;
- `item_retirado_pelo_cliente`;

Para atualizar telas e portal do cliente, reaproveitar esses eventos e suficiente.

Limite atual:

- payload de `item_retirado_pelo_cliente` ainda carrega campos `garcom`, `garcomId`, `garcomNome`.
- Se o executor for funcionario de ambiente, o nome do payload fica semanticamente errado.

Conclusao: WebSocket pode ser reaproveitado para o estado `ENTREGUE`, mas a semantica do payload precisaria cuidado se o ator nao for garcom.

### 8. Portal Cliente precisa mudar?

Nao para o estado final.

Hoje o portal:

- mostra alerta quando item esta `DEIXADO_NO_AMBIENTE`;
- mostra badge `RETIRAR`;
- quando o item virar `ENTREGUE`, deixa de cair nesse alerta e segue status comum.

Para Fluxo B, basta receber `ENTREGUE` como hoje.

Para Fluxo C, se o produto ja esta aguardando retirada no balcao enquanto `PRONTO`, pode haver necessidade de texto/UX, mas nao de mudanca estrutural para finalizar; o portal apenas precisa refletir `ENTREGUE`.

### 9. Quais metricas seriam contaminadas se `garcomEntregaId` recebesse `BARTENDER` ou `COZINHEIRO`?

Metricas contaminadas:

- ranking de garcons por total de entregas;
- pontuacao por entrega (`totalEntregas * 10`);
- bonus por entregas rapidas;
- percentual SLA calculado sobre `tempoReacaoMinutos`;
- tempo medio de entrega final;
- estatisticas individuais do garcom;
- medalhas `VELOCISTA`, `MARATONISTA`, `ROOKIE`;
- tela de entregas do garcom;
- qualquer relatorio que agrupe `garcomEntrega`.

Tambem ha contaminacao semantica em:

- `Pedido.entreguePorId`;
- logs "Garcom: nome";
- payload WebSocket com `garcomId`.

### 10. E possivel implementar "Cliente retirou" sem tocar Ranking, Medalhas, SLA e Analytics?

Sim, mas somente se a implementacao nao gravar `BARTENDER/COZINHEIRO` em `garcomEntregaId` nem em `Pedido.entreguePorId` como se fosse garcom.

O caminho seguro exige:

- manter `marcar-entregue` intocado para Fluxo A;
- tratar "cliente retirou" como finalizacao operacional diferente;
- atualizar `status = ENTREGUE` e `entregueEm`;
- emitir eventos existentes;
- nao creditar a retirada ao ranking de garcom;
- se registrar historico sem migration, usar `RetiradaItem.observacao` com muito cuidado e sabendo que e semanticamente fraco.

---

## 4. Estruturas Reutilizaveis

### Estado atual

- `ItemPedido.status`
- `ItemPedido.entregueEm`
- `ItemPedido.tempoEntregaMinutos`
- `ItemPedido.tempoEntregaFinalMinutos`
- `Pedido.status`
- `Pedido.entregueEm`
- `Pedido.tempoTotalMinutos`

### Fluxo existente

- `PATCH /pedidos/item/:id/cliente-retirou`
- `PedidoService.marcarComoRetiradoPeloCliente`
- `pedidoService.clienteRetirouItem`

### Exibicao operacional

- coluna "Aguardando Retirada" em `OperacionalClientPage`;
- `PedidoCard` operacional;
- `PedidoProntoCard`;
- secao "Aguardando retirada pelo cliente" na tela do garcom;
- portal cliente com alerta `RETIRAR`.

### WebSocket

- `status_atualizado`;
- `pedido_item_status_atualizado`;
- `item_retirado_pelo_cliente`.

### Historico simples

- `RetiradaItem`, com limitacao semantica.

### Configuracao existente

- `Ambiente.isPontoDeRetirada`, que ja modela ambientes onde clientes podem retirar pedidos.

---

## 5. Estruturas Que Nao Devem Ser Alteradas

- `marcarComoEntregue`: deve continuar sendo Fluxo A, entrega tradicional pelo garcom.
- `retirarItem`: deve continuar sendo retirada pelo garcom com posse.
- `deixarNoAmbiente`: deve continuar exigindo `RETIRADO` e posse do garcom.
- `retiradoPorGarcomId`: nao deve ser usado para funcionario do ambiente.
- `deixadoPorGarcomId`: nao deve ser sobrescrito pelo funcionario do ambiente.
- ranking, medalhas, SLA e analytics: nao devem ser adaptados para aceitar bartender/cozinheiro como garcom.
- WebSocket: pode ser reaproveitado, mas nao deve ter evento novo sem necessidade.
- status enum: nao ha evidencia de necessidade de status novo para uma primeira implementacao.
- migrations: nao sao necessarias para uma primeira correcao se a rastreabilidade estruturada do funcionario do ambiente nao for requisito.

---

## 6. Riscos de Reutilizacao Incorreta

### R1 - Contaminar ranking

Se `garcomEntregaId = bartenderId`, o ranking de garcons pode contar bartender como entregador.

### R2 - Contaminar medalhas

Medalhas calculadas por `garcomEntregaId` podem ser concedidas por retirada no balcao.

### R3 - Contaminar SLA

`tempoReacaoMinutos` e `tempoEntregaFinalMinutos` podem ser atribuidos ao funcionario errado.

### R4 - Quebrar posse do garcom

Remover a validacao de posse indiscriminadamente enfraquece a regra estabilizada da Sprint 2.7.6.

### R5 - Misturar Fluxo A e Fluxo B/C

Usar `marcar-entregue` para balcao criaria ambiguidade entre entrega tradicional e retirada pelo cliente.

### R6 - Historico fraco

Usar `RetiradaItem.observacao` como tipo de evento funciona apenas como trilha textual. Nao serve bem para relatorio estruturado futuro.

### R7 - Payload WebSocket semanticamente errado

Evento `item_retirado_pelo_cliente` carrega `garcomId`/`garcomNome`; se o executor for preparo, a UI pode exibir nomenclatura incorreta.

---

## 7. Menor Implementacao Possivel - Conceitual

Sem codigo nesta auditoria.

### Para Fluxo B

Reaproveitar `PATCH /pedidos/item/:id/cliente-retirou`, mas evoluir a regra para:

1. aceitar operador de ambiente autorizado apenas para este endpoint;
2. aceitar item `DEIXADO_NO_AMBIENTE`;
3. nao exigir que o executor seja `deixadoPorGarcomId` quando a acao for feita por funcionario do ambiente;
4. preservar `deixadoPorGarcomId` como garcom que tentou entregar;
5. marcar `status = ENTREGUE` e `entregueEm`;
6. nao gravar `garcomEntregaId` com bartender/cozinheiro;
7. emitir `item_retirado_pelo_cliente` e `pedido_item_status_atualizado`;
8. opcionalmente registrar `RetiradaItem` com `observacao = CLIENTE_RETIROU_BALCAO`, sabendo da limitacao semantica.

### Para Fluxo C

Reaproveitar a tela operacional e o conceito de item `PRONTO` como aguardando retirada no ambiente, desde que o produto/comanda esteja em modo de retirada.

Menor regra conceitual:

1. permitir a mesma acao "Cliente retirou" para item `PRONTO` quando o contexto indicar retirada no balcao;
2. marcar `status = ENTREGUE` e `entregueEm`;
3. nao passar por `RETIRADO`;
4. nao preencher `retiradoPorGarcomId`;
5. nao preencher `garcomEntregaId` com funcionario de preparo;
6. emitir eventos existentes.

Se o produto exigir autoria operacional estruturada do funcionario de ambiente, entao sera necessaria evolucao futura com `ItemPedidoHistorico` ou campo proprio. Pela regra desta auditoria, isso deve ser documentado, nao implementado preventivamente.

---

## 8. Evidencias Tecnicas

### Backend

- `PedidoController` define `cliente-retirou` com roles `ADMIN` e `GARCOM`.
- `marcarComoRetiradoPeloCliente` aceita somente `DEIXADO_NO_AMBIENTE`.
- `marcarComoRetiradoPeloCliente` valida posse por `deixadoPorGarcomId`.
- `marcarComoRetiradoPeloCliente` grava `garcomEntregaId = executorId`.
- `marcarComoRetiradoPeloCliente` grava `Pedido.entreguePorId = executorId` quando todos os itens finalizam.
- `RetiradaItem` tem `garcomId`, `ambienteId`, `retiradoEm`, `tempoReacaoMinutos`, `observacao`.
- `Ambiente` possui `isPontoDeRetirada`.

### Frontend

- `pedidoService.clienteRetirouItem` ja chama `PATCH /pedidos/item/:id/cliente-retirou`.
- Tela do garcom possui botao "Cliente retirou".
- Tela operacional possui coluna "Aguardando Retirada", mas sem botao de finalizacao.
- Portal cliente mostra `RETIRAR` para `DEIXADO_NO_AMBIENTE`.
- Tela operacional mostra `PRONTO` como "Disponivel para retirada".

### Documentacao

- ADR-0001 define `ItemPedido` como fonte da verdade do estado atual.
- ADR-0001 rejeita Event Sourcing.
- ADR-0001 orienta criar `ItemPedidoHistorico` apenas quando houver funcionalidade concreta.
- Sprint 2.7.6 estabilizou posse do garcom.
- Sprint 3.7.2 estabilizou autoria pelo JWT.
- Sprint 3.8.x estabilizou fluxos relacionados sem alterar regra de entrega.

---

## 9. Decisao da Auditoria

### Cenario B

**E impossivel sem evolucao do dominio/regra.**

Justificativa tecnica:

1. O endpoint existente finaliza `DEIXADO_NO_AMBIENTE`, mas ainda pressupoe garcom no controller, na posse e na persistencia.
2. A tela Bar/Cozinha e acessada por `COZINHA`, `COZINHEIRO` e `BARTENDER`, que hoje recebem 403 nesse endpoint.
3. Mesmo liberando roles, a validacao de posse bloqueia quem nao for o garcom que deixou o item.
4. Mesmo removendo o bloqueio, gravar `garcomEntregaId` com funcionario de preparo contamina ranking, medalhas, SLA e analytics.
5. Fluxo C ainda nao tem regra de transicao `PRONTO -> ENTREGUE` por retirada do cliente.

### Evolucao minima recomendada

Evoluir apenas a regra de `cliente-retirou`, mantendo estruturas existentes e evitando migration:

- manter `marcar-entregue` como fluxo exclusivo do garcom;
- reutilizar `cliente-retirou` como fluxo de retirada pelo cliente;
- permitir roles de preparo somente nesse endpoint, se produto confirmar;
- tratar `DEIXADO_NO_AMBIENTE -> ENTREGUE` e, para Fluxo C, `PRONTO -> ENTREGUE` quando for retirada no balcao;
- nao creditar retirada do cliente em `garcomEntregaId`;
- reaproveitar WebSocket existente;
- documentar limitacao de historico se usar `RetiradaItem.observacao`.

Se a regra exigir rastrear o funcionario do ambiente de forma estruturada e consultavel, a evolucao correta passa a ser criar historico operacional conforme ADR-0001, nao adicionar mais colunas soltas em `ItemPedido`.

---

## 10. Resposta ao Criterio de Aceite

### Cenario B

**E impossivel implementar corretamente os Fluxos B e C sem evolucao minima do dominio/regra atual.**

Nao e necessaria uma nova arquitetura.  
Nao e necessario Event Sourcing.  
Nao ha evidencia de necessidade imediata de novo status ou migration.  
Mas e necessario separar semanticamente "retirada pelo cliente no balcao" de "entrega do garcom", porque o reaproveitamento direto de `garcomEntregaId` com `BARTENDER/COZINHEIRO` contamina ranking, medalhas, SLA e analytics.
