# Sprint 3.7.1 — Auditoria Sistêmica da Identidade Operacional do Garçom

## Objetivo

Responder com evidência se o `garcomId` dos endpoints operacionais de pedido deve:

- **A)** continuar sendo enviado pelo frontend (com validação de igualdade ao JWT), ou
- **B)** ser derivado pelo backend a partir do usuário autenticado, ou
- **C)** usar um modelo híbrido.

> Esta sprint é **auditoria pura**. Nenhum código, DTO, migration, teste ou infra foi alterado. Nenhum deploy foi feito.

## Contexto

A Sprint 3.7 bloqueou a RC1 porque `DeixarNoAmbienteModal.tsx` não envia `garcomId`, mas o backend exige o campo no `DeixarNoAmbienteDto` desde a Sprint 2.7.4.

A correção pode ser feita de duas formas:

1. **Hotfix localizado:** adicionar `garcomId: user.id` no modal.
2. **Refactor arquitetural:** remover `garcomId` dos DTOs e usar `request.user.id` como fonte da verdade.

Antes de decidir, é necessário auditar se o backend já conhece a identidade operacional, se o frontend a conhece, e qual o impacto sistêmico e de segurança de cada opção.

## Código Auditado

### Backend — Identidade e autenticação

| Arquivo | O que foi verificado |
|---------|----------------------|
| `backend/src/auth/strategies/jwt.strategy.ts` | Payload do JWT: `sub = user.id` do `Funcionario`; `cargo`, `tenantId`, `email`, `nome`, `ambienteId` |
| `backend/src/auth/guards/jwt-auth.guard.ts` | Popula `request.user` a partir do JWT; prioriza Bearer header sobre cookie |
| `backend/src/auth/guards/roles.guard.ts` | Lê `user.cargo` de `request.user` |
| `backend/src/auth/guards/employee-session.guard.ts` | Lê `user.id` e `user.tenantId` para verificar turno ativo |
| `backend/src/auth/decorators/current-user.decorator.ts` | Decorator `@CurrentUser()` que expõe `request.user` |

### Backend — Pedido

| Arquivo | O que foi verificado |
|---------|----------------------|
| `backend/src/modulos/pedido/pedido.controller.ts` | Endpoints `PATCH /pedidos/item/:id/retirar`, `PATCH /pedidos/item/:id/deixar-no-ambiente`, `PATCH /pedidos/item/:id/marcar-entregue`, `POST /pedidos/garcom` |
| `backend/src/modulos/pedido/pedido.service.ts` | Métodos `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue`, `createPedidoGarcom` |
| `backend/src/modulos/pedido/dto/retirar-item.dto.ts` | Requer `garcomId` |
| `backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts` | Requer `garcomId` |
| `backend/src/modulos/pedido/dto/marcar-entregue.dto.ts` | Requer `garcomId` |
| `backend/src/modulos/pedido/dto/create-pedido-garcom.dto.ts` | Requer `garcomId` |

### Frontend — Identidade e pedido

| Arquivo | O que foi verificado |
|---------|----------------------|
| `frontend/src/context/AuthContext.tsx` | Decodifica JWT; `user.id` é o ID do funcionário |
| `frontend/src/types/auth.ts` | Interface `User` com `id`, `cargo`, `role`, `empresaId`, `ambienteId` |
| `frontend/src/services/api.ts` | Envia `Authorization: Bearer <token>` do `sessionStorage` (isolado por aba) |
| `frontend/src/services/pedidoService.ts` | `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente`, `criarPedidoGarcom` |
| `frontend/src/types/ponto-entrega.dto.ts` | `DeixarNoAmbienteDto` sem `garcomId` |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | Usa `useAuth`; passa `user.id` para `retirarItem` e `marcarComoEntregue`, mas não passa para `DeixarNoAmbienteModal` |
| `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` | Não recebe e não envia `garcomId` |
| `frontend/src/context/TurnoContext.tsx` | Usa `user.id` para verificar turno ativo |

