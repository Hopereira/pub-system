# ADR-0001 — Estado Atual + Histórico Operacional

**Status:** Accepted  
**Data:** 2026-06-25  
**Sprint:** 3.6  
**Responsável:** Arquitetura de Domínio — PubSystem  
**Escopo:** Ciclo de vida de `ItemPedido` e futuras necessidades de rastreabilidade operacional

---

## Contexto

### Como `ItemPedido` funciona hoje

A entidade `ItemPedido` (`backend/src/modulos/pedido/entities/item-pedido.entity.ts`) é a fonte de verdade do estado atual de cada item de pedido. O ciclo de vida está consolidado em:

```
FEITO
  ↓
EM_PREPARO
  ↓
QUASE_PRONTO
  ↓
PRONTO
  ↓
RETIRADO
  ├── ENTREGUE
  └── DEIXADO_NO_AMBIENTE
```

Para registrar *quem* executou *o quê* e *quando*, o sistema usa o padrão de **campos achatados**: cada evento relevante vira um par `{responsávelId + timestamp}` adicionado diretamente à linha. Exemplos:

| Campo | O que registra |
|---|---|
| `retiradoPorGarcomId` + `retiradoEm` | Retirada do item por um garçom |
| `garcomEntregaId` + `entregueEm` | Entrega do item ao cliente |
| `deixadoPorGarcomId` + `deixadoNoAmbienteEm` | Marcação de cliente não encontrado |
| `iniciadoEm` + `prontoEm` | Preparo na cozinha/bar |
| `tempoReacaoMinutos` / `tempoEntregaFinalMinutos` | Métricas derivadas dos timestamps |

Esse modelo é suficiente para a operação atual. Ele responde "quem fez o quê com este item agora" e mantém o ranking, medalhas e SLA funcionando sem tabelas adicionais.

### O sistema não utiliza Event Sourcing

Foram auditados 5 mecanismos de histórico no sistema (`backend/src/modulos/*/entities/audit-log.entity.ts`, `tenant-timeline-event.entity.ts`, `retirada-item.entity.ts`, `item-pedido.entity.ts`, analytics), e nenhum deles implementa Event Sourcing completo:

- Não existe um event store como fonte de verdade.
- O estado atual de `ItemPedido` é mutável e diretamente persistido, não reconstruído a partir de eventos.
- Não existe mecanismo de replay para reidratar o estado de uma comanda ou de um item.
- `AuditLog` e `TenantTimelineEvent` registram ações de plataforma/SaaS, não ações operacionais de pedido.

### Limitações atuais

1. **Crescimento indefinido da entidade.** A cada nova ação operacional com rastreabilidade (ex: confirmação de recebimento pelo cliente, reentrega, troca de garçom), mais dois ou três campos são adicionados a `ItemPedido`. A entidade já acumula dezenas de colunas de rastreabilidade.
2. **Sem sequência de eventos.** Não é possível responder "este item passou por QUASE_PRONTO antes de PRONTO?" ou "houve uma tentativa de retirada fracassada?".
3. **Sem histórico imutável de períodos fechados.** Correções retroativas em `ItemPedido` (por exemplo, para corrigir um garçom errado) alteram métricas de ranking e analytics já computados.
4. **Sem registro de eventos bloqueados.** Tentativas de entrega por outro garçom (`POSSE_VIOLADA`) e race conditions de retirada não são persistidas.

### Necessidades futuras identificadas

As seguintes funcionalidades dependem, total ou parcialmente, de um histórico operacional:

- Timeline do pedido para o cliente via QR code
- Replay operacional de uma comanda (visão gerencial)
- Ranking histórico com tendência (`analytics.service.ts:611` — atualmente `TODO`)
- Medalhas sazonais / por período fechado
- IA / previsão de demanda sobre séries temporais imutáveis
- Auditoria LGPD sobre ações operacionais com dados de clientes

---

## Problema

**Por que continuar adicionando colunas em `ItemPedido` é uma má estratégia?**

A entidade `ItemPedido` é hoje uma representação de **estado atual** com **rastreabilidade achatada**. O crescimento ocorre da seguinte forma:

```
retiradoPorGarcomId + retiradoEm          (Sprint 2.x)
garcomEntregaId + entregueEm              (Sprint 2.x)
deixadoPorGarcomId + deixadoNoAmbienteEm    (Sprint 2.7.6)
proximoEventoXId + proximoEventoXEm         (Sprint futura)
...
```

