# RELATORIO_SPRINT_2_7_2 — Auditoria de Domínio: Localização, Entrega e Jornadas

**Data:** 2026-06-24
**Sprint:** 2.7.2 — Auditoria Completa do Domínio Operacional
**Tipo:** Auditoria pura (sem alterações de código, testes, migração ou infra)
**Status:** FINALIZADO
**Fontes:** Código-fonte real (backend + frontend), docs/current/REGRAS_NEGOCIO.md, docs/personas/, docs/sessions/2026-06-22/, docs/sessions/2026-06-23/

---

## 1. Objetivo

Mapear com precisão como o sistema Pub System funciona atualmente nos domínios de:

- **Comanda**: ciclo de vida, ownership, criação, fechamento
- **Mesa**: status, vínculo com Ambiente e Comanda
- **Ponto de Entrega**: estrutura, relações, vínculo com Ambiente
- **Layout**: posicionamento visual de Mesa e PontoEntrega
- **Cliente QR**: jornada de criação e acompanhamento de comanda
- **Garçom**: jornada de entrega, retirada, check-in
- **Entrega**: fluxo PRONTO → RETIRADO → ENTREGUE
- **Evento / Página de Evento**: integração com comanda e couvert
- **Cozinha**: visão Kanban por ambiente de preparo
- **Retirada**: quando garçom não encontra cliente
- **Cliente não encontrado**: status DEIXADO_NO_AMBIENTE

---

## 2. Modelo de Domínio Real (conforme código)

### 2.1 Entidades e Campos Críticos

#### Comanda (`comandas`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
status: enum ABERTA | FECHADA | PAGA  (default: ABERTA)
dataAbertura: timestamp (CreateDateColumn)
mesa: FK → Mesa (nullable)
pontoEntregaId: UUID | null (FK → PontoEntrega, nullable)
pontoEntrega: FK → PontoEntrega (nullable)
cliente: FK → Cliente (nullable)
paginaEvento: FK → PaginaEvento (nullable)
criadoPorId: UUID | null (FK → Funcionario)
criadoPorTipo: 'GARCOM' | 'CLIENTE' (default: 'CLIENTE')
agregados: OneToMany → ComandaAgregado
pedidos: OneToMany → Pedido
```

**Índices:** `idx_comanda_status`, `idx_comanda_data_abertura`

#### Mesa (`mesas`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
numero: int
status: enum LIVRE | OCUPADA | RESERVADA | AGUARDANDO_PAGAMENTO (default: LIVRE)
posicao: JSON { x, y }        ← mapa visual
tamanho: JSON { width, height } ← mapa visual
rotacao: int (graus: 0,90,180,270)
ambienteId: UUID (FK → Ambiente)
ambiente: FK → Ambiente
comandas: OneToMany → Comanda
```

**Índice único:** `(numero, ambienteId, tenantId)` — número de mesa é único POR AMBIENTE POR TENANT.

#### PontoEntrega (`pontos_entrega`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
nome: varchar(100)
descricao: text (nullable)
ativo: boolean (default: true)
posicao: JSON { x, y }         ← mapa visual
tamanho: JSON { width, height }
mesaProximaId: UUID | null (FK → Mesa)       ← referência de localização física
mesaProxima: FK → Mesa
ambienteAtendimentoId: UUID | null (FK → Ambiente)  ← onde o cliente está
ambienteAtendimento: FK → Ambiente
ambientePreparoId: UUID (NOT NULL, FK → Ambiente)   ← de onde vem o pedido
ambientePreparo: FK → Ambiente (RESTRICT on delete)
empresaId: UUID | null (legado)
comandas: OneToMany → Comanda
```

#### Ambiente (`ambientes`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
nome: varchar(100)
descricao: text (nullable)
tipo: enum PREPARO | ATENDIMENTO (default: ATENDIMENTO)
isPontoDeRetirada: boolean (default: false)
mesas: OneToMany → Mesa
produtos: OneToMany → Produto
```

**Índice único:** `(nome, tenantId)`

#### Evento (`eventos`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
titulo: varchar
descricao: text (nullable)
dataEvento: Date
valor: decimal(10,2) (default: 0)  ← couvert artístico
urlImagem: varchar (nullable)
ativo: boolean (default: true)
paginaEvento: FK → PaginaEvento (nullable, ManyToOne)
```

#### PaginaEvento (`paginas_evento`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
titulo: varchar(100)
urlImagem: text (nullable)
ativa: boolean (default: true)
corPrimaria: varchar(7) (default: '#7c3aed')
fonte: varchar(50) (default: 'Inter')
tamanhoFonte: int (default: 24)
```

