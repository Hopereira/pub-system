# Sprint 3.7 — Release Readiness RC1

## Objetivo

Auditar se o conjunto de alterações das Sprints 2.5 até 3.6 está pronto para virar uma **Release Candidate segura (RC1)**.

> Esta sprint **NÃO** fez deploy, **NÃO** alterou produção e **NÃO** mexeu na VM.

## Escopo da Release

### Código / comportamento (Sprints 2.5–2.7.6)

- 2.6.1 — Bloqueio de pedido público em comanda fechada
- 2.6.2 — Bloqueio de pedido autenticado em comanda fechada/paga
- 2.7.1 — Hardening cross-tenant em recursos relacionados
- 2.7.4 — Correção `DEIXADO_NO_AMBIENTE`, WebSocket e métricas
- 2.7.6 — Validação de posse da entrega e race condition

### Documentação / arquitetura (Sprints 3.0–3.6)

- 3.0 — Mapa de domínio
- 3.5 — Arquitetura de histórico operacional
- 3.6 — ADR-0001

### Ajuste de QA realizado nesta sprint

- `backend/src/modulos/pedido/pedido.service.spec.ts` foi corrigido para refletir o `DeixarNoAmbienteDto` com `garcomId` obrigatório e o novo fluxo `PRONTO → RETIRADO → DEIXADO_NO_AMBIENTE`.

### Ajuste de arquitetura realizado na Sprint 3.7.2

- A identidade operacional dos endpoints de pedido (`createPedidoGarcom`, `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue`) passou a ser derivada exclusivamente do JWT via `@CurrentUser()`. Os DTOs operacionais não exigem mais `garcomId`. Detalhes em `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_2_REFATORACAO_IDENTIDADE_OPERACIONAL.md`.

---

## Arquivos Alterados

### Backend produção

| Arquivo | Alteração |
|--------|-----------|
| `backend/src/modulos/pedido/pedido.service.ts` | Atomic update em `retirarItem`; validação de posse em `marcarComoEntregue`; `deixarNoAmbiente` exige `RETIRADO`, turno ativo e mesmo garçom; WebSocket para rooms corretas; métodos operacionais recebem `executorId` e usam JWT como fonte de identidade |
| `backend/src/modulos/pedido/entities/item-pedido.entity.ts` | Novas colunas `deixadoPorGarcomId` e `deixadoNoAmbienteEm` |
| `backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts` | `garcomId` removido; mantido `motivo` |
| `backend/src/modulos/pedido/dto/retirar-item.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/dto/marcar-entregue.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/dto/create-pedido-garcom.dto.ts` | `garcomId` removido |
| `backend/src/modulos/pedido/pedido.controller.ts` | `@CurrentUser()` nos endpoints operacionais; `executorId` passado para o service |
| `backend/src/modulos/comanda/comanda.service.ts` | Bloqueios cross-tenant para `mesaId` e `pontoEntregaId` |
| `backend/src/modulos/produto/produto.controller.ts` | `POST`/`PATCH` restringidos a `ADMIN` (GERENTE removido) |
| `backend/src/modulos/mesa/mesa.controller.ts` | `POST`/`PATCH` restringidos a `ADMIN` (GERENTE removido) |
| `backend/src/modulos/ambiente/ambiente.controller.ts` | `GET`/`GET :id` liberados para `GERENTE` |
| `backend/src/modulos/audit/audit.controller.ts` | Proteção por `RolesGuard` com `ADMIN`/`GERENTE` |
| `backend/src/modulos/caixa/caixa.controller.ts` | `GET /aberto` liberado para `GERENTE` |

### Migrations

| Arquivo | Descrição |
|--------|-----------|
| `backend/src/database/migrations/1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido.ts` | Adiciona colunas `deixado_por_garcom_id` e `deixado_no_ambiente_em` nullable com FK |

### Testes

| Arquivo | Tipo |
|--------|------|
| `backend/src/modulos/pedido/pedido.service.spec.ts` | Unitário (ajustado nesta sprint) |
| `backend/src/modulos/ambiente/ambiente.controller.spec.ts` | Unitário |
| `backend/src/modulos/caixa/caixa.controller.spec.ts` | Unitário |
| `backend/src/modulos/comanda/comanda.controller.spec.ts` | Unitário |
| `backend/src/modulos/funcionario/funcionario.controller.spec.ts` | Unitário |
| `backend/src/modulos/mesa/mesa.controller.spec.ts` | Unitário |
| `backend/src/modulos/pedido/pedido.controller.spec.ts` | Unitário |
| `backend/src/modulos/produto/produto.controller.spec.ts` | Unitário |
| `backend/src/modulos/audit/tests/audit.controller.spec.ts` | Unitário |
| `backend/src/modulos/turno/turno.controller.spec.ts` | Unitário |
| `backend/test/gerente-permissions.e2e-spec.ts` | E2E |
| `backend/test/deixado-no-ambiente.e2e-spec.ts` | E2E (atualizado na Sprint 3.7.2 para remover `garcomId` dos bodies) |
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | E2E (atualizado na Sprint 3.7.2 para remover `garcomId` dos bodies) |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | E2E |
| `backend/test/posse-entrega.e2e-spec.ts` | E2E (atualizado na Sprint 3.7.2 para remover `garcomId` dos bodies) |

