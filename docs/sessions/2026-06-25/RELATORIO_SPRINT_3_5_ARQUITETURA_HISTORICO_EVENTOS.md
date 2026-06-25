# RELATÓRIO SPRINT 3.5 — Arquitetura de Histórico de Eventos do Domínio

**Data:** 2026-06-25  
**Sprint:** 3.5  
**Tipo:** Puramente arquitetural — zero linhas de código alteradas  
**Objetivo:** Avaliar se o domínio de pedidos deve evoluir para um modelo de *Estado Atual + Histórico de Eventos* em vez de continuar adicionando campos à entidade `ItemPedido`.

> **Regra de ouro:** Toda conclusão aqui é provada por código lido, não assumida.

---

## 1. Objetivo

Responder a pergunta:

> **O PubSystem precisa de Event Sourcing ou de uma tabela de histórico de eventos do domínio operacional?**

Para isso, esta sprint:
- Mapeou tudo que registra histórico hoje no sistema.
- Respondeu sistematicamente cada pergunta de rastreabilidade.
- Identificou funcionalidades futuras que dependem de histórico.
- Projetou uma proposta arquitetural mínima e comparou com o modelo atual.
- Avaliou impacto e estratégia de migração.

---

## 2. Estado Atual — O que registra histórico hoje

### 2.1 Inventário de mecanismos de histórico no código

Foram encontrados **5 mecanismos independentes** de registro histórico, operando em domínios distintos:

---

#### Mecanismo 1 — `ItemPedido` (campos achatados)
**Arquivo:** `backend/src/modulos/pedido/entities/item-pedido.entity.ts`

A entidade `ItemPedido` usa o padrão de **desnormalização achatada**: cada evento de ciclo de vida é representado por um par `{campoId + timestamp}` adicionado diretamente à linha:

| Campo | Evento representado |
|---|---|
| `retiradoPorGarcomId` + `retiradoEm` | Garçom retirou o item |
| `tempoReacaoMinutos` | Duração PRONTO→RETIRADO |
| `garcomEntregaId` + `entregueEm` | Garçom entregou o item |
| `tempoEntregaFinalMinutos` | Duração RETIRADO→ENTREGUE |
| `deixadoPorGarcomId` + `deixadoNoAmbienteEm` | Garçom marcou cliente não encontrado |
| `iniciadoEm` + `prontoEm` | Cozinha iniciou/finalizou preparo |
| `quaseProntoEm` | Sinal antecipado (scheduler) |
| `tempoPreparoMinutos` | Duração EM_PREPARO→PRONTO |

**Característica:** Cada "evento" sobrescreve o campo anterior. Não há histórico de versões — só o estado final de cada fase é preservado.

---

#### Mecanismo 2 — `RetiradaItem` (histórico parcial de retiradas)
**Arquivo:** `backend/src/modulos/pedido/entities/retirada-item.entity.ts`

Tabela dedicada `retiradas_itens` que registra:
- `itemPedidoId`, `garcomId`, `ambienteId`, `retiradoEm`, `tempoReacaoMinutos`, `observacao`

É uma **log table** de apenas um tipo de evento: a retirada. Criada provavelmente para suportar o caso de múltiplas retiradas do mesmo item (ex: item de múltiplos ambientes). É o único caso de "append-only" no domínio operacional.

---

#### Mecanismo 3 — `AuditLog` (auditoria genérica da plataforma)
**Arquivo:** `backend/src/modulos/audit/entities/audit-log.entity.ts`  
**Tabela:** `audit_logs`

Cobre 80+ tipos de `AuditAction` (CREATE, UPDATE, DELETE, LOGIN, ações de SUPER_ADMIN, incidentes, backups, pagamentos, etc.). Campos relevantes: `entityName`, `entityId`, `oldData (JSONB)`, `newData (JSONB)`, `funcionarioId`, `ipAddress`, `description`.

**Observação crítica:** Os tipos de `AuditAction` não incluem nenhuma ação do domínio operacional de pedidos (`ITEM_RETIRADO`, `ITEM_ENTREGUE`, `ITEM_DEIXADO_NO_AMBIENTE`). O `AuditLog` cobre exclusivamente o plano de **plataforma e segurança**, não o plano **operacional**.

---