#### Pedido (`pedidos`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
status: enum PedidoStatus (default: FEITO)
total: decimal(10,2)
data: timestamp (CreateDateColumn)
motivoCancelamento: varchar(255) | null
comanda: FK → Comanda
itens: OneToMany → ItemPedido (cascade)
criadoPorId: UUID | null
criadoPorTipo: 'GARCOM' | 'CLIENTE' (default: 'CLIENTE')
entreguePorId: UUID | null
entregueEm: timestamp | null
tempoTotalMinutos: int | null
```

**Índice:** `idx_pedido_status`, `idx_pedido_data`

#### ItemPedido (`itens_pedido`)

```
id: UUID (PK)
tenantId: UUID (NOT NULL)
pedido: FK → Pedido (CASCADE delete)
produto: FK → Produto (SET NULL) ← nullable (couvert artístico tem produto=null)
quantidade: int (> 0 CHECK constraint)
precoUnitario: numeric(10,2)
observacao: varchar(255)
status: enum PedidoStatus (default: FEITO)
motivoCancelamento: varchar(255)
ambienteRetiradaId: UUID | null  ← preenchido em DEIXADO_NO_AMBIENTE e RETIRADO
ambienteRetirada: FK → Ambiente
iniciadoEm: timestamp | null
prontoEm: timestamp | null
quaseProntoEm: timestamp | null
retiradoEm: timestamp | null
entregueEm: timestamp | null
retiradoPorGarcomId: UUID | null
retiradoPorGarcom: FK → Funcionario
garcomEntregaId: UUID | null
garcomEntrega: FK → Funcionario
tempoPreparoMinutos: int | null   (iniciadoEm → prontoEm)
tempoReacaoMinutos: int | null    (prontoEm → retiradoEm)
tempoEntregaMinutos: int | null   (prontoEm → entregueEm) ← total
tempoEntregaFinalMinutos: int | null  (retiradoEm → entregueEm) ← última milha
```

**Índice:** `idx_item_pedido_status`

#### PedidoStatus (enum completo)

```
FEITO              → Pedido registrado, aguardando cozinha
EM_PREPARO         → Cozinha iniciou preparo
QUASE_PRONTO       → Sinal antecipado (30-60s antes)
PRONTO             → Pronto para retirada do garçom
RETIRADO           → Garçom retirou do ambiente de preparo
ENTREGUE           → Garçom entregou ao cliente
CANCELADO          → Cancelado
DEIXADO_NO_AMBIENTE → Garçom não encontrou cliente, deixou no ambiente
```

---

## 3. Regras de Negócio — Levantamento Completo

### 3.1 Regras Documentadas em REGRAS_NEGOCIO.md ✅

| ID | Regra |
|----|-------|
| R-C1 | Comanda tem status ABERTA → FECHADA → PAGA |
| R-C2 | Mesa XOR PontoEntrega (nunca ambos ao mesmo tempo) |
| R-C3 | Comanda sem mesa precisa ter cliente obrigatório |
| R-C4 | Um cliente só pode ter uma comanda ABERTA por tenant |
| R-C5 | Só comandas ABERTAS recebem novos pedidos |
| R-C6 | Fechamento requer caixa aberto |
| R-C7 | Pagamento em DINHEIRO exige valorPago >= total |

### 3.2 Regras Implícitas (descobertas no código, SEM documentação explícita)

| ID | Regra | Localização no código |
|----|-------|----------------------|
| RI-1 | **Tenant resolvido em cascata**: se não há tenant no contexto, tenta paginaEvento → evento → mesaId | `comanda.service.ts:137-171` |
| RI-2 | **Mesa ocupa automaticamente**: ao criar comanda com mesa, mesa.status = OCUPADA | `comanda.service.ts:333-336` |
| RI-3 | **Mesa libera automaticamente**: ao fechar comanda com mesa, mesa.status = LIVRE | `comanda.service.ts:763-766` |
| RI-4 | **Couvert artístico como Pedido+ItemPedido**: quando eventoId tem valor > 0, cria pedido especial com produto=null, status=ENTREGUE | `comanda.service.ts:302-330` |
| RI-5 | **TenantId herdado pela comanda**: pedidos e itens herdam tenantId da comanda | `pedido.service.ts:135,148` |
| RI-6 | **updateLocal remove XOR**: ao mudar para mesa, limpa pontoEntrega; ao mudar para ponto, limpa mesa | `comanda.service.ts:835-867` |
| RI-7 | **updatePontoEntrega NÃO bloqueia em_preparo**: apenas loga warning se há pedidos EM_PREPARO, não rejeita | `comanda.service.ts:898-910` |
| RI-8 | **Retirada exige turno ativo**: garçom sem check-in recebe 400 ao tentar retirar ou entregar item | `pedido.service.ts:981-988` |
| RI-9 | **DEIXADO_NO_AMBIENTE usa ambientePreparo do pontoEntrega OU ambiente da mesa** | `pedido.service.ts:881-888` |
| RI-10 | **ambienteRetirada registrado também em RETIRADO**: não só em DEIXADO_NO_AMBIENTE | `pedido.service.ts:1001-1004` |
| RI-11 | **Número de mesa é único por ambiente por tenant** (índice composto) | `mesa.entity.ts:25` |
| RI-12 | **PontoEntrega.ambientePreparoId é NOT NULL** — campo obrigatório na entidade | `ponto-entrega.entity.ts:66` |
| RI-13 | **PaginaEvento não tem relação direta com Evento no model**: Evento tem FK → PaginaEvento (ManyToOne), não o inverso | `evento.entity.ts:48-49` |
| RI-14 | **Produto=null em ItemPedido é válido**: representa couvert artístico, exibido como "Entrada/Couvert Artístico" no frontend | `acesso-cliente/page.tsx:285` |
| RI-15 | **Garçom requer check-in (turno ativo) para retirar E entregar** | `pedido.service.ts:974,1161` |
| RI-16 | **findOne de Pedido corrige tenantId=null automaticamente e persiste** | `pedido.service.ts:598-607` |
| RI-17 | **Busca de comanda pública por CPF ignora tenant** (rawRepository) — sem filtro multi-tenant | `comanda.service.ts:547-556` |
| RI-18 | **Recuperação de comanda aceita CPF (11 dígitos) ou UUID** — rejeita qualquer outro formato | `comanda.service.ts:537-570` |
| RI-19 | **Mesa sem clienteId pode ser aberta se status=LIVRE** (mas com clienteId ignora status da mesa) | `comanda.service.ts:198-202` |
| RI-20 | **PontoEntrega desativado é rejeitado** tanto na criação quanto na atualização de comanda | `comanda.service.ts:263-267,929-932` |

---

## 4. Modelo de Relacionamentos (Diagrama Textual)

```
Tenant
 ├── N Ambientes
 │    ├── tipo: PREPARO | ATENDIMENTO
 │    ├── isPontoDeRetirada: bool
 │    ├── N Mesas (ATENDIMENTO)
 │    └── N Produtos (PREPARO vincula produtos ao ambiente)
 │
 ├── N PontosEntrega
 │    ├── ambientePreparoId → Ambiente(PREPARO) [NOT NULL]
 │    ├── ambienteAtendimentoId → Ambiente(ATENDIMENTO) [nullable]
 │    └── mesaProximaId → Mesa [nullable, localização física]
 │
 ├── N PaginasEvento
 │    └── N Eventos → PaginaEvento
 │
 └── N Comandas
      ├── mesa → Mesa [nullable] ─────────── XOR
      ├── pontoEntrega → PontoEntrega [null] ─ XOR
      ├── cliente → Cliente [nullable]
      ├── paginaEvento → PaginaEvento [nullable]
      ├── N ComandaAgregados
      └── N Pedidos
           └── N ItemPedidos
                ├── produto → Produto [nullable — couvert=null]
                ├── ambienteRetirada → Ambiente [nullable]
                ├── retiradoPorGarcom → Funcionario [nullable]
                └── garcomEntrega → Funcionario [nullable]