### Frontend produção

| Arquivo | Alteração |
|--------|-----------|
| `frontend/src/components/mobile/TabBar.tsx` | Separadas tabs `ADMIN` e `GERENTE`; GERENTE sem acesso a `/dashboard/admin/*` |
| `frontend/src/services/pedidoService.ts` | Chamadas operacionais de pedido não enviam mais `garcomId` |
| `frontend/src/app/(protected)/dashboard/gestaopedidos/MapaPedidos.tsx` | `retirarItem` e `marcarComoEntregue` sem `garcomId` |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | `retirarItem` e `marcarComoEntregue` sem `garcomId` |
| `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx` | `criarPedidoGarcom` sem `garcomId` |
| `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` | `deixarNoAmbiente` sem `garcomId` |
| `frontend/src/services/__tests__/pedidoService.test.ts` | Testes sem `garcomId` nos payloads |

### Docker / Infra

| Arquivo | Alteração |
|--------|-----------|
| `docker-compose.yml` | Porta local do PostgreSQL de `5432` para `5433` |

### Documentação

| Arquivo | Alteração |
|--------|-----------|
| `docs/current/API.md` | Matriz de permissões atualizada |
| `docs/current/ARQUITETURA.md` | Descrição do papel `GERENTE` atualizada |
| `docs/current/PERMISSOES.md` | Histórico de remoção de GERENTE de produto/mesa |
| `docs/current/REGRAS_NEGOCIO.md` | Observação sobre ADR-0001 |
| `docs/current/CAPABILITIES.md` | Novo documento |
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Seção de decisões arquiteturais |
| `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` | ADR criado |
| `docs/personas/*` | Personas ajustadas |
| `docs/testing/e2e-personas.md` | E2E personas ajustadas |
| `docs/sessions/2026-06-19/*` | Relatórios de Sprints 1.1–2.5 |
| `docs/sessions/2026-06-22/*` | Relatórios de Sprint 2.6 |
| `docs/sessions/2026-06-23/*` | Relatórios de Sprint 2.7 |
| `docs/sessions/2026-06-24/*` | Relatórios de Sprint 2.7.6 |
| `docs/sessions/2026-06-25/*` | Relatórios de Sprints 3.0, 3.5, 3.6, 3.7 e 3.7.2 |

### Arquivos de log/artefatos (não devem ir para release)

- `backend/build-output.txt`
- `backend/jest-e2e-output.txt`
- `backend/jest-e2e-output2.txt`
- `backend/lint-output.txt`
- `backend/migration-output.txt`
- `backend/schema-sync-output.txt`

**Recomendação:** adicionar esses arquivos ao `.gitignore` ou removê-los antes do merge.

---

## Migrations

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
| Testada em banco limpo? | Não verificada — Docker não estava disponível |
| Testada em banco existente? | Não verificada — Docker não estava disponível |

### Observação

Como as colunas novas são `nullable` e não alteram colunas existentes, o risco de aplicação em produção é baixo. O rollback é simples (`DROP COLUMN IF EXISTS`), mas provavelmente desnecessário caso seja necessário reverter, pois colunas `NULL` não quebram queries antigas.

---

## Código Crítico Validado

### Pedido público

✅ `PedidoService.createPublic` em `backend/src/modulos/pedido/pedido.service.ts:109` rejeita comanda com status diferente de `ABERTA`.

✅ Produtos são buscados filtrando por `tenantId: comanda.tenantId` (`:120`), impedindo cross-tenant.

### Pedido autenticado

✅ `PedidoService.create` em `backend/src/modulos/pedido/pedido.service.ts:202` rejeita comanda com status diferente de `ABERTA`. Como `FECHADA` e `PAGA` são diferentes de `ABERTA`, ambas são rejeitadas.

### Entrega / posse

✅ `retirarItem` usa **UPDATE atômico** (`backend/src/modulos/pedido/pedido.service.ts:1068`) com cláusula `status = PRONTO AND retirado_por_garcom_id IS NULL`, protegendo race condition.