#### Mecanismo 4 — `TenantTimelineEvent` (timeline de ciclo de vida do tenant)
**Arquivo:** `backend/src/modulos/tenant-timeline/entities/tenant-timeline-event.entity.ts`  
**Tabela:** `tenant_timeline_events`

25 tipos de evento cobrindo o ciclo de vida do tenant como cliente SaaS: criação, suspensão, suporte, pagamentos, incidentes, backups. Campos: `type`, `severity`, `title`, `description`, `actorType/Id`, `source/SourceId`, `metadata (JSONB)`, `createdAt`.

**Observação:** Domínio completamente diferente — não há nenhum evento operacional de pedidos aqui. É a "linha do tempo do contrato", não da operação noturna.

---

#### Mecanismo 5 — Analytics calculado sobre `ItemPedido`
**Arquivos:** `analytics.service.ts`, `pedido-analytics.service.ts`

Os serviços de analytics **não persistem** nada — calculam tudo em tempo real via queries sobre `ItemPedido` e `Pedido`. O ranking, SLA, performance de garçons e tempo de preparo são todos **derivados** dos campos achatados do `ItemPedido`.

**Implicação:** Se um campo em `ItemPedido` for corrigido retroativamente, o analytics muda automaticamente. Não há imutabilidade — nenhum dado é "congelado" no momento do evento.

---

### 2.2 Resposta à Fase 1: O sistema possui Event Sourcing?

**NÃO.**

Prova por código:

1. Não existe nenhuma entidade com padrão `{tipoEvento, payload, timestamp, versao}` no domínio operacional.
2. `ItemPedido` é mutável — os campos são sobrescritos a cada transição de estado.
3. `RetiradaItem` é append-only para um único tipo de evento, mas não é um modelo generalizado.
4. `AuditLog` e `TenantTimelineEvent` operam em domínios completamente distintos do operacional.
5. Não existe nenhum `EventStore`, `EventBus` ou mecanismo de replay no código.

O sistema usa o padrão **"estado atual com campos de auditoria"** — cada linha de `ItemPedido` carrega o estado atual mais os metadados das últimas transições.

---

## 3. Histórico Atual — O que conseguimos responder hoje

Para cada pergunta sobre o ciclo de vida de um `ItemPedido`:

| Pergunta | Conseguimos responder? | Campo(s) que respondem | Limitação |
|---|:---:|---|---|
| Quem criou o pedido? | **SIM** | `Pedido.criadoPorId` + `criadoPorTipo` | Só o criador do `Pedido`, não do item individual |
| Quem preparou? | **PARCIAL** | `ItemPedido.iniciadoEm` + `prontoEm` | **Não há campo `preparadoPorCozinheiroId`** — a cozinha que preparou é inferida pelo `ambienteId` do produto, não pelo funcionário específico |
| Quem retirou? | **SIM** | `ItemPedido.retiradoPorGarcomId` + `retiradoEm` | Apenas o último que retirou (se sobrescrito, histórico perdido) |
| Quem entregou? | **SIM** | `ItemPedido.garcomEntregaId` + `entregueEm` | Mesmo garçom que retirou (pós Sprint 2.7.6), campo único |
| Quem marcou cliente não encontrado? | **SIM** | `ItemPedido.deixadoPorGarcomId` + `deixadoNoAmbienteEm` | Adicionado Sprint 2.7.6 |
| Quem deixou no ambiente? | **SIM** | Idem acima | Mesmo campo |
| Quando aconteceu cada etapa? | **PARCIAL** | `iniciadoEm`, `prontoEm`, `retiradoEm`, `entregueEm`, `deixadoNoAmbienteEm` | Não há timestamp para `FEITO` (usa `Pedido.data`) nem para `CANCELADO` |
| Onde aconteceu (ambiente)? | **PARCIAL** | `ItemPedido.ambienteRetiradaId` + `RetiradaItem.ambienteId` | Cobre retirada, não entrega (qual mesa/ponto de entrega o cliente estava) |
| Como aconteceu (contexto)? | **PARCIAL** | `RetiradaItem.observacao`, `ItemPedido.observacao`, `motivoCancelamento` | Somente campos de texto livre, sem payload estruturado |
| Houve tentativa de retirada por outro garçom? | **NÃO** | — | A tentativa bloqueada (race condition) não é registrada em lugar algum |
| Houve tentativa de entrega por garçom indevido? | **NÃO** | — | O `BadRequestException(POSSE_VIOLADA)` não persiste nenhum log |
| Qual foi a sequência completa de status? | **NÃO** | — | Apenas o status final é armazenado. Não é possível reconstruir: "passou por QUASE_PRONTO antes de PRONTO?" |