```

---

## 5. Jornadas de Uso — Mapeamento Completo

### 5.1 Jornada: Cliente via QR Code (Evento)

```
1. Cliente acessa QR Code físico do evento
   └── Rota: /evento/:paginaEventoId  (frontend)

2. Frontend: página pública de evento
   └── Exibe info do evento, preço couvert, botão "Abrir Comanda"

3. POST /api/comandas (público, @SkipTenantGuard)
   └── Body: { paginaEventoId, eventoId, clienteId? }
   └── Backend: resolve tenantId via paginaEvento → cria Comanda
   └── Se evento.valor > 0: cria Pedido especial (couvert) com status=ENTREGUE
   └── Emite WebSocket: 'nova_comanda' para tenant

4. Frontend: redireciona para /acesso-cliente/:comandaId
   └── Mostra total, itens, status em tempo real via WebSocket
   └── publicAccessToken emitido pelo backend para join_comanda público

5. Cliente navega para /cardapio/:comandaId
   └── Busca produtos com header X-Tenant-ID (via Next.js route handler)
   └── Monta carrinho, finaliza pedido

6. POST /api/pedidos/public (público, @SkipTenantGuard)
   └── Valida: comanda.status === ABERTA
   └── Valida: produto.tenantId === comanda.tenantId
   └── Cria Pedido + ItensPedido com status=FEITO
   └── Emite WebSocket: 'novo_pedido' para tenant E para room público da comanda