### Fontes documentais

| Arquivo | Aprendizado principal |
|---------|----------------------|
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_RELEASE_READINESS_RC1.md` | RC1 bloqueado por falta de `garcomId` no modal |
| `docs/sessions/2026-06-24/RELATORIO_SPRINT_2_7_3_AUDITORIA_ENTREGA_GARCOM_METRICAS.md` | Ranking, medalhas e SLA usam exclusivamente `retiradoPorGarcomId` |
| `docs/sessions/2026-06-24/RELATORIO_SPRINT_2_7_4_CORRECAO_CLIENTE_NAO_ENCONTRADO_WEBSOCKET_METRICAS.md` | Decisão histórica de usar `garcomId` via body para manter padrão dos outros endpoints |
| `docs/sessions/2026-06-24/RELATORIO_SPRINT_2_7_5_AUDITORIA_RESPONSABILIDADE_ENTREGA.md` | Identificou que outro garçom poderia entregar item retirado por outro; métricas ficariam inconsistentes |
| `docs/sessions/2026-06-24/RELATORIO_SPRINT_2_7_6_VALIDACAO_POSSE_ENTREGA.md` | Posse foi corrigida: garçom que retira é o mesmo que entrega/deixa no ambiente; race condition protegida por UPDATE atômico |
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Máquina de estado de `ItemPedido`; regra de posse |
| `docs/current/REGRAS_NEGOCIO.md` | Pedido/ItemPedido; observação sobre ADR-0001 |
| `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` | Campos achatados para rastreabilidade; `ItemPedido` é fonte da verdade do estado atual |
| `docs/adr/2026-06-19-gerente-supervisor-operacional.md` | GERENTE é supervisor operacional; não cria produto/mesa; pode acompanhar operação |

---

## Identidade no Backend

### O backend sabe quem está autenticado?

**Sim.** O `JwtAuthGuard` valida o token e popula `request.user` com:

```ts
// backend/src/auth/strategies/jwt.strategy.ts:42
return {
  id: payload.sub,
  email: payload.email,
  cargo: payload.cargo,
  nome: payload.nome,
  tenantId: payload.tenantId || null,
  ambienteId: payload.ambienteId,
};
```

### `request.user.id` é o ID do funcionário?

**Sim.** O `sub` do JWT é o `id` do `Funcionario`:

```ts
// backend/src/auth/auth.service.ts:219
const payload = {
  id: user.id,
  sub: user.id, // mesmo id do Funcionario
  email: user.email,
  nome: user.nome,
  cargo: cargoNormalizado,
  tenantId: tenantId || null,
  ambienteId: user.ambienteId,
};
```

O `EmployeeSessionGuard` usa `user.id` para buscar o turno ativo, confirmando que o id é o funcionário.

### Existe `@CurrentUser`?

**Sim.** Decorator simples e pronto para uso:

```ts
// backend/src/auth/decorators/current-user.decorator.ts
export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
```

### Existe padrão para extrair usuário autenticado?

**Parcialmente.** O projeto usa `JwtAuthGuard` + `RolesGuard` + `EmployeeSessionGuard` em conjunto. `request.user` está disponível em todos os endpoints autenticados. No entanto, os endpoints de pedido operacional **não usam** `@CurrentUser()` ou `@Req()` — eles dependem exclusivamente do `garcomId` enviado no body.

---

## Identidade no Frontend

### O frontend sabe o funcionário logado?

**Sim.** O `AuthContext` decodifica o JWT e expõe `user` com `id`, `cargo`, `nome`, etc. O `sessionStorage` mantém o token isolado por aba, evitando que o cookie compartilhado sobrescreva a sessão de outro usuário.

### `user.id` no frontend é o mesmo ID esperado pelo backend?

**Sim.** O token é o mesmo que o backend gera. `user.id` no frontend === `request.user.id` no backend === `Funcionario.id`.

### Onde o frontend já usa `user.id` como `garcomId`?

| Fluxo | Uso de `user.id` |
|-------|------------------|
| `retirarItem` | `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx:185` |
| `marcarComoEntregue` | `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx:212` |
| `criarPedidoGarcom` | `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx:240` |
| Ranking do garçom | `frontend/src/app/(protected)/garcom/ranking/page.tsx:46` |
| Check-in | `frontend/src/components/guards/CheckInGuard.tsx:29` |
| TurnoContext | `frontend/src/context/TurnoContext.tsx:65` |

### Onde o frontend NÃO usa `user.id`?

| Fluxo | Problema |
|-------|----------|
| `deixarNoAmbiente` | `DeixarNoAmbienteModal.tsx` não recebe `user.id` e não envia `garcomId` |

---

## Endpoints de Pedido — Análise

### `PATCH /pedidos/item/:id/retirar`

- Controller recebe `RetirarItemDto` com `garcomId`.
- Service valida:
  - `garcomId` existe como `Funcionario`.
  - `garcomId` tem turno ativo.
  - Item está `PRONTO` e `retirado_por_garcom_id IS NULL` (UPDATE atômico).
- Não recebe `@Req()` nem `@CurrentUser()`.

### `PATCH /pedidos/item/:id/deixar-no-ambiente`

- Controller recebe `DeixarNoAmbienteDto` com `garcomId`.
- Service valida:
  - Item está `RETIRADO`.
  - `garcomId` existe.
  - `garcomId` tem turno ativo.
  - `item.retiradoPorGarcomId === dto.garcomId` (posse).
- Não recebe `@Req()` nem `@CurrentUser()`.

### `PATCH /pedidos/item/:id/marcar-entregue`

- Controller recebe `MarcarEntregueDto` com `garcomId`.
- Service valida:
  - Item está `RETIRADO`.
  - `garcomId` existe.
  - `garcomId` tem turno ativo.
  - `item.retiradoPorGarcomId === dto.garcomId` (posse).
- Não recebe `@Req()` nem `@CurrentUser()`.

### `POST /pedidos/garcom`

- Controller recebe `CreatePedidoGarcomDto` com `garcomId`.
- Service usa `garcomId` para setar `criadoPorId` / `criadoPorTipo` do `Pedido`.
- Não valida se `garcomId` corresponde ao usuário autenticado.

---

## Fluxos Conectados — Impacto

### Garçom (check-in, retirar, entregar, deixar no ambiente, ranking)

- `retiradoPorGarcomId` é a **autoria operacional principal**.
- Ranking (`AnalyticsService`) e medalhas (`MedalhaService`) usam **exclusivamente** `retiradoPorGarcomId`.
- SLA (`tempoReacaoMinutos < 2`) é atribuído ao `retiradoPorGarcomId`.
- Se um garçom autenticado puder enviar `garcomId` de outro, o outro recebe crédito por uma ação que não executou.

### Cozinha / ambiente de preparo

- Cozinha atualiza status de `FEITO` → `EM_PREPARO` → `PRONTO`.
- Cozinha não envia `garcomId`; usa `UpdateItemPedidoStatusDto`.
- Não impactado pela decisão de `garcomId`.

### Cliente QR / comanda pública

- Cliente escuta `item_deixado_no_ambiente` em `public_comanda_{tenantId}_{comandaId}`.
- O evento só é emitido se `deixarNoAmbiente` for bem-sucedido.
- O payload inclui `garcomId` e `garcomNome`. Se o `garcomId` puder ser spoofado, o cliente recebe informação incorreta de quem deixou o item.

### Comanda, mesa, ponto de entrega, cardápio, evento, couvert

- Não dependem diretamente de `garcomId` nos endpoints auditados.
- Comanda e mesa já têm hardening cross-tenant validado na Sprint 3.7.

### Analytics / ranking / medalhas / SLA

- Todos derivam de `retiradoPorGarcomId`.
- A decisão de identidade afeta a **corretude** desses dados: quem executou a retirada é quem deve ser creditado.

---

## Segurança — Cenários Avaliados

### Cenário A — Garçom João autenticado envia `garcomId` da Maria

Hoje, se João tiver turno ativo e enviar `garcomId: Maria.id`:

- **Retirar item:** o backend verifica se Maria existe e tem turno ativo. Se sim, o item é registrado como retirado por Maria. João realmente retirou o item, mas Maria aparece como `retiradoPorGarcomId`. **Spoofing possível.**
- **Marcar entregue:** se o item já foi retirado por Maria, o sistema permite. João entrega, mas Maria é registrada como `garcomEntregaId`. **Spoofing possível.**
- **Deixar no ambiente:** se o item já foi retirado por Maria, o sistema permite. João declara cliente não encontrado, mas Maria é registrada como `deixadoPorGarcomId`. **Spoofing possível.**

A validação de posse (`item.retiradoPorGarcomId !== dto.garcomId`) **não bloqueia** quando o spoofing é consistente (João primeiro retira como Maria, depois tudo parece legítimo para Maria).

### Cenário B — ADMIN autenticado envia `garcomId` de um garçom

- Os endpoints `retirar`, `marcar-entregue` e `deixar-no-ambiente` permitem `ADMIN` (além de `GARCOM`).
- Se ADMIN enviar `garcomId` de um garçom, o sistema pode registrar o garçom como executor, mesmo que ADMIN seja quem está operando.
- Não existe regra de negócio documentada que autorize ADMIN a agir em nome de um garçom nesses endpoints.
- ADMIN pode não ter turno ativo; a validação de turno exigiria que o garçom cujo ID foi enviado tivesse turno ativo.

### Cenário C — GERENTE autenticado tenta retirar ou entregar

- Os endpoints de `retirar`, `marcar-entregue` e `deixar-no-ambiente` não incluem `GERENTE` em `@Roles`.
- GERENTE receberia 403 se tentasse.
- Portanto, GERENTE não é impactado pela decisão de `garcomId` nestes endpoints.

### Conclusão de segurança

O envio de `garcomId` no body **abre um vetor de spoofing de autoria operacional**. A validação de posse atual protege contra entrega por outro garçom, mas **não protege contra um garçom executar ações usando a identidade de outro**. Isso contamina `retiradoPorGarcomId`, `garcomEntregaId`, `deixadoPorGarcomId`, e consequentemente ranking, medalhas, SLA e auditoria.

---

## Opções

### Opção A — Manter `garcomId` no DTO, validar igualdade com `request.user.id`

**Implementação:**
- Adicionar `garcomId: user.id` no `DeixarNoAmbienteModal`.
- Adicionar validação no backend: `dto.garcomId === request.user.id`.
- Exceção: se houver regra de ADMIN agir por outro, explicitar.

**Prós:**
- Menor churn de código.
- Mantém padrão histórico dos DTOs.
- Desbloqueia RC1 rapidamente com hotfix no frontend.

**Contras:**
- Ainda permite que o valor enviado pelo frontend seja diferente do JWT se a validação for esquecida ou bypassada.
- Dados redundantes entre frontend e backend.
- Não elimina o vetor de spoofing; apenas adiciona uma camada de defesa.

### Opção B — Remover `garcomId` dos DTOs e derivar do JWT

**Implementação:**
- Controllers passam a receber `@CurrentUser() user`.
- Services recebem `garcomId` derivado de `user.id`.
- DTOs perdem `garcomId`.
- Frontend deixa de enviar `garcomId` nesses endpoints.
- Testes unitários e E2E são ajustados.

**Prós:**
- Fonte única da verdade: JWT.
- Elimina spoofing de autoria operacional.
- Simplifica frontend: `user.id` não precisa mais ser passado manualmente para o service.
- Alinhado com a regra de negócio "quem está autenticado é quem executa".

**Contras:**
- Refactor maior que o hotfix.
- Requer ajuste em DTOs, controllers, services, frontend e testes.
- `POST /pedidos/garcom` também envia `garcomId` e deveria ser incluído no refactor para consistência.

### Opção C — Híbrido: GARCOM usa JWT, ADMIN pode informar `garcomId`

**Implementação:**
- GARCOM não envia `garcomId` (derivado do JWT).
- ADMIN pode enviar `garcomId` para agir em nome de outro garçom.

**Prós:**
- Preserva flexibilidade para ADMIN.

**Contras:**
- Não existe regra de negócio documentada para ADMIN agir como/ por outro garçom.
- Aumenta complexidade sem necessidade clara.
- Gerente não tem permissão nesses endpoints, então não há caso de "supervisão que precisa executar por outro".

---

## Decisão Recomendada

### Opção B — Backend deve derivar o garçom do usuário autenticado.

### Justificativa

1. **O backend já conhece a identidade correta.** `request.user.id` é o `Funcionario.id`. Não há razão técnica para pedir o mesmo dado no body.
2. **A regra de negócio é clara:** quem executa a ação é o garçom autenticado. A posse da entrega já foi modelada com `retiradoPorGarcomId`. O executor subsequente é sempre o mesmo.
3. **Spoofing real:** enviar `garcomId` no body permite que um garçom execute ações em nome de outro, contaminando ranking, medalhas, SLA e auditoria.
4. **Inconsistência atual:** vários fluxos do frontend já enviam `user.id` (retirar, entregar, criar pedido), exceto o modal de deixar no ambiente. A origem do dado é a mesma; o backend pode obtê-la diretamente.
5. **Simplificação:** remover o campo dos DTOs reduz a superfície de bugs e elimina a necessidade de sincronização de tipos entre frontend e backend.
6. **Não há caso de uso para ADMIN/GERENTE agir por outro garçom** nesses endpoints específicos. Gerente nem sequer tem acesso. ADMIN pode usar a própria identidade se necessário, mas não há evidência de necessidade operacional.

---

## Impacto da Decisão

### O que melhora

- **Segurança:** elimina vetor de spoofing de autoria.
- **Consistência:** ranking, medalhas e SLA refletem o executor real.
- **Manutenibilidade:** menos campos nos DTOs; menos risco de tipos divergentes.
- **UX do frontend:** services passam a ter uma assinatura mais simples para essas operações.

### O que quebra / precisa mudar

| Camada | Mudança |
|--------|---------|
| Backend DTOs | Remover `garcomId` de `RetirarItemDto`, `MarcarEntregueDto`, `DeixarNoAmbienteDto`, e considerar `CreatePedidoGarcomDto` |
| Backend controllers | Adicionar `@CurrentUser()` nos endpoints de retirar, entregar, deixar no ambiente e criar pedido garçom |
| Backend services | Usar `garcomId = user.id` recebido do controller; manter validações de existência, turno e posse |
| Frontend services | `retirarItem(itemId)`, `marcarComoEntregue(itemId)`, `deixarNoAmbiente(itemId, motivo)`, `criarPedidoGarcom({ clienteId, itens, ... })` |
| Frontend modal | `DeixarNoAmbienteModal` não precisa mais saber de `user.id` |
| Frontend page | `pedidos-prontos/page.tsx` não precisa mais passar `user.id` para `retirarItem` e `marcarComoEntregue` |
| Frontend types | `DeixarNoAmbienteDto` fica apenas com `motivo?`; `RetirarItemDto` e `MarcarEntregueDto` podem ser removidos ou simplificados |
| Testes unitários | `pedido.service.spec.ts` passa `garcomId` diretamente para o service (não via DTO) |
| Testes E2E | `deixado-no-ambiente.e2e-spec.ts`, `posse-entrega.e2e-spec.ts`, `jornada-operacional-papeis-reais.e2e-spec.ts` deixam de enviar `garcomId` no body; fazem login como o garçom correto |
| Documentação | Atualizar `API.md`, `REGRAS_NEGOCIO.md` e ADRs se necessário |

### O que não muda

- Regra de posse (`retiradoPorGarcomId` deve ser o mesmo executor).
- Validação de turno ativo.
- UPDATE atômico de `retirarItem`.
- WebSocket rooms e payloads.
- Máquina de estado de `ItemPedido`.
- Ranking, medalhas e SLA continuam usando `retiradoPorGarcomId`.

---

## Próxima Sprint Recomendada

### Sprint 3.7.2 — Refactor: Identidade Operacional via JWT

**Objetivo:** implementar a Opção B para os endpoints operacionais de garçom.

**Tarefas:**

1. Backend:
   - Adicionar `@CurrentUser()` em `PedidoController` para `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue` e `createPedidoGarcom`.
   - Remover `garcomId` dos DTOs correspondentes.
   - Passar `garcomId = user.id` para os services.
   - Manter validações de existência do funcionário, turno ativo e posse.
   - Adicionar testes de spoofing (tentar agir com `garcomId` diferente do JWT deve ser ignorado porque o DTO não terá mais o campo).

2. Frontend:
   - Remover `garcomId` dos parâmetros de `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente` e `criarPedidoGarcom`.
   - Ajustar `DeixarNoAmbienteModal` para não depender de `user.id`.
   - Ajustar `pedidos-prontos/page.tsx` e `garcom/novo-pedido/page.tsx`.
   - Atualizar tipos (`ponto-entrega.dto.ts`, `pedido.dto.ts`).
   - Atualizar testes de serviço.

3. QA:
   - Reexecutar `npm run lint`, `npm run build`, `npm test` no backend.
   - Reexecutar `npm run lint`, `npm run typecheck`, `npm run build` no frontend.
   - Subir Docker e rodar E2E:
     ```powershell
     $env:DB_PORT='5433'; $env:DB_HOST='127.0.0.1'
     npx jest --config ./test/jest-e2e.json --testPathPattern="posse-entrega|deixado-no-ambiente|jornada-operacional" --runInBand
     ```

4. Documentação:
   - Atualizar `API.md` para refletir que `garcomId` não é mais enviado no body.
   - Atualizar ADRs/relatórios se necessário.

### Se a pressão por RC1 for alta

Pode-se fazer um **hotfix temporário** na Sprint 3.7.2 em duas etapas:

1. **Etapa 1 (desbloqueio rápido):** adicionar `garcomId: user.id` no `DeixarNoAmbienteModal` e passar via prop.
2. **Etapa 2 (refactor):** implementar a Opção B completamente.

A Etapa 1 não deve substituir a Etapa 2. A Etapa 2 é a correção arquitetural e de segurança definitiva.

---

## Fonte Correta da Identidade Operacional

**Backend (JWT)** — `request.user.id`.

## Resumo Executivo

- A identidade operacional do garçom já está disponível no backend via JWT.
- O frontend já a conhece via `useAuth()`.
- Enviar `garcomId` no body é redundante e cria risco de spoofing.
- **Recomendação:** derivar `garcomId` do JWT no backend (Opção B).
- **Próxima sprint:** refactor backend + frontend para remover `garcomId` dos DTOs e services; revalidar E2E; documentar.
- Se necessário, um hotfix frontend pode desbloquear RC1 imediatamente, mas deve ser seguido pelo refactor.

---

## Classificação

[SEGURANÇA] [IDENTIDADE] [GARÇOM] [ENTREGA] [FRONTEND/BACKEND CONTRACT] [RELEASE BLOCKER] [RC1]

## Prioridade

MÁXIMA

---

*Relatório gerado em 2026-06-25. Nenhum código foi alterado. Nenhum deploy foi feito.*