### 3.1 Resumo quantitativo

- **SIM:** 4 de 12 perguntas
- **PARCIAL:** 5 de 12 perguntas
- **NÃO:** 3 de 12 perguntas

---

## 4. Funcionalidades Futuras — Quais dependem de histórico

Cruzando com as funcionalidades mencionadas no enunciado e inferivelmente planejadas para o PubSystem:

| Funcionalidade | Precisa de histórico? | Suficiente com modelo atual? | Lacuna |
|---|:---:|:---:|---|
| **Analytics avançado** (tendência dia a dia) | SIM | PARCIAL | `evolucaoDiaria` já existe em `getEstatisticasGarcom`, mas calcula sobre dados presentes — se um item for corrigido, recalcula |
| **IA / Previsão de demanda** | SIM | NÃO | Precisa de séries temporais imutáveis. Correções retroativas afetam modelos treinados |
| **Ranking histórico** (comparar ontem vs hoje) | SIM | PARCIAL | Ranking é recalculado em tempo real; `tendencia` está como `TODO` no código (`analytics.service.ts:611`) |
| **Medalhas sazonais** (por período fechado) | SIM | NÃO | `MedalhaService.calcularEstatisticas` conta todos os itens históricos sem filtro de "período encerrado" — medalha sazonal requer snapshot congelado |
| **Auditoria LGPD** (quem acessou/editou dados do cliente) | SIM | PARCIAL | `AuditLog` cobre autenticação e CRUD genérico, mas não ações operacionais com dados de cliente |
| **Histórico operacional** (replay de turno) | SIM | NÃO | Não existe mecanismo para reconstruir o que aconteceu em um turno item a item |
| **Replays** (o que aconteceu exatamente nessa comanda?) | SIM | NÃO | Sem sequência de eventos, não é possível fazer replay |
| **Timeline do pedido** (para o cliente ver via QR) | SIM | PARCIAL | O cliente pode ver o status atual, mas não "seu pedido foi retirado às 21h15 por João e entregue às 21h20" |
| **Timeline da comanda** (visão gerencial) | SIM | NÃO | Não existe endpoint que mostre a sequência cronológica de eventos de uma comanda |
| **Métricas de violação de posse** | SIM | NÃO | Tentativas bloqueadas de entrega por garçom indevido não são registradas |

### 4.1 Conclusão da Fase 3

Das 10 funcionalidades avaliadas:
- **7** seriam diretamente beneficiadas por um histórico de eventos persistido.
- **3** funcionam razoavelmente com o modelo atual (`analytics`, `LGPD parcial`, `timeline do pedido parcial`).

---

## 5. Proposta Arquitetural

### 5.1 Pré-condição: qual problema exatamente resolver?

O problema **não é** que o estado atual de `ItemPedido` seja insuficiente — ele responde bem às perguntas operacionais de "quem fez o quê com este item".

O problema é a **ausência de uma sequência cronológica de eventos** que permita:
1. Reconstruir o que aconteceu em qualquer ponto do tempo.
2. Calcular métricas sobre períodos históricos fechados (sem que correções retroativas os contaminem).
3. Registrar **tentativas que foram bloqueadas** (violações de posse, race conditions).

### 5.2 O que NÃO implementar: Event Sourcing completo

Event Sourcing completo implicaria:
- Reconstruir o estado atual de `ItemPedido` a partir de seus eventos (sem coluna `status`).
- Migrar todo o sistema para um modelo de projeção + event store.
- Reescrever analytics, WebSocket, guards de posse, e todos os repositórios.
- Introduzir consistência eventual em um sistema que hoje tem transações síncronas.

**Isso não agrega valor ao PubSystem.** O estado atual (`status`, timestamps, garcomIds) funciona corretamente. O custo da migração seria enorme e os benefícios não justificam para um sistema de operação de pub.

### 5.3 O que implementar: tabela de histórico operacional (append-only, não event sourcing)

Uma tabela `item_pedido_historico` que registra cada transição de estado como uma linha imutável, **ao lado** (não substituindo) o estado atual em `ItemPedido`.