7. Cliente acompanha em /acesso-cliente/:comandaId
   └── Recebe updates via WebSocket 'status_atualizado'
   └── Vê alerta animado se item → DEIXADO_NO_AMBIENTE
   └── Vê avaliação modal quando comanda → FECHADA ou PAGA
```

### 5.2 Jornada: Cozinha — Painel Kanban

```
1. Cozinheiro/Bartender acessa /cozinha
   └── Redireciona para /dashboard/operacional/:ambienteId
   └── Seleciona primeiro Ambiente com tipo=PREPARO

2. Painel Kanban carrega pedidos filtrados por ambienteId
   └── GET /api/pedidos?ambienteId=...
   └── Filtra por produto.ambiente.id (SQL + filtro JS no backend)
   └── Mostra colunas: FEITO | EM_PREPARO | QUASE_PRONTO | PRONTO

3. Cozinheiro move item:
   └── FEITO → EM_PREPARO: registra iniciadoEm
   └── EM_PREPARO → QUASE_PRONTO: registra quaseProntoEm
   └── QUASE_PRONTO → PRONTO: registra prontoEm, calcula tempoPreparoMinutos
   └── Emite WebSocket 'status_atualizado' para tenant e room público

4. WebSocket: garçom recebe 'status_atualizado' em tempo real
   └── Item PRONTO aparece no painel do garçom
```

### 5.3 Jornada: Garçom — Entrega

```
PRÉ-REQUISITO: Garçom com turno ativo (check-in feito)

1. /garcom: painel mostra pedidosProntos em tempo real
   └── Carrega: GET /api/pedidos/prontos
   └── WebSocket: 'status_atualizado' atualiza lista em tempo real

2. Garçom vê pedido pronto com localização:
   └── Se comanda.mesa: tipo=MESA, numero=X, ambiente=Y
   └── Se comanda.pontoEntrega: tipo=PONTO_ENTREGA, nome, mesaProxima, ambientePreparo

3. Garçom retira item do ambiente de preparo:
   └── PATCH /api/pedidos/item/:id/retirar { garcomId }
   └── Valida: item.status === PRONTO
   └── Valida: garcom tem turno ativo
   └── Registra: status=RETIRADO, retiradoEm, retiradoPorGarcomId
   └── Registra: ambienteRetiradaId = produto.ambiente.id (ambiente de preparo)
   └── Registra histórico na tabela retirada_item
   └── Calcula tempoReacaoMinutos (PRONTO → RETIRADO)
   └── Emite: 'item_retirado' e 'status_atualizado'

4. Garçom entrega ao cliente:
   └── PATCH /api/pedidos/item/:id/entregar { garcomId }
   └── Valida: item.status === RETIRADO
   └── Valida: garcom tem turno ativo
   └── Registra: status=ENTREGUE, entregueEm, garcomEntregaId
   └── Calcula tempoEntregaFinalMinutos (RETIRADO → ENTREGUE)
   └── Calcula tempoEntregaMinutos (PRONTO → ENTREGUE, total)
   └── Emite: 'item_entregue' e 'status_atualizado'
```

### 5.4 Jornada: Garçom — Cliente Não Encontrado (DEIXADO_NO_AMBIENTE)

```
1. Item está PRONTO, garçom vai ao local indicado pela comanda
   └── Mesa ou PontoEntrega

2. Garçom não encontra o cliente no local

3. Garçom aciona "Deixar no Ambiente":
   └── POST /api/pedidos/item/:id/deixar-no-ambiente { motivo? }
   └── Valida: item.status === PRONTO

4. Backend resolve ambienteRetirada:
   └── Se comanda tem pontoEntrega:
       ambienteRetirada = pontoEntrega.ambientePreparo (via ambientePreparoId)
   └── Se comanda tem mesa:
       ambienteRetirada = mesa.ambiente (via relação mesa.ambiente)

