# RELATÓRIO SPRINT 3.0 — Auditoria Sistêmica do Domínio

**Data:** 2026-06-25  
**Sprint:** 3.0  
**Objetivo:** Cruzar toda a documentação, código-fonte e testes E2E acumulados nas Sprints 2.5–2.7.6 para produzir um mapa de domínio consolidado, identificar gaps remanescentes e estabelecer linha de base para o próximo ciclo.

---

## 1. Escopo e Metodologia

Esta sprint foi **puramente auditora** — nenhuma alteração de código de produção foi realizada. O trabalho consistiu em:

1. Reler todos os relatórios de sprint das sessões 2026-06-19 a 2026-06-24 (sprints 2.5 a 2.7.6).
2. Auditar os módulos backend em `backend/src/modulos/` (32 módulos identificados).
3. Auditar as rotas frontend em `frontend/src/app/` (7 grupos de rotas).
4. Cruzar o estado atual do código com a documentação existente em `docs/current/`.
5. Produzir o artefato `docs/current/MAPA_DOMINIO_PUBSYSTEM.md`.

---

## 2. Estado da Base de Código (2026-06-25)

### 2.1 Backend — Módulos Auditados

32 módulos em `backend/src/modulos/`:

```
ambiente          analytics         audit             avaliacao
backup-monitor    caixa             client-errors     cliente
comanda           commercial-lead   empresa           evento
external-alerts   funcionario       incidents         legal
medalha           mesa              operations        pagina-evento
payment           pedido            plan              ponto-entrega
produto           runbooks          sentry-test       support
tenant-settings   tenant-timeline   turno             alerting
```

**Módulo central auditado com profundidade:** `pedido` — 26 arquivos incluindo controller, service, gateway WebSocket, 3 entidades, 8 DTOs, scheduler, 2 repositórios.

### 2.2 Frontend — Rotas por Persona

