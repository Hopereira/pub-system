# Relatório Sprint 2.6 — Jornada Pública QR / Cliente (E2E)

**Data:** 2026-06-22
**Arquivo de teste:** `backend/test/jornada-publica-qr.e2e-spec.ts`
**Resultado:** ✅ **22/22 testes passando** — lint (0 erros) e build OK
**Comando:** `npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-publica-qr --runInBand`

---

## 1. Objetivo

Eliminar o gap de cobertura E2E da **Jornada 4 (Cliente Final / QR Code)** levantado na Sprint 2.3:
exercitar o fluxo público do cliente — **sem autenticação** — ponta a ponta, validando rotas reais,
payloads reais, parsing de decimais e o modelo de isolamento multi-tenant das rotas públicas.

Princípios seguidos:
- **Nenhuma alteração em código de produção.** O comportamento real foi auditado e os testes
  refletem exatamente o que o sistema faz hoje (sem inventar rotas ou respostas).
- Onde o comportamento real diverge da expectativa intuitiva de isolamento, o teste **documenta o
  risco** explicitamente (nome `RISCO:` + comentário), em vez de mascarar com um workaround.

---

## 2. Ambiente

| Item | Valor |
|------|-------|
| Banco | Container Docker `pub_system_db_5433` → `127.0.0.1:5433` |
| Redis | Container `pub_system_redis` → `127.0.0.1:6380` |
| Config | `backend/.env` (gitignored, `DB_PORT=5433` / `REDIS_PORT=6380`) |
| Execução | `--runInBand` (estado compartilhado entre fases via IDs) |

> A porta 5433 é necessária porque a 5432 está ocupada pelo PostgreSQL nativo do Windows
> (mesmo cenário da Sprint 2.5). Não afeta produção nem CI.

**Bloqueio inicial:** o Docker Desktop estava parado e o container `pub_system_db_5433` em
`Exited (255)`. Após `docker start pub_system_db_5433 pub_system_redis`, a porta 5433 passou a
aceitar conexões e a suíte rodou normalmente.

---

## 3. Rotas públicas auditadas e cobertas

| Método | Rota | Decorators | Cobertura |
|--------|------|-----------|-----------|
| `GET` | `/produtos/publicos/cardapio` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ cardápio + isolamento por `x-tenant-id` |
| `GET` | `/mesas/publicas/livres` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ mesas livres + isolamento |
| `GET` | `/pontos-entrega/publicos/ativos` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ pontos ativos |
| `POST` | `/comandas` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ criação pública (mesa) |
| `GET` | `/comandas/recuperar?q=` | `@Public` | ✅ recuperar por ID |
| `GET` | `/comandas/:id/public` | `@Public @SkipTenantGuard` | ✅ visão pública (QR) |
| `GET` | `/comandas/:id/agregados` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ agregados |
| `PATCH` | `/comandas/:id/local` | `@Public @SkipTenantGuard` | ✅ troca de mesa |
| `PATCH` | `/comandas/:id/ponto-entrega` | `@Public` | ✅ troca de ponto |
| `POST` | `/pedidos/cliente` | `@Public @SkipTenantGuard @SkipRateLimit` | ✅ pedido público |

---

## 4. Fases e casos de teste (22)

### FASE 1 — Cardápio e listagens públicas (4)
- Cardápio público lista produtos do tenant (via `x-tenant-id`).
- Mesas livres públicas do tenant.
- Pontos de entrega ativos do tenant.
- Cardápio com tenant inexistente → lista **vazia** (não vaza dados).

### FASE 2 — Criar e recuperar comanda (5)
- Cria comanda pública em mesa → `201`, `status=ABERTA`.
- Recupera comanda por ID (`/recuperar?q=`) → `200`.
- Visão pública via QR (`/:id/public`) → `200` + `publicAccessToken`.
- ID inexistente → `404` (sem vazar dados).
- **Capability:** `/:id/public` acessível por UUID independente do `x-tenant-id` → `200`.
- **Resolução por recurso:** comanda criada herda o tenant da mesa informada.

### FASE 3 — Pedido público (5)
- Cria pedido público na comanda → `201`, `total=36` (3 × R$12).
- Comanda pública exibe o pedido criado (total por pedido + itens, decimais como string).
- **RISCO:** rota pública aceita pedido em comanda **FECHADA** (`201`, sem validação de status).
- **RISCO:** pedido público criado no tenant da comanda-alvo (`x-tenant-id` ignorado).
- Produto inexistente → `404`.

### FASE 4 — Atualizar local da comanda (4)
- Atualiza para ponto de entrega → `200`.
- Visão pública reflete o ponto de entrega (e mantém a mesa — vide nota).
- **RISCO:** aceita ponto de entrega de **outro tenant** (`200`, sem filtro de tenant).
- Troca de mesa via `PATCH /:id/local` → `200`.

### FASE 5 — Agregados e isolamento (3)
- Agregados da comanda → `200` (lista).
- Tenant externo **não** lista produtos do tenant principal no cardápio.
- Tenant externo **não** lista mesas do tenant principal.

---

## 5. Modelo de segurança das rotas públicas (descoberta-chave)

Existem **dois modelos distintos** de acesso nas rotas públicas — ambos confirmados por código e por teste:

### 5.1 Listagens → isoladas por `x-tenant-id` ✅
`/produtos/publicos/cardapio`, `/mesas/publicas/livres`, `/pontos-entrega/publicos/ativos`
resolvem o tenant pelo header/slug e **filtram corretamente**. Cross-tenant não vaza
(FASE 1 e FASE 5 comprovam).