5. Backend:
   └── item.status = DEIXADO_NO_AMBIENTE
   └── item.ambienteRetiradaId = ambienteRetirada.id
   └── Emite WebSocket ao room público da comanda:
       evento: 'item_deixado_no_ambiente'
       payload: { itemId, produtoNome, ambiente, mensagem }

6. Cliente recebe alerta em /acesso-cliente/:comandaId:
   └── Banner animado (amarelo pulsante): "Seu Pedido Está Pronto!"
   └── Mensagem: "O garçom não te encontrou. Pedido deixado em: <AmbienteNome>"
   └── Badge na lista de itens: "🔔 RETIRAR"

NOTA CRÍTICA: Não há transição de DEIXADO_NO_AMBIENTE → ENTREGUE no backend atual.
O item fica neste status permanentemente. Não há fluxo de "cliente retirou do ambiente".
```

### 5.5 Jornada: Cliente — Mudança de Local

```
1. Cliente está em /acesso-cliente/:comandaId
   └── Vê seção "Local de Entrega" com botão "Mudar Local de Entrega"

2. Abre MudarLocalModal:
   └── Mostra pontos de entrega disponíveis E mesas disponíveis
   └── Permite trocar entre qualquer combinação

3. PATCH /api/comandas/:id/local (público, @SkipTenantGuard)
   └── Body: { mesaId? } OU { pontoEntregaId? }
   └── Valida: comanda.status === ABERTA
   └── Valida: tenantId do recurso === tenantId da comanda
   └── Valida: pontoEntrega.ativo === true (se for ponto)
   └── Limpa o outro lado automaticamente (XOR)
   └── Emite WebSocket: 'comanda_atualizada'

RISCO IDENTIFICADO: Mudança de local não revalida pedidos EM_PREPARO.
Se garçom estava indo para Mesa 5 e cliente mudou para PontoEntrega 3,
o garçom não é notificado ativamente sobre a mudança de destino.
```

### 5.6 Jornada: Caixa — Fechamento de Comanda

```
1. CAIXA busca comanda: GET /api/comandas/busca?termo=...
   └── Busca por nome, CPF ou número de mesa

2. Visualiza comanda com total calculado

3. POST /api/comandas/:id/fechar { formaPagamento, valorPago?, observacao? }
   └── Valida: comanda.status === ABERTA
   └── Valida: caixa aberto existe (getCaixaAbertoAtual)
   └── Valida: DINHEIRO → valorPago >= total
   └── Registra venda no caixa (transação atômica com caixa)
   └── comanda.status = FECHADA
   └── Se mesa: mesa.status = LIVRE
   └── Emite WebSocket: 'comanda_atualizada'

NOTA: Status PAGA não é atribuído pelo fechamento. A distinção FECHADA vs PAGA
não está clara no fluxo atual. O frontend trata ambos como encerramento.
```

### 5.7 Jornada: Admin/Garçom — Abertura de Comanda

```
Via garçom (autenticado):
1. Garçom acessa /garcom/novo-pedido
2. Escolhe mesa ou ponto de entrega
3. POST /api/comandas { mesaId?, pontoEntregaId?, clienteId?, paginaEventoId? }
   └── @Public — mas com JWT disponível, tenantId vem do token
   └── Transação com lock pessimista na mesa

Via cliente QR:
1. POST /api/comandas sem JWT
   └── tenantId resolvido via fallback em cascata
