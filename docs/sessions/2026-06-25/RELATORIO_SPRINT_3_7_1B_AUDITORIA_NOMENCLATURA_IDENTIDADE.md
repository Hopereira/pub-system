# Sprint 3.7.1b — Auditoria de Nomenclatura da Identidade Operacional

## Objetivo

Mapear todos os nomes usados no código para representar **identidade operacional** (usuário autenticado, funcionário autenticado, executor da ação, autor/criador, garçom responsável) e definir um padrão oficial para que a Sprint 3.7.2 não crie inconsistências.

> Esta sprint é **auditoria pura**. Nenhum código, DTO, teste ou infra foi alterado. Nenhum deploy foi feito.

## Contexto

A Sprint 3.7.1 decidiu que o `garcomId` deve ser derivado do backend via JWT, não enviado pelo frontend. Antes de refatorar, precisamos saber:

- Quais nomes existem hoje?
- Quais representam a **mesma coisa** (identidade autenticada)?
- Quais representam **conceitos diferentes** (executor, autor, caixa, turno, alvo)?
- Quais campos devem ser removidos dos DTOs?
- Quais campos de domínio devem permanecer?

## Código Auditado

### Documentos

| Arquivo | Aprendizado principal |
|---------|----------------------|
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_1_AUDITORIA_IDENTIDADE_OPERACIONAL_GARCOM.md` | Decisão: `garcomId` deve vir do JWT |
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Entidades e relações de domínio |
| `docs/current/REGRAS_NEGOCIO.md` | Regras de pedido, comanda, caixa, funcionário |
| `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` | Campos achatados de histórico operacional |
| `docs/adr/2026-06-19-gerente-supervisor-operacional.md` | Persona GERENTE |
| `docs/adr/2026-06-19-super-admin-plataforma.md` | Persona SUPER_ADMIN |
| `docs/adr/2026-06-19-bartender-subtipo-preparo.md` | Cargos de preparo |
| `docs/adr/2026-06-19-capabilities-source-of-truth.md` | Capabilities como vocabulário oficial |
| `docs/current/PERMISSOES.md` | Roles e matriz de permissões |
| `docs/current/CAPABILITIES.md` | Capabilities por endpoint/role |

### Backend

| Arquivo | O que foi verificado |
|---------|----------------------|
| `backend/src/auth/strategies/jwt.strategy.ts` | `request.user.id` = `Funcionario.id` |
| `backend/src/auth/auth.service.ts` | `sub: user.id` no JWT |
| `backend/src/auth/guards/jwt-auth.guard.ts` | Popula `request.user` |
| `backend/src/auth/guards/roles.guard.ts` | Lê `user.cargo` |
| `backend/src/auth/guards/employee-session.guard.ts` | Lê `user.id` |
| `backend/src/auth/decorators/current-user.decorator.ts` | `@CurrentUser()` expõe `request.user` |
| `backend/src/modulos/pedido/pedido.controller.ts` | Endpoints operacionais recebem `garcomId` no body |
| `backend/src/modulos/pedido/pedido.service.ts` | `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue`, `createPedidoGarcom` |
| `backend/src/modulos/pedido/dto/*.dto.ts` | DTOs com `garcomId` |
| `backend/src/modulos/pedido/entities/pedido.entity.ts` | `criadoPorId`, `entreguePorId` |
| `backend/src/modulos/pedido/entities/item-pedido.entity.ts` | `retiradoPorGarcomId`, `garcomEntregaId`, `deixadoPorGarcomId` |
| `backend/src/modulos/pedido/entities/retirada-item.entity.ts` | `garcomId` |
| `backend/src/modulos/turno/turno.controller.ts` | Sobrescreve `funcionarioId` do DTO com JWT |
| `backend/src/modulos/turno/turno.service.ts` | Usa `funcionarioId` |
| `backend/src/modulos/turno/turno.repository.ts` | `findTurnoAtivo(funcionarioId)` |
| `backend/src/modulos/turno/entities/turno-funcionario.entity.ts` | `funcionarioId` |
| `backend/src/modulos/funcionario/entities/funcionario.entity.ts` | `id`, `cargo`, `empresaId` |
| `backend/src/modulos/comanda/entities/comanda.entity.ts` | `criadoPorId`, `criadoPorTipo` |
| `backend/src/modulos/comanda/comanda.service.ts` | `fecharComanda(id, dto, funcionarioId?)` |
| `backend/src/modulos/caixa/caixa.controller.ts` | `currentUser` extraído do JWT |
| `backend/src/modulos/caixa/caixa.service.ts` | `funcionarioId`, `turnoFuncionarioId`, `aberturaCaixaId` |
| `backend/src/modulos/caixa/entities/*.entity.ts` | `funcionarioId`, `turnoFuncionarioId`, `aberturaCaixaId`, `autorizadoPor` |
| `backend/src/modulos/audit/entities/audit-log.entity.ts` | `funcionarioId`, `funcionarioEmail`, `actorId` |

### Frontend

| Arquivo | O que foi verificado |
|---------|----------------------|
| `frontend/src/context/AuthContext.tsx` | `user` decodificado do JWT |
| `frontend/src/types/auth.ts` | `User` com `id`, `cargo`, `role` |
| `frontend/src/services/api.ts` | Envia Bearer token do `sessionStorage` |
| `frontend/src/services/pedidoService.ts` | `garcomId` passado manualmente para `retirarItem`, `marcarComoEntregue`, `criarPedidoGarcom` |
| `frontend/src/services/turnoService.ts` | `funcionarioId` em URL |
| `frontend/src/services/rankingService.ts` | `garcomId` em URL |
| `frontend/src/services/superAdminService.ts` | `funcionarioId` em body para ação admin |
| `frontend/src/types/turno.ts` | `funcionarioId` nos DTOs |
| `frontend/src/types/pedido.ts` | `retiradoPorGarcomId`, `criadoPorId`, `entreguePorId` |
| `frontend/src/types/caixa.ts` | `funcionarioId`, `turnoFuncionarioId` |
| `frontend/src/types/analytics.ts` | `funcionarioId` |
| `frontend/src/types/analytics-financeiro.ts` | `funcionarioId` e `garcomId` (ambos existem!) |
| `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx` | `garcomId: user.id` |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | `user.id` passado para services |
| `frontend/src/app/(protected)/garcom/ranking/page.tsx` | `user.id` como `garcomId` |
| `frontend/src/context/TurnoContext.tsx` | `user.id` como `funcionarioId` |
| `frontend/src/components/guards/CheckInGuard.tsx` | `user.id` como `funcionarioId` |

---

## Nomes Encontrados

### 1. Identidade autenticada (JWT)

| Nome | Onde aparece | Significado |
|------|--------------|-------------|
| `request.user.id` | `jwt.strategy.ts`, `jwt-auth.guard.ts`, todos os guards | ID do `Funcionario` autenticado |
| `request.user.cargo` | `roles.guard.ts`, `employee-session.guard.ts` | Cargo do funcionário autenticado |
| `request.user.tenantId` | `jwt.strategy.ts`, `employee-session.guard.ts` | Tenant do funcionário autenticado |
| `request.user` | `current-user.decorator.ts` | Objeto completo do usuário autenticado |
| `currentUser` | `caixa.service.ts` | Alias local para `request.user` |
| `funcionarioIdFromJwt` | `turno.controller.ts` | Alias local em check-in/check-out |

### 2. Nomes de DTOs / parâmetros de service

| Nome | Onde aparece | Uso atual |
|------|--------------|-----------|
| `garcomId` | `RetirarItemDto`, `MarcarEntregueDto`, `DeixarNoAmbienteDto`, `CreatePedidoGarcomDto`, `pedido.service.ts` | Identidade do executor enviada pelo frontend |
| `funcionarioId` | `CheckInDto`, `CheckOutDto`, `turno.service.ts`, `turno.repository.ts`, `turno-funcionario.entity.ts`, `caixa.service.ts`, `caixa.entities`, `comanda.service.ts` | Identidade do funcionário/operador |
| `operadorId` | — | Não encontrado no backend |
| `responsavelId` | — | Não encontrado no backend |
| `autorId` | — | Não encontrado no backend |
| `caixaId` | `filtro-analytics-financeiro.dto.ts` | ID da abertura de caixa (filtro) |
| `aberturaCaixaId` | `create-fechamento-caixa.dto.ts`, `create-sangria.dto.ts`, `create-suprimento.dto.ts`, `create-venda.dto.ts`, `caixa.entities` | ID da abertura de caixa (FK) |
| `turnoFuncionarioId` | `create-abertura-caixa.dto.ts`, `turno-funcionario.entity.ts`, `caixa.entities` | ID do turno vinculado ao caixa/sangria |
| `targetFuncionarioId` | — | Não encontrado no backend |
| `executorId` | — | Não encontrado no backend |

### 3. Campos de domínio persistidos (banco)

| Nome | Entidade | Significado |
|------|----------|-------------|
| `retiradoPorGarcomId` | `ItemPedido` | Quem retirou o item do ambiente de preparo |
| `garcomEntregaId` | `ItemPedido` | Quem entregou o item ao cliente |
| `deixadoPorGarcomId` | `ItemPedido` | Quem declarou "cliente não encontrado" |
| `criadoPorId` | `Pedido`, `Comanda` | Quem criou o pedido/comanda |
| `criadoPorTipo` | `Pedido`, `Comanda` | Tipo de autor: `GARCOM` ou `CLIENTE` |
| `entreguePorId` | `Pedido` | Quem entregou o pedido (legacy) |
| `garcomId` | `RetiradaItem` | Quem executou a retirada (histórico) |
| `funcionarioId` | `TurnoFuncionario`, `AberturaCaixa`, `MovimentacaoCaixa`, `Sangria` | Funcionário vinculado ao turno/caixa/movimentação |
| `turnoFuncionarioId` | `AberturaCaixa`, `Sangria`, `FechamentoCaixa` | Turno vinculado ao caixa/sangria/fechamento |
| `autorizadoPor` | `Sangria` | Nome de quem autorizou a sangria |
| `autorizadoCargo` | `Sangria` | Cargo de quem autorizou a sangria |

### 4. Auditoria

| Nome | Entidade | Significado |
|------|----------|-------------|
| `funcionarioId` (FK) | `AuditLog` | Funcionário que executou a ação auditada |
| `funcionarioEmail` | `AuditLog` | Email do funcionário no momento da ação |
| `actorId` | `AuditLog` | ID do ator (genérico; pode ser sistema, super-admin, etc.) |
| `action` | `AuditLog` | Ação executada |

---

## Classificação dos Conceitos

### A — Identidade autenticada

> **Definição:** quem está fazendo a requisição HTTP agora.

Representações encontradas:

```text
request.user.id
request.user
request.user.cargo
request.user.tenantId
funcionarioIdFromJwt (turno.controller.ts)
currentUser (caixa.service.ts)
```

Fonte da verdade: **JWT**.

### B — Executor da ação

> **Definição:** o funcionário que executa uma ação operacional específica. No modelo atual, o executor é sempre o usuário autenticado (exceto ações admin explícitas).

Representações encontradas:

```text
garcomId (DTOs de pedido)
funcionarioId (DTOs de turno, parâmetros de caixa)
```

Problema: **há dois nomes para a mesma coisa** (`garcomId` e `funcionarioId`). Ambos representam o `Funcionario.id` do executor.

### C — Autor/criador

> **Definição:** quem criou um registro (pedido, comanda). Pode ser `GARCOM` ou `CLIENTE`.

Representações encontradas:

```text
Pedido.criadoPorId
Pedido.criadoPorTipo
Comanda.criadoPorId
Comanda.criadoPorTipo
```

Problema: os métodos `create`, `createFromCliente` e `createPedidoGarcom` **não preenchem** esses campos. `createPedidoGarcom` recebe `garcomId` no DTO, mas não o usa para setar `criadoPorId`/`criadoPorTipo`.

### D — Funcionário persistido em campos de domínio

> **Definição:** referências a `Funcionario` em entidades que representam um papel específico no domínio.

Representações encontradas:

```text
retiradoPorGarcomId   → quem retirou
garcomEntregaId       → quem entregou
deixadoPorGarcomId    → quem deixou no ambiente
funcionarioId         → turno, caixa, movimentação
autorizadoPor         → quem autorizou sangria
```

Esses nomes são **bons** e devem permanecer, porque cada um carrega significado de domínio.

### E — Campos financeiros

> **Definição:** identificadores de caixa, turno e movimentação.

Representações encontradas:

```text
aberturaCaixaId   → FK da abertura de caixa
caixaId           → filtro de analytics (alias de aberturaCaixaId)
turnoFuncionarioId→ FK do turno vinculado
funcionarioId     → operador do caixa
```

`caixaId` e `aberturaCaixaId` representam a **mesma entidade** (AberturaCaixa). Isso é uma inconsistência de nomenclatura. Deveria haver apenas `aberturaCaixaId`.

### F — Auditoria externa

> **Definição:** registro de quem executou uma ação para fins de auditoria.

Representações encontradas:

```text
AuditLog.funcionarioId
AuditLog.funcionarioEmail
AuditLog.actorId
```

`actorId` é o nome genérico correto para quando o ator pode ser sistema, super-admin, webhook, etc. `funcionarioId` é específico para ações de funcionários tenant.

---

## Problemas de Nomenclatura Encontrados

### P1 — Dois nomes para o executor: `garcomId` e `funcionarioId`

No backend, DTOs de pedido usam `garcomId`, enquanto DTOs/serviços de turno e caixa usam `funcionarioId`. Ambos são o `Funcionario.id` do executor autenticado.

Impacto: confusão sobre se há diferença semântica. Não há.

### P2 — `garcomId` enviado pelo frontend é redundante e perigoso

O frontend já autentica com JWT. Enviar `garcomId` no body permite spoofing de identidade operacional.

Impacto: segurança (detalhado na Sprint 3.7.1).

### P3 — Campos `criadoPor`/`criadoPorTipo` não são preenchidos

Nenhum dos três métodos de criação de pedido (`create`, `createFromCliente`, `createPedidoGarcom`) preenche `criadoPorId`/`criadoPorTipo`. A entidade `Pedido` tem os campos, mas eles ficam sempre `NULL`.

Impacto: perda de rastreabilidade de quem criou o pedido. O `createPedidoGarcom` recebe `garcomId` e poderia facilmente preencher.

### P4 — Inconsistência `caixaId` vs `aberturaCaixaId`

`aberturaCaixaId` é usado em entidades e DTOs de caixa. `caixaId` aparece apenas em `filtro-analytics-financeiro.dto.ts` como filtro. Ambos referem-se à `AberturaCaixa`.

Impacto: confusão na API de analytics. Recomenda-se unificar para `aberturaCaixaId`.

### P5 — `funcionarioId` e `garcomId` coexistem no frontend de analytics

`frontend/src/types/analytics-financeiro.ts` declara **ambos** `funcionarioId?` e `garcomId?`. Eles provavelmente representam a mesma entidade ou conceitos sobrepostos.

Impacto: tipos confusos; risco de filtro errado na UI.

### P6 — Frontend passa `user.id` manualmente para services

`pedidoService.ts`, `rankingService.ts`, `turnoService.ts` e telas do garçom recebem `garcomId`/`funcionarioId` como parâmetro. Depois da Sprint 3.7.2, esses parâmetros devem desaparecer dos services que executam ações.

### P7 — Não há nome padronizado para "executor derivado do JWT"

Não existe um nome canônico no backend para o parâmetro que representa o executor autenticado. Hoje cada service usa o nome que veio do DTO (`garcomId` ou `funcionarioId`).

---

## Padrão Recomendado

### Backend — Controller

```ts
import { CurrentUser } from '../../auth/decorators/current-user.decorator';

@Patch('item/:id/retirar')
retirarItem(
  @Param('id', ParseUUIDPipe) id: string,
  @CurrentUser() currentUser: CurrentUserPayload,
) {
  return this.pedidoService.retirarItem(id, currentUser.id);
}
```

Nome oficial para o objeto autenticado no controller: **`currentUser`**.

Tipo recomendado:

```ts
interface CurrentUserPayload {
  id: string;           // Funcionario.id
  email: string;
  nome: string;
  cargo: Cargo;
  tenantId: string | null;
  ambienteId?: string;
}
```

> Observação: `request.user` já tem essa estrutura hoje. O `JwtStrategy` poderia tipar o retorno de `validate` como `CurrentUserPayload` para evitar `any`.

### Backend — Service

Para ações operacionais executadas pelo próprio usuário autenticado:

```ts
async retirarItem(
  itemPedidoId: string,
  executorId: string,
): Promise<ItemPedido> { ... }
```

Nome oficial para o ID do executor no service: **`executorId`**.

Quando o service se refere a um funcionário genérico (turno, caixa, ranking), pode usar **`funcionarioId`** — desde que não seja uma identidade enviada pelo frontend para executar ação.

Regras:

- Use `executorId` quando o service executa uma ação em nome do usuário autenticado.
- Use `funcionarioId` quando o service busca dados de um funcionário (turno, ranking, caixa).
- Nunca use `garcomId` como parâmetro de service quando o backend pode derivar do JWT.

### Backend — DTOs

Remover campos de identidade de DTOs de ação operacional:

| DTO | Campo a remover |
|-----|-----------------|
| `RetirarItemDto` | `garcomId` |
| `MarcarEntregueDto` | `garcomId` |
| `DeixarNoAmbienteDto` | `garcomId` |
| `CreatePedidoGarcomDto` | `garcomId` |
| `CheckInDto` | `funcionarioId` (já sobrescrito no controller, torna-se obsoleto) |
| `CheckOutDto` | `funcionarioId` (já sobrescrito no controller, torna-se obsoleto) |

> Nota: `CheckInDto`/`CheckOutDto` já têm seu `funcionarioId` sobrescrito no controller. Remover o campo do DTO é a coisa certa, mas requer ajuste no frontend.

### Backend — Entidades

**Manter** nomes ricos de domínio:

```text
ItemPedido.retiradoPorGarcomId
ItemPedido.garcomEntregaId
ItemPedido.deixadoPorGarcomId
Pedido.criadoPorId
Pedido.entreguePorId
Comanda.criadoPorId
RetiradaItem.garcomId
TurnoFuncionario.funcionarioId
AberturaCaixa.funcionarioId
MovimentacaoCaixa.funcionarioId
Sangria.funcionarioId
Sangria.autorizadoPor
Sangria.autorizadoCargo
AuditLog.funcionarioId
AuditLog.actorId
```

### Backend — Caixa

Manter a distinção:

- `funcionarioId`: operador autenticado que abriu/fechou/usou o caixa.
- `turnoFuncionarioId`: turno vinculado ao caixa (pode ser null para ADMIN/GERENTE).
- `aberturaCaixaId`: FK da abertura de caixa.
- Renomear `caixaId` (filtro analytics) para `aberturaCaixaId`.

### Frontend

```ts
const { user } = useAuth(); // user.id = Funcionario.id
```

- Usar `user` apenas para **exibir** dados do funcionário logado.
- **Não enviar** `garcomId`, `funcionarioId` ou `executorId` no body quando o backend pode derivar do JWT.
- Exceção: URLs de consulta onde o backend precisa do ID de outro funcionário (ex: `GET /turnos/funcionario/:funcionarioId`, `GET /analytics/garcons/:garcomId/estatisticas`). Nesses casos, o nome deve refletir o recurso: `funcionarioId` para turno/ranking genérico; `garcomId` apenas se o endpoint for especificamente de garçom.

### Recomendação para endpoints de consulta

| Recurso | Nome do parâmetro |
|---------|-------------------|
| Turno de funcionário | `funcionarioId` |
| Estatísticas de garçom | `funcionarioId` (unificar) |
| Medalhas de garçom | `funcionarioId` (unificar) |
| Caixa por funcionário | `funcionarioId` |
| Filtro de analytics financeiro | `funcionarioId` (remover `garcomId`) |

A duplicação `funcionarioId` + `garcomId` em `analytics-financeiro.ts` deve ser eliminada.

### Cenários especiais

#### Admin agindo por outro funcionário

**Não existe** hoje no sistema. Se surgir, deve ser explicitamente nomeado como `targetFuncionarioId` e **nunca** confundido com `executorId`.

#### Sistema / Scheduler

Ações não-humanas devem usar `actorId = 'system'` ou `systemActor` nos logs de auditoria. Não devem usar `funcionarioId`.

---

## Campos que Devem Permanecer como Estão

| Campo | Justificativa |
|-------|---------------|
| `ItemPedido.retiradoPorGarcomId` | Nome rico de domínio; usado por ranking, medalhas, SLA |
| `ItemPedido.garcomEntregaId` | Nome rico de domínio; distingue entrega da retirada |
| `ItemPedido.deixadoPorGarcomId` | Nome rico de domínio; ação específica |
| `Pedido.criadoPorId` / `criadoPorTipo` | Nome rico; distingue GARCOM de CLIENTE |
| `Pedido.entreguePorId` | Nome rico de domínio |
| `Comanda.criadoPorId` / `criadoPorTipo` | Nome rico de domínio |
| `RetiradaItem.garcomId` | Entidade de histórico de retiradas; semântica específica |
| `TurnoFuncionario.funcionarioId` | Entidade de turno; semântica específica |
| `AberturaCaixa.funcionarioId` | Entidade de caixa; semântica específica |
| `MovimentacaoCaixa.funcionarioId` | Entidade de movimentação; semântica específica |
| `Sangria.funcionarioId` | Entidade de sangria; semântica específica |
| `Sangria.autorizadoPor` / `autorizadoCargo` | Nome rico; distingue quem autorizou |
| `AuditLog.funcionarioId` | Entidade de auditoria; semântica específica |
| `AuditLog.actorId` | Genérico; suporta atores não-funcionário |

---

## Campos que Devem Ser Removidos de DTOs

| DTO | Campo | Motivo |
|-----|-------|--------|
| `RetirarItemDto` | `garcomId` | Backend deriva do JWT |
| `MarcarEntregueDto` | `garcomId` | Backend deriva do JWT |
| `DeixarNoAmbienteDto` | `garcomId` | Backend deriva do JWT |
| `CreatePedidoGarcomDto` | `garcomId` | Backend deriva do JWT; e deveria preencher `criadoPorId` |
| `CheckInDto` | `funcionarioId` | Controller já sobrescreve com JWT |
| `CheckOutDto` | `funcionarioId` | Controller já sobrescreve com JWT |

---

## Campos Perigosos se Enviados pelo Frontend

| Campo | Por que é perigoso |
|-------|-------------------|
| `garcomId` | Permite spoofing de autoria em retirada, entrega e "deixar no ambiente" |
| `funcionarioId` | Permite spoofing de autoria em check-in/check-out e caixa |
| `criadoPorId` | Permite forjar autor de pedido/comanda |
| `entreguePorId` | Permite forjar entrega |

Qualquer campo que represente **identidade do executor** não deve ser enviado pelo frontend quando o backend pode derivar do JWT.

---

## Campos que Representam Entidades Diferentes e Não Devem Ser Unificados

| Campo | Entidade | Por que não unificar |
|-------|----------|---------------------|
| `turnoFuncionarioId` | Turno | Não é um funcionário; é um registro de turno |
| `aberturaCaixaId` | Caixa | Não é um funcionário; é um registro de caixa |
| `comandaId` | Comanda | Não é um funcionário |
| `actorId` (AuditLog) | Ator genérico | Pode ser sistema, webhook, super-admin |
| `autorizadoPor` | Autorizador de sangria | Pode ser gerente/admin que autorizou, não necessariamente executou |

---

## Impacto na Sprint 3.7.2

### Refactor de backend

1. Adicionar `CurrentUser` aos controllers de pedido operacional.
2. Renomear parâmetros de service de `garcomId` para `executorId`.
3. Remover `garcomId` dos DTOs de pedido.
4. Remover `funcionarioId` dos DTOs de turno (já sobrescrito pelo controller).
5. Aproveitar para corrigir `createPedidoGarcom`: usar `executorId` para preencher `criadoPorId` e `criadoPorTipo = 'GARCOM'`.
6. Considerar preencher `criadoPor` em `create` (funcionário autenticado) e `createFromCliente` (CLIENTE).
7. Renomear `caixaId` para `aberturaCaixaId` em `filtro-analytics-financeiro.dto.ts`.

### Refactor de frontend

1. Remover `garcomId` dos parâmetros de `pedidoService.ts`.
2. Remover `garcomId` de `criarPedidoGarcom`.
3. Ajustar tipos de DTOs.
4. Ajustar telas do garçom para não passar `user.id` manualmente.
5. Unificar `funcionarioId`/`garcomId` em `analytics-financeiro.ts`.
6. Manter `funcionarioId` em URLs de consulta onde o backend precisa buscar dados de um funcionário específico.

### Testes

- Ajustar mocks de `pedido.service.spec.ts` para passar `executorId` diretamente.
- Ajustar E2E para não enviar `garcomId`/`funcionarioId` no body.
- Adicionar teste de regressão: tentar enviar `garcomId` no body deve ser ignorado (campo não existe mais no DTO).

---

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Mudança de contrato de API | Atualizar `API.md`, `CAPABILITIES.md` e frontend simultaneamente |
| Testes E2E quebrados | Rodar E2E completo após refactor |
| Frontend que envia `garcomId` para endpoints antigos | TypeScript vai falhar em build após remover do tipo |
| Caixa que depende de `funcionarioId` em DTO | Revisar se algum DTO de caixa realmente precisa enviar identidade; hoje a abertura usa `turnoFuncionarioId` e o `funcionarioId` vem do JWT |
| Analytics com `funcionarioId` e `garcomId` | Unificar no backend e frontend |

---

## Próxima Sprint Recomendada

### Sprint 3.7.2 — Refactor: Identidade Operacional via JWT

**Escopo:**

1. Implementar `CurrentUser` nos controllers de pedido operacional.
2. Padronizar `executorId` nos services de ação operacional.
3. Remover `garcomId`/`funcionarioId` dos DTOs de ação.
4. Corrigir preenchimento de `criadoPorId`/`criadoPorTipo` em pedidos.
5. Ajustar frontend e testes.
6. Unificar `caixaId`/`aberturaCaixaId` e `funcionarioId`/`garcomId` em analytics.

---

## Padrão Oficial Recomendado — Resumo

| Camada | Nome | Uso |
|--------|------|-----|
| Controller (backend) | `@CurrentUser() currentUser` | Extrair usuário autenticado do JWT |
| Service (backend) | `executorId` | ID do funcionário executando a ação |
| Service (backend) | `funcionarioId` | ID de funcionário genérico em consultas/entidades |
| Entidade (backend) | `retiradoPorGarcomId`, `garcomEntregaId`, `deixadoPorGarcomId`, `criadoPorId`, `funcionarioId`, etc. | Campos de domínio — manter |
| DTO | — | Não enviar identidade de executor |
| Frontend | `user.id` | Apenas para exibição e URLs de consulta própria |
| Auditoria | `actorId`, `funcionarioId` | Manter para atores genéricos e funcionários |

---

## Classificação

[IDENTIDADE] [NOMENCLATURA] [ARQUITETURA] [BACKEND] [FRONTEND] [SEGURANÇA] [RC1 BLOCKER]

## Prioridade

ALTA

---

*Relatório gerado em 2026-06-25. Nenhum código foi alterado. Nenhum deploy foi feito.*