✅ `marcarComoEntregue` valida posse (`:1253`): `retiradoPorGarcomId !== dto.garcomId` → `POSSE_VIOLADA`.

✅ `deixarNoAmbiente` valida posse (`:902`): `retiradoPorGarcomId !== dto.garcomId` → `POSSE_VIOLADA`.

✅ `deixarNoAmbiente` exige status `RETIRADO` (`:866`).

✅ WebSocket de `item_deixado_no_ambiente` emite para `tenant_{tenantId}`, `public_comanda_{tenantId}_{comandaId}` e `comanda_{tenantId}_{comandaId}` (`:953–962`).

### Multi-tenant

✅ `ComandaService` bloqueia `mesaId` e `pontoEntregaId` de tenants diferentes (`backend/src/modulos/comanda/comanda.service.ts:826, 843, 910`).

✅ `PedidoService.createPublic` filtra produtos pelo `tenantId` da comanda.

✅ `PedidoService.create` autenticado usa `produtoRepository.findByIds` (tenant-aware).

### Roles

✅ Documentação (`PERMISSOES.md`, `ARQUITETURA.md`, `API.md`) e testes (`gerente-permissions.e2e-spec.ts`) alinhados com a remoção de `GERENTE` de `POST /produtos`, `PATCH /produtos/:id`, `POST /mesas`, `PATCH /mesas/:id`.

✅ `TabBar.tsx` separa tabs de `ADMIN` e `GERENTE`, impedindo navegação para rotas `/dashboard/admin/*`.

---

## Compatibilidade Frontend

### Status geral

| Aspecto | Resultado |
|---------|-----------|
| `npm run lint` | ✅ passou (0 erros, 162 warnings) |
| `npm run typecheck` | ✅ passou |
| `npm run build` | ✅ passou |

### Problema crítico encontrado

A tela do garçom em `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` e o modal `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` **não enviam `garcomId`** ao chamar `PATCH /pedidos/item/:id/deixar-no-ambiente`.

```tsx
// frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx:51
await deixarNoAmbiente(itemId, {
  motivo: motivo.trim() || undefined,
});
```

O backend exige `garcomId` obrigatório:

```ts
// backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts
@IsUUID()
@IsNotEmpty()
garcomId: string;
```

**Impacto:** a ação "Deixar no Ambiente" (cliente não encontrado) vai retornar **400** no ambiente de produção, tornando a funcionalidade inoperante.

### Observações

- `retirarItem` e `marcarComoEntregue` já enviam `user.id` corretamente (`frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx:185, 212`).
- `DeixarNoAmbienteModal.tsx` não tem acesso ao `user.id` e precisa recebê-lo via props ou usar `useAuth`.
- O frontend não compartilha o tipo `DeixarNoAmbienteDto` com o backend (`frontend/src/types/ponto-entrega.dto.ts` não tem `garcomId`), por isso `tsc` não detectou a quebra de contrato.

### Rota pública afetada

A rota `/portal-cliente/[comandaId]` e o QR Code público escutam o evento `item_deixado_no_ambiente`. Se a ação do garçom falhar, o cliente não será notificado. A compatibilidade do WebSocket em si está correta, mas depende da ação do garçom ser bem-sucedida.

### App/mobile externo

Não há evidência de consumidor externo do endpoint `PATCH /pedidos/item/:id/deixar-no-ambiente` no repositório local.

---

## Testes Executados

### Backend

| Comando | Resultado |
|---------|-----------|
| `npm run lint` | ✅ 0 erros, 163 warnings |
| `npm run build` | ✅ passou |
| `npm test` | ✅ 73 suites, 1491 testes passaram |
| E2E subset | ❌ falhou — `connect ECONNREFUSED 127.0.0.1:5433` |

### Frontend

| Comando | Resultado |
|---------|-----------|
| `npm run lint` | ✅ 0 erros, 162 warnings |
| `npm run typecheck` | ✅ passou |
| `npm run build` | ✅ passou |