| Grupo | Rotas | Personas |
|---|---|---|
| `(protected)/dashboard` | admin/*, cardapio, comandas, cozinha, gestaopedidos, mapa, operacional, relatorios | ADMIN, GERENTE |
| `(protected)/garcom` | /, mapa, mapa-visual, novo-pedido, qrcode-comanda, ranking | GARCOM |
| `(protected)/caixa` | /, [id], clientes, comandas-abertas, gestao, historico, relatorios, terminal | CAIXA |
| `(protected)/cozinha` | / | COZINHEIRO / COZINHA / BARTENDER |
| `(protected)/super-admin` | / (13 subrotas) | SUPER_ADMIN |
| `(cliente)` | acesso-cliente, cardapio, portal-cliente | Cliente autenticado |
| `(public)` / raiz | definir-senha, primeiro-acesso, comanda/[id], evento/[slug] | Público |

### 2.3 Testes E2E — Estado Atual

11 suítes, aproximadamente **160 testes** no total:

| Suíte | Testes | Sprint de criação |
|---|---|---|
| `app.e2e-spec.ts` | ~5 | Inicial |
| `auth.e2e-spec.ts` | ~15 | Inicial |
| `fluxo-financeiro.e2e-spec.ts` | ~10 | Sprint 2.5 (corrigida) |
| `jornada-operacional-papeis-reais.e2e-spec.ts` | 32 | Sprint 2.5 |
| `jornada-publica-qr.e2e-spec.ts` | 22 | Sprint 2.6 |
| `caixa.e2e-spec.ts` | ~12 | Pré-Sprint 2.5 |
| `gerente-permissions.e2e-spec.ts` | ~10 | Pré-Sprint 2.5 |
| `pedido.e2e-spec.ts` | ~15 | Pré-Sprint 2.5 |
| `security-hardening.e2e-spec.ts` | ~10 | Sprint 2.7.1 |
| `deixado-no-ambiente.e2e-spec.ts` | 13 | Sprint 2.7.6 |
| `posse-entrega.e2e-spec.ts` | 17 | Sprint 2.7.6 |

---

## 3. Cruzamento — Documentação vs. Código vs. Testes

### 3.1 Regras de Negócio Documentadas e Implementadas ✅

| Regra | Doc de referência | Código | Teste E2E |
|---|---|---|---|
| Comanda ABERTA para novos pedidos (público) | 2.6.1 | `pedido.service.ts::createFromCliente` | `jornada-publica-qr` |
| Comanda ABERTA para novos pedidos (auth.) | 2.6.2 | `pedido.service.ts::create` | `jornada-operacional` |
| PontoEntrega no mesmo tenant | 2.7.1 | `comanda.service.ts::updatePontoEntrega` | `security-hardening` |
| Mesa/PontoEntrega no mesmo tenant | 2.7.1 | `comanda.service.ts::updateLocal` | `security-hardening` |
| Produtos filtrados por tenant (público) | 2.7.1 | `pedido.service.ts::createFromCliente` | `jornada-publica-qr` |
| `deixadoPorGarcomId` + `deixadoNoAmbienteEm` | 2.7.4 | `item-pedido.entity.ts` | `deixado-no-ambiente` |
| WebSocket `item_deixado_no_ambiente` para 3 rooms | 2.7.4 | `pedido.service.ts::deixarNoAmbiente` | `deixado-no-ambiente` |
| Posse: entrega apenas pelo mesmo garçom | 2.7.6 | `pedido.service.ts::marcarComoEntregue` | `posse-entrega` S1/S2 |
| Posse: DEIXADO_NO_AMBIENTE apenas pelo mesmo garçom | 2.7.6 | `pedido.service.ts::deixarNoAmbiente` | `posse-entrega` S3/S4 |
| Race condition em `retirarItem` (UPDATE atômico) | 2.7.6 | `pedido.service.ts::retirarItem` | `posse-entrega` S5 |
| Turno ativo exigido para ações de garçom | 2.7.3 | `pedido.service.ts` (3 métodos) | `deixado-no-ambiente`, `posse-entrega` |

### 3.2 Capability-URL — Decisão Arquitetural Documentada ✅

O UUID da comanda serve como token implícito para acesso público. Decisão registrada em Sprint 2.7 (`RELATORIO_SPRINT_2_7_AUDITORIA_CAPABILITY_URL.md`) e confirmada como intencional. Não é um bug.

### 3.3 Consistência Entidade ↔ Documentação

| Campo | Entidade | `MAPA_DOMINIO` pré-existente | Atualizado em |
|---|---|---|---|
| `deixadoPorGarcomId` | ✅ `item-pedido.entity.ts` | Inexistente | Sprint 3.0 (novo MAPA) |
| `deixadoNoAmbienteEm` | ✅ `item-pedido.entity.ts` | Inexistente | Sprint 3.0 (novo MAPA) |
| `PedidoStatus.RETIRADO` | ✅ `pedido-status.enum.ts` | Inexistente | Sprint 3.0 (novo MAPA) |
| `PedidoStatus.QUASE_PRONTO` | ✅ `pedido-status.enum.ts` | Inexistente | Sprint 3.0 (novo MAPA) |
| `RetiradaItem` | ✅ `retirada-item.entity.ts` | Não mapeada | Sprint 3.0 (novo MAPA) |

---

## 4. Artefato Produzido

### `docs/current/MAPA_DOMINIO_PUBSYSTEM.md`

Documento criado com:

- **Diagrama de arquitetura** (texto ASCII): Frontend + Backend + PostgreSQL
- **Diagrama de relacionamentos** (texto): 17 entidades com cardinalidade
- **Tabela de entidades** (17 linhas): tabela, campos-chave, observações
- **Máquinas de estado** para `ItemPedido` (7 estados), `Comanda` (3 estados), `Mesa` (3 estados)
- **Tabela de regras de negócio** por referência de sprint
- **Tabela de rastreabilidade** de `ItemPedido` (10 campos)
- **Inventário completo de API** do módulo `pedido` (12 endpoints)
- **WebSocket events** (8 eventos com rooms corretas pós-Sprint 2.7.4)
- **Modelos de segurança pública** (3 modelos documentados)
- **Inventário de 23 módulos backend**
- **Rotas frontend por persona** (7 personas)
- **Cobertura E2E** (11 suítes)
- **Migrações** das sprints 2.x
- **Gaps e riscos remanescentes** (4 itens classificados)

---

## 5. Gaps e Riscos Remanescentes

### 5.1 Riscos Técnicos

| ID | Risco | Severidade | Recomendação |
|---|---|---|---|
| G1 | `DEIXADO_NO_AMBIENTE` é status terminal — sem fluxo de reconfirmação ou retomada | Média | Definir com produto se é possível "reativar" o item |
| G2 | `tempoReacaoMinutos` pode ser distorcido se cliente mudar localização após `PRONTO` | Baixa | Documentar como comportamento aceito |
| R4 | Mesa XOR PontoEntrega: regra documentada mas não enforçada por constraint técnica | Baixa | Decisão de produto pendente |
| R8 | Rota `/comandas/:id/public` expõe dados completos (todos os pedidos, itens, valores) | Baixa | Decisão de produto: reducer de payload |

### 5.2 Cobertura E2E Faltante

| Cenário | Prioridade |
|---|---|
| BARTENDER isolado (sem COZINHEIRO) | Baixa |
| GERENTE criando pedido (vs. apenas admin no E2E atual) | Baixa |
| Fluxo completo de evento (PaginaEvento → QR → Comanda) | Média |
| Turno: checkout automático após 8h | Baixa (coberto em unit test) |

### 5.3 Documentação Desatualizada

| Arquivo | Desatualização | Ação sugerida |
|---|---|---|
| `docs/auth/employee-session-8h-policy.md` | Documenta regra antiga (logout em vez de checkout de turno) | Atualizar na próxima sprint de docs |
| `docs/current/REGRAS_NEGOCIO.md` | Não inclui regras de posse (Sprint 2.7.6) | Atualizar |
| `docs/current/API.md` | Pode não incluir endpoints `/retirar`, `/marcar-entregue`, `/deixar-no-ambiente` | Verificar e atualizar |

---

## 6. Arquivos Produzidos

| Arquivo | Tipo | Descrição |
|---|---|---|
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Criado | Mapa consolidado do domínio — v1.0 |
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_0_AUDITORIA_SISTEMICA_DOMINIO.md` | Criado | Este relatório |

**Nenhum arquivo de código-fonte foi modificado.**

---

## 7. Checklist de Verificação

| Check | Resultado |
|---|---|
| Todos os relatórios 2.5–2.7.6 lidos | ✅ |
| Entidades principais inspecionadas no código | ✅ |
| Rotas de frontend mapeadas | ✅ |
| Testes E2E inventariados | ✅ |
| Gaps e riscos tabulados | ✅ |
| `MAPA_DOMINIO_PUBSYSTEM.md` criado | ✅ |
| Nenhum código de produção alterado | ✅ |

---

## 8. Próximos Passos Recomendados

1. **Sprint 3.1** — Atualizar `docs/current/REGRAS_NEGOCIO.md` com as regras de posse e as regras de status de comanda validadas nas Sprints 2.6.x.
2. **Sprint 3.2** — Atualizar `docs/current/API.md` com os endpoints de retirada/entrega/deixar-no-ambiente e os DTOs corretos.
3. **Sprint 3.3** — Avaliar status `DEIXADO_NO_AMBIENTE` com produto: é terminal? Há fluxo de segunda tentativa?
4. **Sprint 3.4** — Implementar E2E para fluxo completo de evento (PaginaEvento → QR → Comanda → Pedido).
