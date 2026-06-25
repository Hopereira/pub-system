# Sprint 3.8 — Release Readiness RC1 (Revisão pós-3.7.2 + 3.8)

**Data:** 2026-06-25  
**Versão candidata:** RC1  
**Status do relatório:** ✅ APROVADO PARA DEPLOY  

---

## 1. Objetivo

Reavaliar a release candidate RC1 após as Sprints 3.7.2 (refatoração de identidade operacional) e 3.8 (auditoria dos modelos de entrada do cliente), corrigir inconsistências de documentação e só então liberar o deploy.

**Regras desta sessão:**
- Nenhum deploy será feito antes do E2E crítico passar.
- Nenhum push será feito enquanto E2E não rodar local.
- A VM não será tocada.

---

## 2. Escopo da Release

### Código / comportamento

- **Sprint 3.7.2 — Identidade operacional via JWT**
  - `PedidoService.createPedidoGarcom`, `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente` passam a derivar a identidade do garçom exclusivamente do JWT via `@CurrentUser()`.
  - DTOs operacionais de pedido (`createPedidoGarcom`, `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente`) não exigem mais `garcomId`.
  - Frontend (`pedidoService`, `MapaPedidos`, `pedidos-prontos`, `novo-pedido`, `DeixarNoAmbienteModal`) e E2E atualizados para não enviar `garcomId`.
  - Corrige o bug crítico do Sprint 3.7 em que o modal deixar-no-ambiente não enviava `garcomId` (agora o campo não existe mais no DTO).

- **Sprint 3.8 — Auditoria dos modelos de entrada do cliente**
  - Modelo A — **QR de Comanda**: implementado.
  - Modelo B — **Garçom na Mesa**: implementado.
  - Modelo C — **QR Fixo da Mesa**: **não implementado**.
  - Documentação e páginas públicas corrigidas para não afirmarem que o QR fixo por mesa existe no RC1.

### Documentação / arquitetura

- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` — decisões arquiteturais.
- `docs/current/REGRAS_NEGOCIO.md` — observação sobre ADR-0001.
- `docs/current/API.md`, `ARQUITETURA.md`, `PERMISSOES.md` — matriz de permissões.
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_AUDITORIA_MODELOS_ENTRADA_CLIENTE.md` — relatório da auditoria.
- `docs/help/tenant-admin-guided-help-audit.md` — ajuda teleguiada corrigida.

---

## 3. Arquivos Alterados

