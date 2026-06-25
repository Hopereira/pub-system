# Mapa de Domínio — Pub System

**Versão:** 1.0  
**Data:** 2026-06-25  
**Responsável:** Auditoria Sprint 3.0

---

## 1. Visão Geral da Arquitetura

```
┌─────────────────────────────────────────────────────────────────┐
│  Frontend (Next.js 15 / App Router)          porta 3001          │
│  ┌─────────────┐ ┌──────────────┐ ┌───────────────────────────┐ │
│  │ (protected) │ │  (cliente)   │ │   (public) / (publico)    │ │
│  │ dashboard   │ │ portal-cli.  │ │ definir-senha / qr-code   │ │
│  │ garcom      │ │ cardapio     │ │                           │ │
│  │ caixa       │ │ acesso-cli.  │ │                           │ │
│  │ cozinha     │ └──────────────┘ └───────────────────────────┘ │
│  │ super-admin │                                                 │
│  └─────────────┘                                                 │
└────────────────────────────┬────────────────────────────────────┘
                             │ REST + WebSocket (Socket.IO)
┌────────────────────────────▼────────────────────────────────────┐
│  Backend (NestJS 10)                         porta 3000          │
│  JWT + Guards + TenantContext + EmployeeSessionGuard             │
│  BullMQ (async audit) + Cache (Redis/Memory)                    │
└────────────────────────────┬────────────────────────────────────┘
                             │ TypeORM
┌────────────────────────────▼────────────────────────────────────┐
│  PostgreSQL 15                            porta 5433 (local)     │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Entidades Principais e Relacionamentos

### 2.1 Diagrama Textual

```
Tenant (1) ──── (N) Empresa
Tenant (1) ──── (N) Funcionario
Tenant (1) ──── (N) Ambiente
Tenant (1) ──── (N) Mesa ──── (1) Ambiente [ATENDIMENTO]
Tenant (1) ──── (N) Produto ──── (1) Ambiente [PREPARO]
Tenant (1) ──── (N) PontoEntrega
Tenant (1) ──── (N) Cliente
Tenant (1) ──── (N) Comanda
  Comanda (1) ──── (0..1) Mesa
  Comanda (1) ──── (0..1) PontoEntrega
  Comanda (1) ──── (0..1) Cliente
  Comanda (1) ──── (0..1) PaginaEvento
  Comanda (1) ──── (N) ComandaAgregado
  Comanda (1) ──── (N) Pedido
    Pedido (1) ──── (N) ItemPedido
      ItemPedido (1) ──── (1) Produto
      ItemPedido (1) ──── (0..1) Funcionario [retiradoPorGarcom]
      ItemPedido (1) ──── (0..1) Funcionario [garcomEntrega]
      ItemPedido (1) ──── (0..1) Funcionario [deixadoPorGarcom]
      ItemPedido (1) ──── (0..1) Ambiente [ambienteRetirada]
      ItemPedido (1) ──── (N) RetiradaItem
Tenant (1) ──── (N) TurnoFuncionario
Tenant (1) ──── (N) Evento
  Evento (1) ──── (N) PaginaEvento