### E2E subset tentado

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern="jornada-operacional-papeis-reais|jornada-publica-qr|deixado-no-ambiente|posse-entrega|security-hardening|caixa|fluxo-financeiro" --runInBand
```

**Resultado:** 7 suites, 143 testes falharam por `ECONNREFUSED 127.0.0.1:5433`.

**Causa:** Docker Desktop não estava disponível no ambiente local durante a sprint. A VM não foi tocada (conforme instrução).

---

## Docker Local

| Comando | Resultado |
|---------|-----------|
| `docker compose ps` | ❌ falhou — Docker Desktop retornou 500 Internal Server Error |
| `docker info` | ❌ Docker client conecta, mas server responde 500 |
| `docker compose logs` | ❌ não executado — Docker indisponível |

### Conclusão

Docker local não estava operacional durante a execução desta sprint. Como a VM não pode ser tocada sem autorização, não foi possível subir o ambiente completo para rodar E2E.

A mudança de porta `5432 → 5433` no `docker-compose.yml` é **apenas para ambiente local** e não afeta produção, desde que o compose de produção não seja o mesmo arquivo.

---

## Riscos de Release

| Risco | Severidade | Evidência | Mitigação | Rollback |
|-------|------------|-----------|-----------|----------|
| Frontend não envia `garcomId` em `deixar-no-ambiente` | **Alto** | `DeixarNoAmbienteModal.tsx:51` chama serviço sem `garcomId`; DTO backend exige `garcomId` | Corrigir modal para enviar `user.id` | Reverter commit ou hotfix frontend |
| E2E não executados por falta de Docker | **Alto** | `ECONNREFUSED 127.0.0.1:5433` em todas as suites E2E | Subir Docker local ou ambiente de CI e rodar suite completa | — |
| Migration nova em produção sem teste de banco existente | **Médio** | Migration não foi aplicada em ambiente real durante esta sprint | Rodar migration em staging com dump de produção; colunas são nullable | `down` da migration ou `DROP COLUMN IF EXISTS` |
| Porta local 5433 pode confundir desenvolvedores | **Baixo** | `docker-compose.yml:5433:5432` | Documentar no README/SETUP que local usa 5433 | Reverter porta no compose local |
| Role GERENTE removido de produto/mesa pode afetar clientes antigos | **Baixo** | Documentado em `PERMISSOES.md`, `ARQUITETURA.md`, `API.md`; testes cobrem 403; TabBar separa menus | Monitorar erros 403 em `/produtos` e `/mesas` após deploy | Reverter decorators nos controllers |
| WebSocket `item_deixado_no_ambiente` não atualiza cliente se ação falha | **Alto** | Causado pelo risco #1 (frontend não envia `garcomId`) | Corrigir risco #1 | — |

---

## Rollback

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

Como as colunas são `nullable`, é possível que nem mesmo seja necessário reverter o banco caso seja preciso voltar atrás — os campos simplesmente ficarão `NULL` até uma nova versão.

### Docker / Imagem

Voltar para a imagem anterior do registry (não executada nesta sprint).

### Produção

- Não apagar volumes.
- Não rodar `docker system prune --volumes`.
- Não executar migrations diretamente em produção sem validação em staging.

---

## Decisão

### NÃO APROVADO PARA RC1

**Motivos:**

1. **Bug de frontend:** a funcionalidade "Deixar no Ambiente" está quebrada porque o modal não envia `garcomId`, obrigatório no backend. Isso impede o fluxo `PRONTO → RETIRADO → DEIXADO_NO_AMBIENTE` e a notificação do cliente via QR Code.
2. **E2E não executados:** não foi possível rodar a suíte E2E crítica por falta de Docker local. Sem essa validação, não há confiança suficiente para declarar RC1.

**Condições para aprovação:**

1. Corrigir `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` para enviar `garcomId` (ex: via `useAuth` ou prop).
2. Atualizar `frontend/src/types/ponto-entrega.dto.ts` para incluir `garcomId`.
3. Subir ambiente Docker local e rodar o subset de E2E (ou suite completa) com sucesso.
4. (Opcional mas recomendado) Adicionar `backend/*-output.txt` ao `.gitignore`.

---

## Próximos Passos

1. Abrir hotfix para o frontend enviar `garcomId` em `deixarNoAmbiente`.
2. Revalidar ação manualmente: garçom retira item → garçom clica "Deixar no Ambiente" → cliente QR recebe notificação.
3. Subir Docker local e rodar E2E:
   ```bash
   npx jest --config ./test/jest-e2e.json --testPathPattern="jornada-operacional-papeis-reais|jornada-publica-qr|deixado-no-ambiente|posse-entrega|security-hardening|caixa|fluxo-financeiro" --runInBand
   ```
4. Reexecutar `npm run lint`, `npm run build` e `npm test` após o hotfix.
5. Reauditar RC1 e gerar novo relatório.

---

## Classificação

[RELEASE READINESS] [RC1] [QA] [SEGURANÇA] [MIGRATIONS] [ROLLBACK] [PRODUÇÃO]

## Prioridade

MÁXIMA

---

*Relatório gerado em 2026-06-25. Nenhum deploy foi realizado.*