```

---

## 6. Análise: Mesa vs Ponto de Entrega

### 6.1 Semelhanças

| Característica | Mesa | PontoEntrega |
|---|---|---|
| Vínculo com Comanda | ManyToOne, nullable | ManyToOne (via pontoEntregaId), nullable |
| Mapa visual | posicao, tamanho, rotacao | posicao, tamanho |
| Pertence a tenant | tenantId (NOT NULL) | tenantId (NOT NULL) |
| Validação de tenant na mutação pública | ✅ (Sprint 2.7.1) | ✅ (Sprint 2.7.1) |

### 6.2 Diferenças Críticas

| Característica | Mesa | PontoEntrega |
|---|---|---|
| Status próprio | ✅ LIVRE/OCUPADA/RESERVADA/AGUARDANDO_PAGAMENTO | ❌ Sem status de ocupação |
| Campo ativo | ❌ Não tem | ✅ `ativo: boolean` |
| Número único | ✅ (por ambiente+tenant) | ❌ Só nome |
| Ambiente | Pertence a um Ambiente | Tem ambientePreparo (NOT NULL) + ambienteAtendimento (nullable) |
| Relação com ambiente de preparo | Indireta (via produto) | Direta (campo FK) |
| Mesa próxima | N/A | Tem `mesaProxima` como referência de localização |
| Controle de ocupação | Automático (OCUPADA ao abrir, LIVRE ao fechar) | Não controlado |

### 6.3 Regra XOR

**Documentada** em `REGRAS_NEGOCIO.md` e **implementada** em `comanda.service.ts:118-123`.

```typescript
// Em create():
if (mesaId && pontoEntregaId) {
  throw new BadRequestException(
    'A comanda não pode ter mesa E ponto de entrega ao mesmo tempo.'
  );
}
// Em updateLocal():
if (dto.mesaId) { comanda.pontoEntrega = null; comanda.pontoEntregaId = null; }
else if (dto.pontoEntregaId) { comanda.mesa = null; }
```

**GAP:** `updatePontoEntrega()` (rota separada `/ponto-entrega`) NÃO limpa mesa.
Só atualiza pontoEntrega, sem verificar se mesa estava setada. Tecnicamente pode
criar estado inconsistente se chamada diretamente com mesa já associada.

---

## 7. Análise: Evento e Página de Evento

### 7.1 Modelo de Dados

```
PaginaEvento (landing page visual)
  ↑
  FK (ManyToOne)
  │
Evento (ocorrência específica, com data e valor)
  │
  FK (ManyToOne, nullable)
  │
Comanda (criada pelo cliente via QR da PaginaEvento)
```

**Inversão de controle:** O `Evento` aponta para `PaginaEvento` (não o contrário).
`PaginaEvento` não tem OneToMany de eventos, o que significa que para listar
eventos de uma página é necessário query reversa `Evento.where(paginaEvento.id = X)`.

### 7.2 Integração com Comanda

- `Comanda.paginaEvento` → vincula comanda à página do evento (para branding)
- `eventoId` no CreateComandaDto → cria couvert artístico automaticamente

**Couvert artístico** implementado como:
- `Pedido` com `status=ENTREGUE` e `tenantId` da comanda
- `ItemPedido` com `produto=null`, `quantidade=1`, `precoUnitario=evento.valor`
- `observacao="Couvert Artístico - <titulo>"`

### 7.3 Rotas Públicas de Evento

```
GET /api/paginas-evento/:id       → Pública, @SkipTenantGuard — retorna dados da landing page
GET /api/eventos/:id              → Detalhes do evento
GET /api/paginas-evento/:id/eventos → Lista eventos da página (query reversa)
```

---

## 8. WebSocket — Modelo de Rooms e Eventos

### 8.1 Rooms

| Room | Quem entra | Critério de acesso |
|------|------------|-------------------|
| `tenant_<tenantId>` | Funcionários autenticados (JWT) | tenantId do JWT |
| `comanda_<tenantId>_<comandaId>` | Funcionários autenticados | join_comanda com JWT |
| `public_comanda_<tenantId>_<comandaId>` | Clientes públicos | join_comanda com publicAccessToken |

### 8.2 Eventos Emitidos

| Evento | Room destino | Payload |
|--------|-------------|---------|
| `nova_comanda` | tenant_X | Comanda completa |
| `novo_pedido` | tenant_X + public_comanda_X_Y | Pedido completo (sanitizado para público) |
| `status_atualizado` | tenant_X + public_comanda_X_Y | Pedido com novo status |
| `comanda_atualizada` | tenant_X + public_comanda_X_Y | Comanda (sanitizada para público) |
| `item_retirado` | tenant_X | Payload de retirada |
| `item_entregue` | tenant_X + comanda_X_Y | Payload de entrega |
| `item_deixado_no_ambiente` | comanda_<comandaId> ⚠️ | Payload de "não encontrado" |
| `caixa_atualizado` | tenant_X | { aberturaCaixaId } |

**BUG IDENTIFICADO:** Em `deixarNoAmbiente()`, o WebSocket emite para room
`comanda_${comanda.id}` sem o tenantId no nome da room:
```typescript
this.pedidosGateway.server
  .to(`comanda_${comanda.id}`)  // ← formato antigo/incorreto
  .emit('item_deixado_no_ambiente', {...})