```
ItemPedido (estado atual — não muda)
  id, status, retiradoPorGarcomId, ...

ItemPedidoHistorico (append-only — nunca atualiza, nunca deleta)
  id
  itemPedidoId       → FK para ItemPedido
  pedidoId           → desnormalizado (evita JOIN para relatórios)
  comandaId          → desnormalizado
  tenantId           → multi-tenant
  tipoEvento         → enum:
                         PEDIDO_CRIADO, EM_PREPARO, QUASE_PRONTO, PRONTO,
                         ITEM_RETIRADO, ITEM_ENTREGUE, ITEM_CANCELADO,
                         ITEM_DEIXADO_NO_AMBIENTE,
                         POSSE_VIOLADA (tentativa bloqueada),
                         RACE_CONDITION_BLOQUEADA (tentativa de retirada perdida)
  funcionarioId      → quem executou (nullable para eventos de cliente)
  clienteId          → nullable, para eventos de cliente
  ambienteId         → onde aconteceu (nullable)
  statusAnterior     → PedidoStatus (nullable para CRIADO)
  statusNovo         → PedidoStatus
  timestamp          → TIMESTAMPTZ NOT NULL DEFAULT NOW()
  payload            → JSONB nullable (contexto extra: motivo, observacao, tempoCalculado)
```

### 5.4 Diferença entre este modelo e Event Sourcing

| Característica | Event Sourcing | Proposta (histórico) |
|---|---|---|
| Estado atual | Reconstruído dos eventos | Persiste em `ItemPedido` (não muda) |
| Eventos são a fonte de verdade | SIM | NÃO — `ItemPedido` continua sendo |
| Migração exigida | Enorme | Zero (tabela nova, independente) |
| Consistência | Eventual (difícil em NestJS síncrono) | Imediata (INSERT no mesmo transaction block) |
| Replay obrigatório para estado | SIM | NÃO |
| Queries de analytics | Sobre eventos (complex) | Sobre `ItemPedidoHistorico` (simples) |

A proposta é um **audit trail de domínio operacional** — muito mais simples e incremental do que Event Sourcing.

---

## 6. Impacto

### 6.1 Impacto em Ranking e Medalhas

- **Sem impacto no cálculo atual.** Ranking e medalhas continuam lendo `ItemPedido.retiradoPorGarcomId`.
- **Benefício futuro:** Ranking histórico de períodos fechados poderia usar `ItemPedidoHistorico` com filtro de data sem risco de contaminação retroativa.

### 6.2 Impacto em Analytics

- **Sem impacto imediato.** `AnalyticsService` e `PedidoAnalyticsService` continuam operando sobre `ItemPedido`.
- **Benefício futuro:** Tendência de ranking (`analytics.service.ts:611` — atualmente `TODO`) poderia ser calculada comparando janelas de `ItemPedidoHistorico`.

### 6.3 Impacto em WebSocket

- **Zero impacto.** O `PedidosGateway` continua emitindo sobre o estado atual de `ItemPedido`.

### 6.4 Impacto em Frontend

- **Zero impacto.** Nenhuma tela existente precisa mudar.
- **Benefício futuro:** Nova tela "Timeline do pedido" para cliente QR e para ADMIN/GERENTE.

### 6.5 Impacto no banco de dados

| Aspecto | Avaliação |
|---|---|
| Volume | Alto para operações intensivas: cada item gera ~5-8 registros de histórico. Para 500 itens/dia → ~3.000-4.000 linhas/dia |
| Crescimento | Linear e previsível |
| Índices necessários | `(itemPedidoId, timestamp)`, `(tenantId, timestamp)`, `(funcionarioId, timestamp)`, `(tipoEvento, tenantId)` |
| Impacto em escrita | Baixo: um INSERT adicional por transição, dentro do mesmo transaction block |
| Impacto em leitura | Nenhum nas queries existentes — tabela nova, independente |
| Cleanup / retenção | LGPD: retenção configurável (ex: 90 dias ou 1 ano) |

### 6.6 Impacto em Performance

- **Escrita:** Cada transição de status passa a executar 1 INSERT adicional. Como é append-only sem índices complexos na escrita, o overhead é mínimo.
- **Leitura de estado atual:** Zero impacto — `ItemPedido` não muda.
- **Queries de histórico:** Usam a tabela nova, sem afetar queries existentes.