```

### 2.2 Tabela de Entidades

| Entidade | Tabela | Campos-chave | Observações |
|---|---|---|---|
| `Tenant` | `tenants` | id, slug, plano, status | Multi-tenancy base |
| `Empresa` | `empresas` | id, nome, tenantId | 1:1 com Tenant |
| `Funcionario` | `funcionarios` | id, email, cargo, tenantId | Roles: ADMIN/GERENTE/CAIXA/GARCOM/COZINHEIRO/COZINHA/BARTENDER |
| `Ambiente` | `ambientes` | id, nome, tipo, tenantId | PREPARO ou ATENDIMENTO |
| `Mesa` | `mesas` | id, numero, status, tenantId, ambienteId | LIVRE/OCUPADA/RESERVADA |
| `PontoEntrega` | `pontos_entrega` | id, nome, tenantId | Alternativa à mesa |
| `Produto` | `produtos` | id, nome, preco, tenantId, ambienteId | Vinculado ao ambiente de preparo |
| `Cliente` | `clientes` | id, cpf, nome, tenantId | CPF indexado |
| `Comanda` | `comandas` | id, status, tenantId | ABERTA/FECHADA/PAGA |
| `ComandaAgregado` | `comanda_agregados` | id, comandaId, clienteId | Familiares na mesma comanda |
| `Pedido` | `pedidos` | id, status, comandaId, tenantId | FEITO→ENTREGUE |
| `ItemPedido` | `itens_pedido` | id, status, pedidoId, tenantId | Unidade rastreável |
| `RetiradaItem` | `retiradas_itens` | id, itemPedidoId, garcomId, ambienteId | Histórico de retiradas |
| `TurnoFuncionario` | `turnos_funcionario` | id, funcionarioId, ativo, checkIn | Check-in/out operacional |
| `Evento` | `eventos` | id, nome, slug, tenantId | |
| `PaginaEvento` | `paginas_evento` | id, slug, eventoId, tenantId | Landing page pública |
| `AuditLog` | `audit_logs` | id, action, entityName, tenantId | Auditoria assíncrona (BullMQ) |

---

## 3. Máquinas de Estado

### 3.1 Status do ItemPedido (`PedidoStatus`)

```
FEITO
  └─→ EM_PREPARO
        └─→ QUASE_PRONTO  (30-60s antes de PRONTO, via scheduler)
              └─→ PRONTO
                    ├─→ CANCELADO
                    └─→ RETIRADO  (garçom retira no ambiente — UPDATE atômico)
                          ├─→ ENTREGUE            (garçom que retirou entrega)
                          └─→ DEIXADO_NO_AMBIENTE  (garçom que retirou declara cliente não encontrado)
```

**Regra de posse (Sprint 2.7.6):** O garçom que executa `RETIRADO` é o único autorizado a executar `ENTREGUE` ou `DEIXADO_NO_AMBIENTE` no mesmo item.

### 3.2 Status da Comanda (`ComandaStatus`)

```
ABERTA
  └─→ FECHADA  (caixa fecha para pagamento)
        └─→ PAGA  (pagamento confirmado)
```

**Regra (Sprint 2.6.1 / 2.6.2):** Apenas comandas `ABERTA` aceitam novos pedidos — tanto pelo cliente (público) quanto pelo garçom (autenticado).

### 3.3 Status da Mesa

```
LIVRE → OCUPADA → LIVRE
      ↑
   RESERVADA