Cada novo evento operacional exige:
- Nova coluna na entidade
- Nova migration no banco
- Ajuste em DTOs, analytics, e possivelmente WebSocket
- Aumento da carga cognitiva para ler e manter a entidade

Esse padrão não escala de forma saudável. A entidade tende a virar um "Deus da Rastreabilidade" (God Object de auditoria), misturando estado atual e eventos históricos na mesma linha. Além disso, ele não responde a eventos de transição ("como passou de A para B?") — apenas ao estado final.

---

## Decisão

### Registro oficial

O PubSystem adota o modelo:

```
┌─────────────────┐     ┌──────────────────────────────┐
│  Estado Atual   │  +  │  Histórico Operacional       │
│  ItemPedido     │     │  ItemPedidoHistorico        │
└─────────────────┘     └──────────────────────────────┘
```

Com as seguintes regras imutáveis:

1. **`ItemPedido` continua sendo a fonte da verdade do estado atual.** Nenhuma consulta operacional será reescrita para depender exclusivamente de `ItemPedidoHistorico`.
2. **Não se usa replay para montar o estado atual.** O estado atual é lido diretamente de `ItemPedido`.
3. **Event Sourcing completo é rejeitado.** Não se reconstruirá o estado atual a partir de eventos, nem se introduzirá consistência eventual obrigatória no fluxo operacional síncrono.
4. **Quando houver necessidade real de histórico de eventos operacionais**, será criada a tabela `ItemPedidoHistorico` (ou nome semelhante aprovado em ADR futura), no padrão **append-only** e **na mesma transação** da alteração de estado.
5. **A tabela `ItemPedidoHistorico` nunca será a fonte de verdade do estado atual.** Ela será uma projeção auditável e analítica dos eventos.

### Schema de referência (para ADR futura de implementação)

```
item_pedido_historico
  id                  uuid PK
  itemPedidoId        uuid FK not null
  pedidoId            uuid (desnormalizado)
  comandaId           uuid (desnormalizado)
  tenantId            uuid not null
  tipoEvento          enum not null
    (PEDIDO_CRIADO, EM_PREPARO, QUASE_PRONTO, PRONTO,
     ITEM_RETIRADO, ITEM_ENTREGUE, ITEM_CANCELADO,
     ITEM_DEIXADO_NO_AMBIENTE,
     POSSE_VIOLADA, RACE_CONDITION_BLOQUEADA)
  funcionarioId       uuid (nullable)
  clienteId           uuid (nullable)
  ambienteId          uuid (nullable)
  statusAnterior      enum (nullable)
  statusNovo          enum (nullable)
  timestamp           timestamptz not null
  payload             jsonb (nullable)
```

Este schema é **referencial**. A ADR de implementação definitiva pode refiná-lo, mas não pode alterar os princípios: append-only, independente do estado atual, sem replay.

---

## Consequências

### Positivas

- **Simplicidade.** O estado atual continua simples de consultar e atualizar. A tabela de histórico é uma preocupação separada.
- **Baixo risco.** Não é preciso reescrever `pedido.service.ts`, analytics, WebSocket, ranking ou medalhas. A mudança é incremental.
- **Analytics futuros.** Métricas de períodos fechados podem ser calculadas a partir de uma tabela imutável.
- **Timeline do pedido.** É possível mostrar ao cliente "seu item foi retirado às 21h15 por João e entregue às 21h20" sem alterar o estado atual.
- **Replay operacional.** ADMIN/GERENTE poderão reconstruir a sequência de eventos de uma comanda sem reconstruir o estado.
- **Medalhas sazonais.** Medals por período fixo (ex: "melhor garçom de junho") podem ser calculadas sobre um snapshot imutável.
- **Ranking histórico.** A tendência de ranking (subindo/descendo) pode ser computada comparando janelas históricas.
- **Auditoria LGPD.** Ações operacionais com dados de clientes passam a ser rastreáveis de forma estruturada.

### Negativas

- **INSERT adicional.** Cada transição de estado passa a executar um INSERT extra na mesma transação. Overhead pequeno, mas existente.
- **Nova tabela.** Mais uma tabela para manter, fazer backup, indexar e aplicar política de retenção.
- **Retenção LGPD.** A tabela de histórico terá dados de clientes; será necessário definir período de retenção e processo de anonimização/exclusão.
- **Possível divergência.** Se o INSERT de histórico falhar silenciosamente (ou for esquecido), o estado atual e o histórico podem divergir. Deve ser garantido que ambos ocorram na mesma transação.