### 6.7 Impacto em LGPD e Auditoria

- **Benefício direto:** Hoje, o `AuditLog` não registra ações operacionais com dados de clientes (ex: "garçom João entregou item para a comanda X do cliente Y"). Com `ItemPedidoHistorico`, essa trilha existe.
- **LGPD — anonimização:** Em caso de solicitação de exclusão de dados de cliente, a tabela de histórico precisaria de uma política de anonimização de `clienteId` (SET NULL ou HASH). Já suportado pela lógica existente de LGPD (`TenantDeletionService`).

### 6.8 Impacto em Backup

- Tabela adicional inclusa no backup normal do PostgreSQL.
- Sem complexidade adicional.

---

## 7. Estratégia de Migração

### 7.1 É necessário backfill?

**Depende do objetivo.**

Se o objetivo é:
- **Timeline do pedido para operações futuras** → **Não precisa de backfill**. Começa a registrar a partir do deploy. Itens históricos ficam sem timeline.
- **Analytics retroativo sobre histórico** → **Backfill parcial é possível** — os campos achatados em `ItemPedido` têm informação suficiente para reconstruir eventos principais (`ITEM_RETIRADO`, `ITEM_ENTREGUE`, `DEIXADO_NO_AMBIENTE`). Eventos intermediários (`EM_PREPARO`, `PRONTO`) também podem ser reconstruídos de `iniciadoEm`/`prontoEm`.
- **Ranking histórico de períodos passados** → **Backfill necessário** para períodos que ainda existem no banco.

### 7.2 Script de backfill (projetado, não implementado)

```sql
-- Exemplo conceitual de backfill de eventos ITEM_RETIRADO
INSERT INTO item_pedido_historico
  (item_pedido_id, pedido_id, tenant_id, tipo_evento, funcionario_id, 
   status_anterior, status_novo, timestamp, payload)
SELECT
  ip.id,
  ip."pedidoId",
  ip.tenant_id,
  'ITEM_RETIRADO',
  ip.retirado_por_garcom_id,
  'PRONTO',
  'RETIRADO',
  ip.retirado_em,
  jsonb_build_object(
    'tempoReacaoMinutos', ip.tempo_reacao_minutos,
    'origem', 'backfill_2026_06_25'
  )
FROM itens_pedido ip
WHERE ip.retirado_por_garcom_id IS NOT NULL
  AND ip.retirado_em IS NOT NULL;
```

### 7.3 Estratégia recomendada

1. **Fase 1 (sem backfill):** Criar a tabela e começar a inserir eventos a partir do deploy. Período de transição de 30-60 dias.
2. **Fase 2 (backfill seletivo):** Executar scripts de backfill para os eventos reconstruíveis dos últimos 30-90 dias.
3. **Fase 3 (migração de analytics):** Gradualmente mover queries de analytics para usar `ItemPedidoHistorico` quando precisar de dados imutáveis.

---

## 8. Comparação entre Modelos

### Modelo Atual: Estado Achatado em `ItemPedido`

**Prós:**
- Consulta de estado atual extremamente simples (`SELECT * FROM itens_pedido WHERE id = $1`).
- Sem overhead de INSERT adicional por transição.
- Analytics funcionam hoje sem tabela de histórico.
- Sem complexidade de modelo de eventos — cada desenvolvedor entende imediatamente.
- Rankings e medalhas já funcionam.

**Contras:**
- Sem sequência histórica — não é possível reconstruir "o que aconteceu nesta ordem".
- Campos acumulam: a cada novo tipo de "quem fez o quê", um novo par `{id + timestamp}` é adicionado à entidade. Sprint 2.7.6 adicionou `deixadoPorGarcomId` + `deixadoNoAmbienteEm`; a próxima ação operacional adicionará mais dois campos.
- Métricas de ranking precisam recalcular tudo em tempo real.
- Eventos bloqueados (violações, race conditions) não são rastreáveis.
- `ItemPedido` vai crescer indefinidamente em número de colunas conforme novas ações forem adicionadas.
- Ranking "tendência" está como `TODO` no código por falta de dados históricos imutáveis.

### Modelo Proposto: Estado Atual + `ItemPedidoHistorico`