### 5.2 Recursos por UUID → modelo *capability-URL* ⚠️
`/comandas/:id/public`, `POST /pedidos/cliente`, `PATCH /comandas/:id/ponto-entrega`
usam `rawRepository` por **UUID, sem filtro de tenant**. O "segredo" que protege o recurso
é a posse do UUID (impresso no QR Code), **não** o header `x-tenant-id`.

Isto é coerente com o uso real (o cliente acessa via QR sem saber seu tenant), mas implica que:
- Qualquer um com o UUID da comanda lê a comanda (cross-tenant inclusive).
- O pedido é criado herdando o tenant **da comanda-alvo**, ignorando o `x-tenant-id` enviado.

---

## 6. Riscos identificados (NÃO corrigidos — exigem decisão do produto)

| # | Severidade | Comportamento real | Local | Recomendação |
|---|-----------|--------------------|-------|--------------|
| R1 | **Alta** | `POST /pedidos/cliente` cria pedido em comanda **FECHADA** (sem checar status) | `pedido.service.ts` → `createFromCliente()` | Adicionar guarda `if (comanda.status !== ABERTA) throw BadRequest` |
| R2 | **Média** | `PATCH /comandas/:id/ponto-entrega` aceita ponto de entrega de **outro tenant** | `comanda.service.ts` → `updatePontoEntrega()` (rawRepository sem filtro) | Validar `ponto.tenantId === comanda.tenantId` |
| R3 | **Média** | `/comandas/:id/public` retorna comanda de qualquer tenant por UUID | `comanda.service.ts` → `findPublicOne()` | Aceitável se o UUID for tratado como capability; senão exigir `publicAccessToken` |
| R4 | **Baixa** | `PATCH /:id/ponto-entrega` não limpa a `mesa` (comanda fica com mesa **e** ponto) | `updatePontoEntrega()` | Confirmar regra de negócio (intencional?) |

> Nenhum desses pontos foi alterado nesta sprint, conforme regra de **não modificar código de
> produção sem bug confirmado**. São apresentados para decisão do time/produto. Os testes os
> cobrem com asserções que refletem o comportamento atual (nomeados com prefixo `RISCO:`),
> servindo como *characterization tests* — se o comportamento for corrigido, o teste falhará e
> deverá ser atualizado junto com a correção.

---

## 7. Detalhes técnicos relevantes

- **Decimais como string:** TypeORM/Postgres retornam `decimal` como string; todas as asserções
  monetárias usam `parseFloat(...)` (ex.: `total`, `precoUnitario`).
- **Setup via SQL + API:** entidades base (tenant, ambiente, mesa, produto, ponto) criadas por
  SQL direto; **comandas criadas via rota pública** (evita depender dos nomes de colunas de join
  `mesaId`/`clienteId`, que não têm `@JoinColumn` explícito). Comanda fechada: criada via API e
  fechada com `UPDATE comandas SET status='FECHADA'`.
- **Mesas ocupam ao abrir comanda:** cada comanda usou uma mesa `LIVRE` dedicada (201, 204, 205,
  206…) para evitar o bloqueio "Mesa já ocupada".
- **Limpeza idempotente:** `cleanupTestData()` remove em ordem de FK (retiradas → itens → pedidos
  → comandas → produtos → pontos → mesas → ambientes → clientes → tenants), rodando antes e depois.

---

## 8. Correções de asserção durante a sprint (7)

As 7 expectativas iniciais (baseadas na hipótese de isolamento por `x-tenant-id`) foram ajustadas
ao comportamento real auditado em código:

| Teste | Esperado inicial | Real | Ação |
|-------|------------------|------|------|
| Comanda pública outro tenant | 404 | 200 | Renomeado → capability-URL |
| Criar comanda com mesa de outro tenant | 404 | 201 | Renomeado → resolução por recurso |
| Comanda exibe total | `totalComanda=36` | `undefined` | Asserção movida p/ `pedidos[0].total` + itens |
| Pedido em comanda fechada | 400 | 201 | Renomeado → `RISCO` (R1) |
| Pedido em comanda de outro tenant | 404 | 201 | Renomeado → `RISCO` (capability) + mesa dedicada |
| Visão reflete ponto (mesa null) | `mesa=null` | mesa mantida | Removida asserção + nota R4 |
| Ponto de entrega de outro tenant | 404 | 200 | Renomeado → `RISCO` (R2) |

---

## 9. Arquivos alterados

| Arquivo | Tipo | Mudança |
|---------|------|---------|
| `backend/test/jornada-publica-qr.e2e-spec.ts` | Teste E2E | **Novo** — 22 casos, 5 fases |
| `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_JORNADA_PUBLICA_QR_E2E.md` | Documentação | **Este arquivo** |

**Nenhum arquivo de produção foi alterado.**

---

## 10. Próximos passos sugeridos

1. **Decidir sobre R1 (alta):** bloquear pedido em comanda fechada — provável correção de 1 linha.
2. **Decidir sobre R2/R3:** formalizar o modelo de segurança das rotas públicas (capability-URL vs.
   filtro de tenant) e, se aplicável, exigir `publicAccessToken` nas rotas por UUID.
3. **Sprint 2.7 (sugestão):** Jornada Pública de **Eventos / Página de Evento** (entrada paga,
   `paginaEventoId`/`eventoId` na comanda), ainda sem cobertura E2E.