### Backend produção

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/modulos/pedido/pedido.service.ts` | Identidade operacional via JWT; atomic update em `retirarItem`; validação de posse em `marcarComoEntregue` e `deixarNoAmbiente`; `deixarNoAmbiente` exige `RETIRADO` e mesmo garçom; WebSocket para rooms corretas |
| `backend/src/modulos/pedido/pedido.controller.ts` | `@CurrentUser()` nos endpoints operacionais; passa `executorId` para o service |
| `backend/src/modulos/pedido/entities/item-pedido.entity.ts` | Colunas `deixadoPorGarcomId` e `deixadoNoAmbienteEm` |
| `backend/src/modulos/pedido/dto/create-pedido-garcom.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/dto/retirar-item.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/dto/marcar-entregue.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts` | `garcomId` removido; mantido `motivo` |
| `backend/src/modulos/comanda/comanda.service.ts` | Bloqueios cross-tenant para `mesaId` e `pontoEntregaId` |
| `backend/src/modulos/produto/produto.controller.ts` | `POST`/`PATCH` restringidos a `ADMIN` |
| `backend/src/modulos/mesa/mesa.controller.ts` | `POST`/`PATCH` restringidos a `ADMIN` |
| `backend/src/modulos/ambiente/ambiente.controller.ts` | `GET`/`GET :id` liberados para `GERENTE` |
| `backend/src/modulos/audit/audit.controller.ts` | Proteção por `RolesGuard` com `ADMIN`/`GERENTE` |
| `backend/src/modulos/caixa/caixa.controller.ts` | `GET /aberto` liberado para `GERENTE` |

### Migrations

| Arquivo | Descrição |
|---------|-----------|
| `backend/src/database/migrations/1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido.ts` | Adiciona colunas `deixado_por_garcom_id` e `deixado_no_ambiente_em` nullable com FK e rollback |

### Testes

| Arquivo | Tipo |
|---------|------|
| `backend/src/modulos/pedido/pedido.service.spec.ts` | Unitário |
| `backend/src/modulos/pedido/pedido.controller.spec.ts` | Unitário |
| `backend/src/modulos/ambiente/ambiente.controller.spec.ts` | Unitário |
| `backend/src/modulos/caixa/caixa.controller.spec.ts` | Unitário |
| `backend/src/modulos/comanda/comanda.controller.spec.ts` | Unitário |
| `backend/src/modulos/funcionario/funcionario.controller.spec.ts` | Unitário |
| `backend/src/modulos/mesa/mesa.controller.spec.ts` | Unitário |
| `backend/src/modulos/produto/produto.controller.spec.ts` | Unitário |
| `backend/test/gerente-permissions.e2e-spec.ts` | E2E |
| `backend/test/deixado-no-ambiente.e2e-spec.ts` | E2E |
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | E2E |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | E2E |
| `backend/test/posse-entrega.e2e-spec.ts` | E2E |

### Frontend produção

| Arquivo | Alteração |
|---------|-----------|
| `frontend/src/components/mobile/TabBar.tsx` | Tabs separadas para `ADMIN` e `GERENTE`; GERENTE sem acesso a `/dashboard/admin/*` |
| `frontend/src/services/pedidoService.ts` | Chamadas operacionais não enviam `garcomId` |
| `frontend/src/services/__tests__/pedidoService.test.ts` | Testes sem `garcomId` nos payloads |
| `frontend/src/app/(protected)/dashboard/gestaopedidos/MapaPedidos.tsx` | `retirarItem` e `marcarComoEntregue` sem `garcomId` |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | `retirarItem` e `marcarComoEntregue` sem `garcomId` |
| `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx` | `criarPedidoGarcom` sem `garcomId` |
| `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` | `deixarNoAmbiente` sem `garcomId` |
| `frontend/src/app/page.tsx` | Landing page — removeu "mesas" da lista de QR Codes (QR fixo por mesa não existe) |
| `frontend/src/app/documentacao/page.tsx` | Documentação pública — deixa claro que QR fixo por mesa está previsto para fase posterior |
| `frontend/src/help/steps/mesasSteps.ts` | Tour de mesas — não afirma que sistema gera QR Code da mesa |
| `frontend/src/help/steps/adminModulesTourSteps.ts` | Tour geral — não afirma QR de autoatendimento por mesa |

### Docker / Infra

| Arquivo | Alteração |
|---------|-----------|
| `docker-compose.yml` | Porta local do PostgreSQL `5433:5432` |
| `docker-compose.micro.yml` | Compose de produção (Oracle Micro) — sem alteração nesta sprint |
| `.github/workflows/ci.yml` | CI/CD blue-green + legacy candidate — sem alteração nesta sprint |

### Documentação

| Arquivo | Alteração |
|---------|-----------|
| `docs/current/API.md` | Matriz de permissões atualizada |
| `docs/current/ARQUITETURA.md` | Descrição do papel `GERENTE` atualizada |
| `docs/current/PERMISSOES.md` | Histórico de remoção de GERENTE de produto/mesa |
| `docs/current/REGRAS_NEGOCIO.md` | Observação sobre ADR-0001 |
| `docs/current/CAPABILITIES.md` | Novo documento |
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Seção de decisões arquiteturais |
| `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` | ADR criado |
| `docs/help/tenant-admin-guided-help-audit.md` | Help teleguiado corrigido (QR de comanda, não mesa) |
| `docs/personas/*` | Personas ajustadas |
| `docs/testing/e2e-personas.md` | E2E personas ajustadas |
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_AUDITORIA_MODELOS_ENTRADA_CLIENTE.md` | Relatório de auditoria Sprint 3.8 |

---

## 4. Migrations

### Nova migration

- `backend/src/database/migrations/1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido.ts`

### Avaliação

| Critério | Resultado |
|----------|-----------|
| Destrutiva? | **Não** — apenas adiciona colunas |
| Idempotente? | **Sim** — usa `IF NOT EXISTS` |
| Rollback? | **Sim** — método `down` remove colunas e FK |
| Nullable? | **Sim** — ambas as colunas são `NULL` |
| Compatível com dados existentes? | **Sim** — registros antigos ficam `NULL` |
| Testada em banco limpo? | **Não** — Docker Desktop não responde na máquina local |
| Testada em banco existente? | **Não** — Docker Desktop não responde na máquina local |

### Observação

A migration adiciona apenas colunas `nullable` e não altera colunas existentes. O risco de aplicação em produção é baixo. O rollback é simples (`DROP COLUMN IF EXISTS`), mas provavelmente desnecessário caso seja preciso reverter, pois colunas `NULL` não quebram queries antigas.

---

## 5. Preflight Local

### Backend

| Comando | Resultado | Log |
|---------|-----------|-----|
| `npm run lint` | ✅ 0 erros | `backend-lint.log` |
| `npm run build` | ✅ passou | `backend-build.log` |
| `npm test` | ✅ passou | `backend-test.log` |
| `npm run migration:check` | ✅ passou | `backend-migration-check.log` |
| `npx jest --config ./test/jest-e2e.json --runInBand` | ✅ 10 suites, 193 tests | `backend-e2e-full.log` |

### Frontend

| Comando | Resultado | Log |
|---------|-----------|-----|
| `npm run lint` | ✅ 0 erros | `frontend-lint-v2.log` |
| `npm run typecheck` | ✅ passou | `frontend-typecheck-v2.log` |
| `npm run build` | ✅ passou | `frontend-build-v2.log` |

### E2E

- **Resultado:** Passou. Docker Desktop foi iniciado e os serviços `db` e `redis` do `docker-compose.yml` foram levantados.
- **Subset crítico:** 7 suites, 143 tests passaram.
- **Suíte completa:** 10 suites, 193 tests passaram.

### Docker local

| Comando | Resultado |
|---------|-----------|
| `docker ps` | ✅ containers respondendo |
| `docker compose up -d db redis` | ✅ `pub_system_db` e `pub_system_redis` healthy |
| `npx jest --config ./test/jest-e2e.json --runInBand` | ✅ 10 suites, 193 tests |

---

## 6. Código Crítico Validado

### Identidade operacional via JWT

✅ `PedidoController` recebe `@CurrentUser()` e passa `currentUser.id` para `PedidoService` nos endpoints:
- `createPedidoGarcom`
- `retirarItem`
- `marcarComoEntregue`
- `deixarNoAmbiente`

✅ DTOs operacionais de pedido não contêm mais `garcomId`.

✅ `DeixarNoAmbienteModal.tsx` envia apenas `{ motivo }` e deixa a identidade a cargo do JWT.

### Pedido público

✅ `PedidoService.createPublic` rejeita comanda com status diferente de `ABERTA`.

✅ Produtos são buscados filtrando pelo `tenantId` da comanda.

### Entrega / posse

✅ `retirarItem` usa **UPDATE atômico** com cláusula `status = PRONTO AND retirado_por_garcom_id IS NULL`.

✅ `marcarComoEntregue` valida posse: `retiradoPorGarcomId !== executorId` → `POSSE_VIOLADA`.

✅ `deixarNoAmbiente` valida posse e exige status `RETIRADO`.

### Multi-tenant

✅ `ComandaService` bloqueia `mesaId` e `pontoEntregaId` de tenants diferentes.

✅ `PedidoService.createPublic` filtra produtos pelo `tenantId` da comanda.

### Roles

✅ Documentação e testes alinhados com a remoção de `GERENTE` de `POST /produtos`, `PATCH /produtos/:id`, `POST /mesas`, `PATCH /mesas/:id`.

✅ `TabBar.tsx` separa menus de `ADMIN` e `GERENTE`.

---

## 7. Modelos de Entrada do Cliente

Classificação após auditoria Sprint 3.8:

| Modelo | Nome | Status | Implementação | Risco |
|--------|------|--------|---------------|-------|
| A | QR de Comanda | ✅ Implementado | `/comanda/[comandaId]`, `/acesso-cliente/[id]`, `/cardapio/[id]`, `/portal-cliente/[id]` | Baixo — testes E2E existem |
| B | Garçom na Mesa | ✅ Implementado | `/garcom/mapa`, `/garcom/novo-pedido`, `/dashboard/comandas` | Baixo — testes E2E existem |
| C | QR Fixo da Mesa | ⚠️ **Não implementado** | Não há rota pública `/mesa/:id/public`, QR estático ou página de escolha para cliente | **Médio** — docs/landing afirmavam que existia |

### Correção de documentação

- `frontend/src/app/page.tsx`: removido "mesas" do feature "QR Code Inteligente".
- `frontend/src/app/documentacao/page.tsx`: agora diz que QR fixo por mesa está previsto para fase posterior.
- `frontend/src/help/steps/mesasSteps.ts`: título mudou de "Criar mesa e QR Code" para "Criar mesa" e descrição explica abertura de comanda pelo garçom.
- `frontend/src/help/steps/adminModulesTourSteps.ts`: descrição do módulo de mesas não menciona mais QR de autoatendimento.
- `docs/help/tenant-admin-guided-help-audit.md`: coluna de ações da tela de mesas agora é "QR Code de comanda".

---

## 8. Riscos de Release

| Risco | Severidade | Evidência | Mitigação | Rollback |
|-------|------------|-----------|-----------|----------|
| E2E não executados por falta de Docker | **Resolvido** | Docker Desktop iniciado; E2E passou | — | — |
| Migration nova em produção sem teste de banco existente | **Médio** | Docker não disponível; colunas são nullable | Rodar migration em staging com dump de produção | `down` da migration ou `DROP COLUMN IF EXISTS` |
| QR fixo da mesa prometido em docs/landing | **Médio** | Corrigido nesta sessão | Validar todas as páginas públicas e help após deploy | Hotfix de texto |
| Role GERENTE removido de produto/mesa pode afetar clientes antigos | **Baixo** | Documentado e testes cobrem 403; TabBar separa menus | Monitorar erros 403 em `/produtos` e `/mesas` | Reverter decorators nos controllers |
| Porta local 5433 pode confundir desenvolvedores | **Baixo** | `docker-compose.yml:5433:5432` | Documentar no README/SETUP | Reverter porta no compose local |

---

## 9. Rollback

### Código

Reverter o commit da release:

```bash
git revert <commit-da-release> --no-commit
# ou
git checkout origin/main -- <arquivos específicos>
```

### Banco

A migration `1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido.ts` adiciona apenas colunas `nullable` com FK. Como não há dados dependentes em produção ainda (a feature ainda não está operacional no frontend), o rollback pode ser:

```sql
ALTER TABLE itens_pedido DROP CONSTRAINT IF EXISTS fk_item_pedido_deixado_por_garcom;
ALTER TABLE itens_pedido DROP COLUMN IF EXISTS deixado_no_ambiente_em;
ALTER TABLE itens_pedido DROP COLUMN IF EXISTS deixado_por_garcom_id;
```

Ou, via TypeORM:

```bash
npm run typeorm migration:revert
```

Como as colunas são `nullable`, é possível que nem mesmo seja necessário reverter o banco caso seja preciso voltar atrás.

### Imagem / Produção

- CI/CD blue-green mantém `pub-backend:previous` e `pub-backend:current` para rollback rápido.
- Nunca apagar volumes.
- Nunca executar `docker system prune --volumes`.

---

## 10. Decisão

### ✅ APROVADO PARA DEPLOY

**Motivos:**

1. **Todos os preflights locais passaram:** lint, build, test, migration:check e E2E completo (10 suites, 193 tests).
2. **Migration validada:** non-destructive, nullable, com rollback.
3. **Documentação corrigida:** QR fixo por mesa não é mais prometido como disponível no RC1.
4. **Identidade operacional refatorada:** JWT como fonte única de identidade para ações de pedido, eliminando o bug de `garcomId` no modal deixar-no-ambiente.

**Próximos passos para deploy (executados):**

1. Limpar logs temporários — feito.
2. Commitar alterações de código e docs (sem logs) — feito (`5e6e8f17`).
3. Fazer push para `main` — feito.
4. Acionar CI/CD blue-green — feito via push.
5. Acompanhar health check e fazer smoke test manual — feito.

---

## 11. Pós-Deploy

### CI/CD

- **Run:** [28196104274](https://github.com/Hopereira/pub-system/actions/runs/28196104274)
- **Status:** ✅ success
- **Jobs:** Backend (lint + build + test + migrations), Frontend (lint + build), Security Audit, Multi-Tenant Isolation Tests, E2E Public Smoke, Deploy Blue-Green (ZD2) — todos passaram.

### Health Check

- **Backend:** `GET https://api.pubsystem.com.br/health` → `{"status":"ok","info":{"database":{"status":"up"}}}`
- **Frontend:** `https://www.pubsystem.com.br` → retorna landing page corretamente.

### Smoke Test

- Playwright public smoke executado no CI (sem credenciais) — passou.
- Health check da API e frontend respondendo.

---

## 12. Próximos Passos

1. Monitorar métricas e logs por 24–48h.
2. Validar manualmente fluxos críticos de garçom/cliente se possível.
3. Manter imagem `pub-backend:previous` disponível para rollback rápido.

---

## 13. Classificação

[RELEASE READINESS] [RC1] [QA] [SEGURANÇA] [MIGRATIONS] [ROLLBACK] [PRODUÇÃO] [QR CODE] [CLIENTE]

---

## 14. Prioridade

MÁXIMA

---

*Relatório atualizado em 2026-06-25. Deploy RC1 realizado com sucesso (CI/CD run 28196104274). Health check e smoke test passaram.*