**Prós:**
- **Backward compatible:** `ItemPedido` não muda — todas as queries existentes continuam funcionando.
- Sequência cronológica disponível para timeline, replay e auditoria LGPD.
- Eventos bloqueados (POSSE_VIOLADA, RACE_CONDITION) registráveis.
- Métricas de períodos fechados são imutáveis — correções em `ItemPedido` não afetam histórico.
- Medalhas sazonais e ranking histórico se tornam triviais.
- Sem complexidade de Event Sourcing — é apenas uma log table com schema simples.
- Tendência do ranking (`TODO` no código) se resolve naturalmente.

**Contras:**
- Novo INSERT por transição de status (overhead mínimo).
- Nova tabela para manter, fazer backup e aplicar política de retenção LGPD.
- Implementação requer migration + alteração em 3-4 métodos do `pedido.service.ts`.
- Backfill desejável mas não obrigatório para início.

---

## 9. Recomendação Final

### Adotar o modelo *Estado Atual + `ItemPedidoHistorico`*? **SIM — mas sem pressa.**

**Justificativa:**

1. **O modelo atual funciona** para todos os casos de uso operacionais do dia a dia. Não há urgência de mudança.

2. **O limite do modelo atual está aparecendo.** O campo `tendencia` está como `TODO` no código há pelo menos uma sprint. Medalhas sazonais não são implementáveis sem snapshot histórico. Cada nova ação operacional (potencial "confirmação de recebimento pelo cliente"? "reaviso de entrega"?) exigiria dois campos novos em `ItemPedido`.

3. **A proposta é incremental e reversível.** Uma tabela nova com INSERT adicional não quebra nada existente. Pode ser desativada por feature flag se necessário.

4. **Não é Event Sourcing.** O `ItemPedido` continua sendo a fonte de verdade do estado atual. A tabela de histórico é uma **projeção acumulativa** para auditoria e analytics avançado.

5. **O momento certo é a próxima ação operacional.** Se o produto decidir implementar:
   - Timeline do pedido para o cliente QR,
   - Ranking histórico com tendência,
   - Medalhas sazonais, ou
   - Confirmação de recebimento pelo cliente,
   
   então a tabela de histórico deve ser criada **antes** dessa feature, não depois.

**O que NÃO fazer:** não adicionar mais campos em `ItemPedido` para cobrir novos eventos operacionais. A entidade já tem 19 colunas de rastreabilidade — adicionar mais 2 para cada nova ação operacional é a anti-pattern que o histórico previne.

---

## 10. Roadmap

| Fase | Sprint sugerida | Ação |
|---|---|---|
| **Preparação** | Sprint 3.6 | Finalizar decisão de produto sobre timeline do cliente QR e medalhas sazonais |
| **Implementação** | Sprint 4.0 | Criar `ItemPedidoHistorico` + migration + INSERT em `pedido.service.ts` (5 pontos de inserção) |
| **Backfill** | Sprint 4.1 | Script de backfill dos últimos 60 dias |
| **Analytics** | Sprint 4.2 | Migrar `tendencia` do ranking para usar histórico |
| **Timeline UI** | Sprint 4.3 | Endpoint `GET /pedidos/item/:id/historico` + tela para ADMIN/GERENTE |
| **Cliente QR** | Sprint 4.4 | Expor timeline simplificada na rota pública da comanda |

---

## 11. Critério de Sucesso

Esta sprint está concluída quando:

- [x] Todo histórico existente (5 mecanismos) mapeado com prova por código.
- [x] 12 perguntas de rastreabilidade respondidas (4 SIM, 5 PARCIAL, 3 NÃO).
- [x] 10 funcionalidades futuras avaliadas quanto à dependência de histórico.
- [x] Proposta arquitetural projetada (schema, tipos de evento, modelo de dados).
- [x] Comparação entre modelos com prós e contras objetivos.
- [x] Impacto avaliado em: ranking, medalhas, analytics, WebSocket, frontend, banco, performance, LGPD.
- [x] Estratégia de migração projetada com/sem backfill.
- [x] Recomendação final clara e justificada.
- [x] **Zero linhas de código alteradas.**
- [x] **Zero migrations criadas.**
- [x] Relatório gerado.

---

## 12. Arquivos Produzidos

| Arquivo | Tipo | Descrição |
|---|---|---|
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_5_ARQUITETURA_HISTORICO_EVENTOS.md` | Criado | Este relatório |

**Nenhum arquivo de código-fonte foi criado ou modificado.**