```
O formato correto atual é `public_comanda_<tenantId>_<comandaId>`.
Isso significa que **clientes públicos NÃO recebem este evento via WebSocket**
(a animação do frontend só aparece ao recarregar ou ao receber outro evento que
atualize a comanda com os itens DEIXADO_NO_AMBIENTE).

---

## 9. Gaps e Dívidas de Documentação

### 9.1 Gaps de Negócio

| # | Gap | Impacto |
|---|-----|---------|
| G1 | **FECHADA vs PAGA**: Distinção de status não documentada nem usada no fechamento. Frontend trata ambos como encerramento | Médio — pode impedir rastreabilidade futura |
| G2 | **DEIXADO_NO_AMBIENTE → ENTREGUE**: Não existe fluxo para cliente confirmar que retirou o item do ambiente | Alto — item fica neste status para sempre |
| G3 | **updatePontoEntrega não valida XOR**: rota `/ponto-entrega` não limpa mesa | Baixo atualmente (rota pouco usada diretamente) |
| G4 | **PontoEntrega sem controle de ocupação**: múltiplas comandas podem estar no mesmo ponto sem controle | Baixo — intencional por design? Não documentado |
| G5 | **Notificação de mudança de local para garçom**: garçom em trânsito não recebe evento de mudança de destino | Alto — pode causar entrega em local errado |
| G6 | **Turno de garçom não é validado em deixarNoAmbiente**: apenas retirar/entregar exige turno ativo | Baixo — inconsistência de regra |
| G7 | **Busca pública por CPF sem filtro de tenant**: encontra comanda de qualquer tenant | Médio — decisão de arquitetura não documentada |
| G8 | **PaginaEvento sem OneToMany de Eventos**: não há navegação inversa no modelo ORM | Baixo — workaround via query reversa |
| G9 | **Ambiente de retirada em DEIXADO_NO_AMBIENTE**: usa ambientePreparo do pontoEntrega, não ambienteAtendimento | Médio — pode ser contraintuitivo (cliente está no atendimento, não no preparo) |

### 9.2 Dívidas de Documentação

| # | Dívida |
|---|--------|
| D1 | **Distinção FECHADA vs PAGA** não explicada em nenhum documento |
| D2 | **Couvert artístico** (pedido com produto=null) não documentado em REGRAS_NEGOCIO.md |
| D3 | **Fluxo DEIXADO_NO_AMBIENTE** não documentado nas personas nem nas regras |
| D4 | **Turno de garçom como pré-requisito para entrega** não aparece nas personas |
| D5 | **Fallback de resolução de tenantId em cascata** não documentado |
| D6 | **ambienteRetirada registrado também em RETIRADO** (não só DEIXADO_NO_AMBIENTE) não documentado |
| D7 | **Room WebSocket para cliente público** (publicAccessToken) não documentado end-to-end |
| D8 | **Correção automática de tenantId=null em pedidos antigos** (findOne corrige e persiste) não documentado |
| D9 | **Limite de 5 pedidos entregues no painel do garçom** (slice(0,3) no frontend) não documentado |

---

## 10. Testes E2E Faltantes para Proteger Regras Críticas

### 10.1 Regras Sem Cobertura E2E

| # | Regra | Risco se quebrar |
|---|-------|-----------------|
| T1 | **RI-2 + RI-3**: Mesa OCUPADA ao criar comanda, LIVRE ao fechar | Mesa nunca seria liberada — impacto em toda operação |
| T2 | **RI-4**: Couvert artístico criado ao abrir comanda com evento.valor > 0 | Estabelecimento não cobra couvert |
| T3 | **RI-7**: updatePontoEntrega apenas loga warning em pedidos EM_PREPARO (não bloqueia) | Comportamento inesperado silencioso |
| T4 | **RI-9**: DEIXADO_NO_AMBIENTE usa ambientePreparo do pontoEntrega | Ambiente de notificação errado |
| T5 | **G2**: Item fica em DEIXADO_NO_AMBIENTE permanentemente (sem transição para ENTREGUE) | Comportamento confirmado mas não testado |
| T6 | **G5**: Mudança de local não notifica garçom em trânsito | Entrega em local errado sem teste que detecte isso |
| T7 | **R-C3**: Comanda sem mesa exige clienteId | Criação silenciosa sem cliente |
| T8 | **RI-8 + RI-15**: Retirada e entrega bloqueadas sem turno ativo | Garçom sem check-in conseguiria entregar |
| T9 | **Bug G-WS**: `item_deixado_no_ambiente` usa room incorreta (sem tenantId) | Cliente não recebe notificação em tempo real |
| T10 | **RI-1**: Fallback de tenantId via paginaEvento → evento → mesa | Comanda criada sem tenantId em produção |
| T11 | **RI-16**: findOne de Pedido corrige e persiste tenantId=null | Efeito colateral silencioso não testado |
| T12 | **R-C4**: Bloqueio de segunda comanda aberta para mesmo cliente | Duplicidade de comanda por cliente |

### 10.2 Jornadas Completas Sem Cobertura E2E

| # | Jornada |
|---|---------|
| J1 | **Jornada completa cliente QR**: QR → evento → criar comanda com couvert → pedir → acompanhar status → fechar |
| J2 | **Jornada DEIXADO_NO_AMBIENTE**: pedido pronto → garçom não encontra → deixa no ambiente → cliente recebe alerta |
| J3 | **Jornada mudança de local**: cliente muda de mesa para ponto de entrega durante pedido em preparo |
| J4 | **Jornada fechamento com caixa**: fechar comanda, registrar venda, liberar mesa |
| J5 | **Jornada retirada garçom**: check-in → item pronto → retirar → entregar → métricas de tempo |
| J6 | **Jornada couvert**: abrir comanda com evento → couvert aparece na comanda → fechamento com couvert |

---

## 11. Riscos de Regressão por Mudanças Futuras

### 11.1 Mudanças de Alta Sensibilidade

| Mudança Hipotética | Regras em risco |
|-------------------|----------------|
| Alterar `updatePontoEntrega` para validar XOR | Pode quebrar R-C2 se não limpar mesa |
| Adicionar status AGUARDANDO_PAGAMENTO ao fluxo de fechamento | Quebra tratamento frontend (trata FECHADA/PAGA) |
| Mudar resolução de tenant no create comanda | Quebra RI-1 (fallback cascata) |
| Tornar ambientePreparoId nullable no PontoEntrega | Quebra RI-9 (DEIXADO_NO_AMBIENTE sem ambiente) |
| Alterar formato das rooms WebSocket | Quebra G-WS e todos os eventos de realtime |
| Remover validação de turno em retirar/entregar | Quebra RI-8, RI-15 |
| Corrigir room do `item_deixado_no_ambiente` | **Necessário** mas pode impactar clientes com room antiga |

---

## 12. Resumo Executivo

### O que funciona bem

1. **XOR Mesa/PontoEntrega** implementado e funcionando nos fluxos principais
2. **WebSocket isolado por tenant** com sanitização de payload para clientes públicos
3. **Couvert artístico** implementado de forma elegante (ItemPedido com produto=null)
4. **Métricas de tempo granulares**: preparo, reação, entrega parcial e total
5. **Fallback de resolução de tenant** robusto para rotas públicas
6. **Validação de caixa aberto** antes de fechar comanda (crítico)
7. **Validação de turno do garçom** para retirada e entrega

### O que está incompleto ou ausente

1. **Status DEIXADO_NO_AMBIENTE é terminal** — não há fluxo de resolução
2. **Bug WebSocket em DEIXADO_NO_AMBIENTE** — room com formato antigo
3. **Garçom não recebe notificação de mudança de local** pelo cliente
4. **updatePontoEntrega não respeita XOR** com mesa existente
5. **Status PAGA nunca é atribuído** no fluxo atual de fechamento

### Cobertura de testes atual

- **Regras R-C1 a R-C5** têm cobertura unitária parcial (spec files)
- **Jornadas completas E2E** praticamente inexistentes para esses fluxos
- **12 regras críticas** sem nenhum teste E2E de proteção (ver seção 10)

---

## 13. Decisões de Arquitetura Confirmadas (Não São Bugs)

| Decisão | Justificativa documentada |
|---------|--------------------------|
| UUID como capability URL para comandas públicas | Sprint 2.7 — modelo intencional de segurança |
| Busca pública por CPF sem filtro de tenant | Necessário para recuperação de comanda cross-context |
| `produto=null` em ItemPedido (couvert) | Funcionalidade intencional documentada pelo código |
| rawRepository em rotas públicas | Bypass de BaseTenantRepository em contexto sem JWT |
| Fallback de tenantId em cascata | Necessário para suportar múltiplos contextos de entrada |
| Garçom pode criar comanda via rota pública | Rota @Public aceita JWT opcionalmente |

---

*Relatório gerado por auditoria completa de código — Sprint 2.7.2*
*Nenhum código, teste, migração ou configuração foi alterado durante este sprint.*