```

---

## 4. Regras de Negócio Auditadas e Implementadas

### 4.1 Regras de Pedido

| Ref | Regra | Implementada em | Teste E2E |
|---|---|---|---|
| R1 | `POST /pedidos/cliente` rejeita comanda não-ABERTA | Sprint 2.6.1 | `jornada-publica-qr` |
| R5 | `POST /pedidos` autenticado rejeita comanda não-ABERTA | Sprint 2.6.2 | `jornada-operacional-papeis-reais` |
| PB-A | Apenas o garçom que retirou pode marcar ENTREGUE | Sprint 2.7.6 | `posse-entrega` |
| PB-B | `retirarItem` usa UPDATE atômico (sem race condition) | Sprint 2.7.6 | `posse-entrega` S5 |
| PB-C | Apenas o garçom que retirou pode marcar DEIXADO_NO_AMBIENTE | Sprint 2.7.6 | `posse-entrega` S3/S4 |
| R-GNF | `deixarNoAmbiente` exige item `RETIRADO` (não `PRONTO`) | Sprint 2.7.4 | `deixado-no-ambiente` |

### 4.2 Regras de Segurança Multi-Tenant

| Ref | Regra | Implementada em |
|---|---|---|
| R2 | PontoEntrega deve pertencer ao mesmo tenant da comanda | Sprint 2.7.1 |
| R6 | Mesa e PontoEntrega de updateLocal/updatePontoEntrega validam tenantId | Sprint 2.7.1 |
| R7 | Produtos em `POST /pedidos/cliente` filtrados pelo tenantId da comanda | Sprint 2.7.1 |
| R3 | Capability-URL (UUID) para comandas públicas — decisão arquitetural, não bug | Sprint 2.7 |

### 4.3 Regras de Turno

| Regra | Implementação |
|---|---|
| Check-in inicia turno operacional | `POST /turnos/check-in` |
| Após 8h de turno → checkout automático (não logout) | `EmployeeSessionGuard` |
| `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente` validam turno ativo | `pedido.service.ts` |

---

## 5. Campos de Rastreabilidade em `ItemPedido`

| Campo | Tipo | Preenchido quando |
|---|---|---|
| `retiradoPorGarcomId` | UUID | `retirarItem` — atomicamente |
| `retiradoEm` | timestamp | `retirarItem` |
| `tempoReacaoMinutos` | integer | `retirarItem` (PRONTO→RETIRADO) |
| `garcomEntregaId` | UUID | `marcarComoEntregue` |
| `entregueEm` | timestamp | `marcarComoEntregue` |
| `tempoEntregaFinalMinutos` | integer | `marcarComoEntregue` (RETIRADO→ENTREGUE) |
| `deixadoPorGarcomId` | UUID | `deixarNoAmbiente` (Sprint 2.7.6) |
| `deixadoNoAmbienteEm` | timestamp | `deixarNoAmbiente` (Sprint 2.7.6) |
| `tempoPreparoMinutos` | integer | transição EM_PREPARO→PRONTO |
| `ambienteRetiradaId` | UUID | `deixarNoAmbiente` |

**Auditoria adicional:** Tabela `retiradas_itens` registra cada ação de retirada e deixar-no-ambiente.

---

## 6. API — Endpoints do Módulo Pedido

| Método | Rota | Roles | Descrição |
|---|---|---|---|
| `POST` | `/pedidos` | ADMIN, GERENTE, GARCOM | Criar pedido (funcionário) |
| `POST` | `/pedidos/cliente` | Público | Criar pedido (cliente via QR) |
| `POST` | `/pedidos/garcom` | ADMIN, GERENTE, GARCOM | Criar pedido + comanda automática |
| `GET` | `/pedidos` | Todos auth. | Listar pedidos (filtros: ambienteId, status, comandaId) |
| `GET` | `/pedidos/prontos` | Vários | Pedidos prontos com localização |
| `GET` | `/pedidos/:id` | Todos auth. | Buscar pedido por ID |
| `PATCH` | `/pedidos/:id` | ADMIN, GERENTE, GARCOM, COZINHA | Atualizar pedido |
| `DELETE` | `/pedidos/:id` | ADMIN | Remover/cancelar pedido |
| `PATCH` | `/pedidos/item/:id/status` | ADMIN, GERENTE, COZINHEIRO, COZINHA, BARTENDER, GARCOM | Atualizar status item |
| `PATCH` | `/pedidos/item/:id/retirar` | ADMIN, GARCOM | Garçom retira item (atômico) |
| `PATCH` | `/pedidos/item/:id/marcar-entregue` | ADMIN, GARCOM | Entregar item (valida posse) |
| `PATCH` | `/pedidos/item/:id/deixar-no-ambiente` | ADMIN, GARCOM | Cliente não encontrado (valida posse) |

---

## 7. WebSocket — Eventos (`PedidosGateway`)

| Evento | Room | Gatilho |
|---|---|---|
| `novo_pedido` | `tenant_{tenantId}` | Criação de pedido |
| `novo_pedido_ambiente:{ambienteId}` | `tenant_{tenantId}` | Criação de pedido |
| `status_atualizado` | `tenant_{tenantId}` | Mudança de status |
| `status_atualizado_ambiente:{ambienteId}` | `tenant_{tenantId}` | Mudança de status |
| `item_retirado` | `tenant_{tenantId}` | `retirarItem` |
| `item_entregue` | `tenant_{tenantId}` | `marcarComoEntregue` |
| `item_deixado_no_ambiente` | `tenant_{tenantId}`, `comanda_{tenantId}_{comandaId}`, `public_comanda_{tenantId}_{comandaId}` | `deixarNoAmbiente` (corrigido Sprint 2.7.4) |
| `comanda_atualizada` | `public_comanda_{tenantId}_{comandaId}` | Diversas ações |

---

## 8. Modelos de Segurança Públicos

| Modelo | Rotas | Mecanismo |
|---|---|---|
| **Capability-URL** | `GET /comandas/:id/public`, `GET /evento/:slug` | UUID como token implícito; quem tem o UUID tem acesso |
| **Tenant-Aware** | `GET /produtos/publicos/cardapio`, `GET /mesas/publicas/livres` | Requer `x-tenant-id` no header |
| **Identidade global** | `GET /clientes/buscar-por-cpf` | Sem filtro de tenant (decisão arquitetural) |

**`publicAccessToken`:** Usado apenas no WebSocket para autenticar clientes na room da comanda.

---

## 9. Módulos Backend — Inventário

| Módulo | Diretório | Função principal |
|---|---|---|
| `pedido` | `modulos/pedido` | Pedidos, itens, retiradas, delivery, WebSocket |
| `comanda` | `modulos/comanda` | Comandas, localização, fechamento |
| `mesa` | `modulos/mesa` | Mesas por ambiente |
| `produto` | `modulos/produto` | Cardápio multi-ambiente |
| `ambiente` | `modulos/ambiente` | Ambientes de preparo/atendimento |
| `ponto-entrega` | `modulos/ponto-entrega` | Pontos de entrega alternativos |
| `cliente` | `modulos/cliente` | Clientes e busca por CPF |
| `funcionario` | `modulos/funcionario` | Funcionários e roles |
| `turno` | `modulos/turno` | Check-in/check-out operacional |
| `analytics` | `modulos/analytics` | Ranking, SLA, métricas |
| `medalha` | `modulos/medalha` | Gamificação de garçons |
| `caixa` | `modulos/caixa` | Abertura/fechamento de caixa |
| `audit` | `modulos/audit` | Auditoria assíncrona (BullMQ) |
| `avaliacao` | `modulos/avaliacao` | Avaliações de clientes |
| `evento` | `modulos/evento` | Eventos do estabelecimento |
| `pagina-evento` | `modulos/pagina-evento` | Landing pages de eventos |
| `empresa` | `modulos/empresa` | Dados do estabelecimento |
| `plan` | `modulos/plan` | Planos de assinatura |
| `incidents` | `modulos/incidents` | Gerenciamento de incidentes |
| `runbooks` | `modulos/runbooks` | Runbooks acoplados a incidentes |
| `support` | `modulos/support` | Tickets de suporte |
| `backup-monitor` | `modulos/backup-monitor` | Monitoramento de backups |
| `legal` | `modulos/legal` | LGPD, termos, cookies |
| `client-errors` | `modulos/client-errors` | Erros de frontend reportados |

---

## 10. Rotas Frontend por Persona

| Persona | Rotas principais | Cargo |
|---|---|---|
| **ADMIN** | `/dashboard/admin/*`, `/dashboard/comandas`, `/dashboard/relatorios` | ADMIN |
| **GERENTE** | `/dashboard/admin/*` (subset), `/dashboard/relatorios` | GERENTE |
| **CAIXA** | `/caixa`, `/caixa/terminal`, `/caixa/comandas-abertas`, `/caixa/historico` | CAIXA |
| **GARÇOM** | `/garcom`, `/garcom/novo-pedido`, `/garcom/mapa`, `/garcom/ranking` | GARCOM |
| **COZINHEIRO** | `/cozinha`, `/dashboard/cozinha`, `/dashboard/gestaopedidos` | COZINHEIRO / COZINHA / BARTENDER |
| **Cliente QR** | `/comanda/[comandaId]` | Público |
| **Cliente Portal** | `/(cliente)/portal-cliente`, `/(cliente)/cardapio` | Público autenticado |
| **Super Admin** | `/(protected)/super-admin/*` | SUPER_ADMIN |

---

## 11. Cobertura de Testes E2E

| Arquivo | Testes | Cobertura principal |
|---|---|---|
| `app.e2e-spec.ts` | ~5 | Saúde do app |
| `auth.e2e-spec.ts` | ~15 | Login, JWT, roles |
| `jornada-operacional-papeis-reais.e2e-spec.ts` | 32 | Fluxo completo com tokens reais por role |
| `jornada-publica-qr.e2e-spec.ts` | 22 | Fluxo público via QR code |
| `fluxo-financeiro.e2e-spec.ts` | ~10 | Abertura/fechamento de comanda e caixa |
| `caixa.e2e-spec.ts` | ~12 | Terminal de caixa |
| `gerente-permissions.e2e-spec.ts` | ~10 | RBAC para GERENTE |
| `pedido.e2e-spec.ts` | ~15 | CRUD de pedidos |
| `security-hardening.e2e-spec.ts` | ~10 | Hardening multi-tenant |
| `deixado-no-ambiente.e2e-spec.ts` | 13 | Fluxo PRONTO→RETIRADO→DEIXADO_NO_AMBIENTE |
| `posse-entrega.e2e-spec.ts` | 17 | Validação de posse + race condition |

---

## 12. Decisões Arquiteturais

| ID | Decisão | Status | Referência |
|---|---|---|---|
| ADR-0001 | `ItemPedido` permanece como fonte da verdade do estado atual. Quando necessário, histórico operacional será armazenado em uma tabela `ItemPedidoHistorico` append-only, sem Event Sourcing e sem reescrita de consultas operacionais. | Accepted | `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` |

> **Impacto:** A máquina de estados de `ItemPedido` não deve ser expandida para registrar histórico. Novos eventos operacionais deverão seguir o modelo "Estado Atual + Histórico Operacional" a partir do Sprint 3.6.

---

## 13. Migrações Aplicadas (Sprint 2.x)

| Migration | Campos adicionados |
|---|---|
| `AddGarcomEntregaToItensPedido` | `garcom_entrega_id`, `garcom_entrega_em` |
| `AddRetiradaFieldsToItensPedido` | `retirado_por_garcom_id`, `retirado_em`, `tempo_reacao_minutos`, `tempo_entrega_final_minutos` |
| `AddDeixadoNoAmbienteFieldsToItensPedido` (Sprint 2.7.6) | `deixado_por_garcom_id`, `deixado_no_ambiente_em` |

---

## 14. Gaps e Riscos Remanescentes

| ID | Gap / Risco | Prioridade | Status |
|---|---|---|---|
| R4 | Mesa XOR PontoEntrega — regra não enforçada tecnicamente | Baixa | Decisão de produto pendente |
| R8 | Minimizar dados expostos na rota pública `/comandas/:id/public` | Baixa | Decisão de produto pendente |
| G1 | Status `DEIXADO_NO_AMBIENTE` é terminal — sem fluxo de confirmação/retirada | Média | Produto pendente |
| G2 | `tempoReacaoMinutos` pode ser distorcido se cliente mudar localização após PRONTO | Baixa | Comportamento documentado |
| G3 | E2E para BARTENDER isolado não implementado | Baixa | Cobertura parcial via `jornada-operacional` |