---

## Alternativas Consideradas

### Event Sourcing completo

**Rejeitado.**

Justificativa técnica:

1. **Custo de migração desproporcional.** Seria necessário remover a coluna `status` de `ItemPedido`, reconstruir o estado a partir de eventos, reescrever todos os repositórios, services, DTOs e testes.
2. **Consistência eventual incompatível.** O sistema opera com transações síncronas (WebSocket, entrega, posse). Event Sourcing introduziria complexidade em garantias de consistência que hoje são imediatas.
3. **Overhead de modelo mental.** Todo desenvolvedor precisaria entender projeções, event store, snapshots, versionamento. Isso não agrega valor ao domínio de pub.
4. **Benefícios não justificam.** A única necessidade real é de uma **trilha de auditoria operacional** e **séries temporais imutáveis** — não de reconstrução de estado a partir de eventos.

**Conclusão:** Event Sourcing é um padrão válido, mas não é a ferramenta certa para o problema do PubSystem. A solução mais simples (histórico append-only) resolve todos os gaps identificados.

### Continuar adicionando colunas em `ItemPedido`

**Rejeitado.**

Justificativa:

1. A entidade já acumula muitas colunas de rastreabilidade. A cada novo evento, a tabela cresce.
2. O padrão não registra transições intermediárias nem eventos bloqueados.
3. Dificulta analytics sobre períodos fechados (dados mutáveis).
4. Gera complexidade cognitiva para novos desenvolvedores e aumenta o risco de regressões.

---

## Critérios para Implementação

A tabela `ItemPedidoHistorico` **somente poderá ser criada** quando existir uma funcionalidade concreta que dependa dela. Não será criada "por prevenção" ou "porque pode ser útil no futuro".

Funcionalidades que justificam a criação:

- Timeline do pedido para o cliente QR
- Replay operacional de comanda
- Ranking histórico com tendência
- Medalhas por temporada / período fechado
- IA / previsão de demanda sobre séries temporais
- Auditoria LGPD obrigatória de ações operacionais

A ADR de implementação (ex: `ADR-00XX`) deverá referenciar esta ADR-0001 e explicar qual funcionalidade acionou a criação da tabela.

---

## Fonte da Verdade

```
Estado Atual
  ↓ ItemPedido

Histórico Operacional
  ↓ ItemPedidoHistorico (quando criado)

Analytics (hoje)
  ↓ ItemPedido

Analytics (futuro)
  ↓ Preferencialmente ItemPedido
  ↓ Migrar para ItemPedidoHistorico quando o benefício for real
```

O estado atual nunca deixa de ser a fonte de verdade. A tabela de histórico será uma projeção auditável. A migração de analytics para histórico será gradual e justificada caso a caso.

---

## Roadmap

Sprint 4.x (sem datas definidas):

- Decidir qual funcionalidade aciona a criação de `ItemPedidoHistorico`.
- Criar migration e entidade.
- Inserir eventos nas transições de `ItemPedido` dentro da mesma transação do `pedido.service.ts`.
- Opcional: backfill seletivo de eventos reconstruíveis a partir dos campos achatados existentes.
- Implementar a primeira funcionalidade consumidora (timeline, ranking histórico, ou medalhas sazonais).

---

## Referências

- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` — entidades, state machine, endpoints e WebSocket
- `docs/current/REGRAS_NEGOCIO.md` — regras do domínio de pedidos
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_0_AUDITORIA_SISTEMICA_DOMINIO.md` — estado do sistema pós Sprint 3.0
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_5_ARQUITETURA_HISTORICO_EVENTOS.md` — análise que originou esta ADR
- `backend/src/modulos/pedido/entities/item-pedido.entity.ts` — prova do modelo atual de campos achatados
- `backend/src/modulos/pedido/pedido.service.ts` — onde as transições de estado ocorrem
- `backend/src/modulos/audit/entities/audit-log.entity.ts` — auditoria de plataforma (não operacional)
- `backend/src/modulos/tenant-timeline/entities/tenant-timeline-event.entity.ts` — timeline do tenant SaaS (não operacional)
- `backend/src/modulos/analytics/analytics.service.ts` — ranking com tendência como `TODO`

---

## Revisão e Changelog

| Data | Versão | Alteração | Autor |
|---|---|---|---|
| 2026-06-25 | 1.0 | ADR criada e aceita | Arquitetura — Sprint 3.6 |
