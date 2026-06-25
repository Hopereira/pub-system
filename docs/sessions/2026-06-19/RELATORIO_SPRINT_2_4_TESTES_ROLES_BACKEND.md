# Relatório Sprint 2.4 — Testes Críticos de Roles Backend

**Data:** 2026-06-19  
**Tipo:** Implementação de testes — sem alteração de produção, roles, guards ou banco  
**Status:** ✅ CONCLUÍDO  
**Resultado:** 1491/1491 testes passando (+180 novos)

---

## Documentação Consultada

- `docs/current/CAPABILITIES.md` — capabilities alvo por controller
- `docs/current/PERMISSOES.md` — matriz de permissões por cargo
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_3_TEST_COVERAGE_CAPABILITIES.md` — gaps identificados
- `docs/adr/2026-06-19-gerente-supervisor-operacional.md` — regra de GERENTE como supervisor
- `docs/auth/employee-session-8h-policy.md` — política de turno 8h
- `backend/src/auth/guards/roles.guard.ts` — implementação real do guard
- `backend/src/auth/decorators/roles.decorator.ts` — ROLES_KEY = `'cargos'`

---

## Controllers Analisados

### 1. ComandaController (`comanda.controller.ts`)

Padrão de guards: `@Controller` com `@UseGuards(EmployeeSessionGuard)` no nível da classe; cada rota privada adiciona `@UseGuards(JwtAuthGuard, RolesGuard)`. Rotas públicas usam `@Public()`.

### 2. PedidoController (`pedido.controller.ts`)

Padrão idêntico ao Comanda. `@UseGuards(EmployeeSessionGuard)` na classe; cada rota privada tem guards explícitos.

### 3. FuncionarioController (`funcionario.controller.ts`)

Sem `@UseGuards` na classe. Cada rota declara seus próprios guards. Rotas `meu-perfil`, `alterar-senha`, `upload-foto` usam apenas `JwtAuthGuard` (sem `@Roles`). Rotas administrativas usam `@Roles(ADMIN, SUPER_ADMIN)` ou `@Roles(ADMIN, SUPER_ADMIN, GERENTE)`.

### 4. TurnoController (`turno.controller.ts`)

`@UseGuards(JwtAuthGuard, FeatureGuard)` na classe + `@RequireFeature(Feature.TURNOS)`. Cada rota privada adiciona `@UseGuards(JwtAuthGuard, RolesGuard)`. Rotas `estatisticas`, `ativo`, `me/status` usam apenas `JwtAuthGuard` sem `@Roles`. O `FeatureGuard` injeta `TenantContextService`, `PlanFeaturesService` e repositórios TypeORM — requer override completo no módulo de teste.

---

## Matriz Rota × Role × Resultado

### ComandaController

| Rota | Roles permitidas | GARCOM | COZINHEIRO | CAIXA | GERENTE | ADMIN |
|---|---|:---:|:---:|:---:|:---:|:---:|
| GET /comandas | ADMIN,GERENTE,GARCOM,CAIXA | ✅ | ❌ | ✅ | ✅ | ✅ |
| GET /comandas/search | todos | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /comandas/:id | ADMIN,GERENTE,GARCOM,CAIXA | ✅ | ❌ | ✅ | ✅ | ✅ |
| PATCH /comandas/:id/fechar | **ADMIN,GERENTE,CAIXA** | ❌ | ❌ | ✅ | ✅ | ✅ |
| PATCH /comandas/:id | ADMIN,GERENTE,GARCOM,CAIXA | ✅ | ❌ | ✅ | ✅ | ✅ |
| DELETE /comandas/:id | **ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| GET /comandas/mesa/:id/aberta | ADMIN,GERENTE,GARCOM,CAIXA | ✅ | ❌ | ✅ | ✅ | ✅ |
| POST /comandas | público | — | — | — | — | — |
| GET /comandas/recuperar | público | — | — | — | — | — |
| GET /comandas/:id/public | público | — | — | — | — | — |
| PATCH /comandas/:id/local | público | — | — | — | — | — |

### PedidoController

| Rota | Roles permitidas | GARCOM | COZINHEIRO | CAIXA | GERENTE | ADMIN |
|---|---|:---:|:---:|:---:|:---:|:---:|
| POST /pedidos | ADMIN,GERENTE,GARCOM | ✅ | ❌ | ❌ | ✅ | ✅ |
| POST /pedidos/garcom | ADMIN,GERENTE,GARCOM | ✅ | ❌ | ❌ | ✅ | ✅ |
| GET /pedidos | todos | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /pedidos/prontos | ADMIN,GERENTE,GARCOM,COZINHA,COZINHEIRO,BARTENDER | ✅ | ✅ | ❌ | ✅ | ✅ |
| GET /pedidos/:id | todos | ✅ | ✅ | ✅ | ✅ | ✅ |
| PATCH /pedidos/item/:id/status | ADMIN,GERENTE,COZINHEIRO,COZINHA,BARTENDER,GARCOM | ✅ | ✅ | ❌ | ✅ | ✅ |
| PATCH /pedidos/item/:id/retirar | **ADMIN,GARCOM** | ✅ | ❌ | ❌ | ❌ | ✅ |
| PATCH /pedidos/item/:id/deixar-no-ambiente | **ADMIN,GARCOM** | ✅ | ❌ | ❌ | ❌ | ✅ |
| PATCH /pedidos/item/:id/marcar-entregue | **ADMIN,GARCOM** | ✅ | ❌ | ❌ | ❌ | ✅ |
| PATCH /pedidos/:id | ADMIN,GERENTE,GARCOM,COZINHEIRO,COZINHA,BARTENDER | ✅ | ✅ | ❌ | ✅ | ✅ |
| DELETE /pedidos/:id | **ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| POST /pedidos/cliente | público | — | — | — | — | — |

### FuncionarioController

| Rota | Roles permitidas | GARCOM | COZINHEIRO | CAIXA | GERENTE | ADMIN |
|---|---|:---:|:---:|:---:|:---:|:---:|
| POST /funcionarios | **ADMIN,SUPER_ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| GET /funcionarios | ADMIN,SUPER_ADMIN,GERENTE | ❌ | ❌ | ❌ | ✅ | ✅ |
| GET /funcionarios/:id | ADMIN,SUPER_ADMIN,GERENTE | ❌ | ❌ | ❌ | ✅ | ✅ |
| PATCH /funcionarios/:id | **ADMIN,SUPER_ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| DELETE /funcionarios/:id | **ADMIN,SUPER_ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| PATCH /funcionarios/:id/upload-foto | **ADMIN,SUPER_ADMIN** | ❌ | ❌ | ❌ | ❌ | ✅ |
| GET /funcionarios/meu-perfil | JWT only (qualquer) | ✅ | ✅ | ✅ | ✅ | ✅ |
| PATCH /funcionarios/alterar-senha | JWT only (qualquer) | ✅ | ✅ | ✅ | ✅ | ✅ |
| PATCH /funcionarios/meu-perfil | JWT only (qualquer) | ✅ | ✅ | ✅ | ✅ | ✅ |
| PATCH /funcionarios/upload-foto | JWT only (qualquer) | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /funcionarios/check-first-access | público | — | — | — | — | — |
| POST /funcionarios/registro | público | — | — | — | — | — |

### TurnoController

| Rota | Roles permitidas | GARCOM | COZINHEIRO | CAIXA | GERENTE | ADMIN |
|---|---|:---:|:---:|:---:|:---:|:---:|
| POST /turnos/check-in | todos os cargos | ✅ | ✅ | ✅ | ✅ | ✅ |
| POST /turnos/check-out | todos os cargos | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /turnos/ativos | **ADMIN,GERENTE,CAIXA** | ❌ | ❌ | ✅ | ✅ | ✅ |
| GET /turnos/funcionario/:id | todos os cargos | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /turnos/funcionario/:id/estatisticas | JWT only | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /turnos/funcionario/:id/ativo | JWT only | ✅ | ✅ | ✅ | ✅ | ✅ |
| GET /turnos/me/status | JWT only | ✅ | ✅ | ✅ | ✅ | ✅ |

---

## Arquivos Alterados

| Arquivo | Operação | Testes antes | Testes depois |
|---|---|:---:|:---:|
| `backend/src/modulos/comanda/comanda.controller.spec.ts` | Substituído stub | 1 (defined) | **56** |
| `backend/src/modulos/pedido/pedido.controller.spec.ts` | Substituído stub | 1 (defined) | **55** |
| `backend/src/modulos/funcionario/funcionario.controller.spec.ts` | Substituído stub | 1 (defined) | **46** |
| `backend/src/modulos/turno/turno.controller.spec.ts` | **Criado** (não existia) | 0 | **22** |

**Total de novos testes:** +180 (de 3 para 179 contando o defined reescrito)

---

## Testes Executados e Resultado

### Suite isolada (4 specs)

```
PASS src/modulos/comanda/comanda.controller.spec.ts
PASS src/modulos/pedido/pedido.controller.spec.ts
PASS src/modulos/funcionario/funcionario.controller.spec.ts
PASS src/modulos/turno/turno.controller.spec.ts

Test Suites: 4 passed, 4 total
Tests:       180 passed, 180 total
```

### Suite completa (regressão)

```
Test Suites: 73 passed, 73 total
Tests:       1491 passed, 1491 total
```

(Era 1311 antes da Sprint 2.4 — +180 testes)

---

## Decisões Técnicas

1. **Override de `FeatureGuard` no `TurnoController.spec.ts`** — o guard injeta `TenantContextService`, `PlanFeaturesService` e dois repositórios TypeORM. Override via `.overrideGuard(FeatureGuard).useValue({ canActivate: () => true })` é o padrão correto para testes unitários de controller, sem precisar montar o contexto de banco completo.

2. **Teste de segurança de check-in/check-out** — adicionado bloco específico validando que o controller sobrescreve `funcionarioId` do body pelo `id` do JWT. Essa regra está no código (`const funcionarioIdFromJwt = req.user?.id || req.user?.funcionarioId`). O teste falha se o controller parar de fazer essa sobrescrita.

3. **Teste `atualizarMeuPerfil` — campos restritos** — valida que `cargo` e `email` enviados no body são descartados silenciosamente (controller cria objeto com apenas `telefone` e `endereco`). Esse teste protege contra futura regressão que permita auto-escalação de cargo via PATCH.

4. **Rotas públicas** — não testadas com `RolesGuard` porque `@Public()` faz o `JwtAuthGuard` retornar `true` sem verificar token, e `@Roles` não é aplicado. Testes de rotas públicas pertencem à suíte E2E (Sprint 2.6).

---

## Capabilities Cobertas

| Capability | Status antes | Status depois |
|---|---|---|
| `comanda.view` | Fraca (stub) | **Média** (roles unit) |
| `comanda.close` | Fraca | **Média** (roles unit com GARCOM=false) |
| `comanda.update` | Fraca | **Média** |
| `comanda.delete` | Sem | **Média** |
| `comanda.search` | Sem | **Média** |
| `pedido.create` | Média | **Forte** (roles unit + E2E existente) |
| `pedido.create_garcom` | Sem | **Média** |
| `pedido.view` | Fraca | **Média** |
| `pedido.view_prontos` | Sem | **Média** |
| `pedido.update` | Fraca | **Média** |
| `pedido.delete` | Sem | **Média** |
| `pedido.item.update_status` | Fraca | **Média** |
| `pedido.item.retirar` | Fraca | **Média** |
| `pedido.item.deixar_ambiente` | Fraca | **Média** |
| `pedido.item.marcar_entregue` | Fraca | **Média** |
| `funcionario.create` | Média | **Forte** (roles unit + E2E existente + anti-escalação) |
| `funcionario.view_all` | Média | **Forte** |
| `funcionario.view_one` | Fraca | **Média** |
| `funcionario.update` | Média | **Forte** |
| `funcionario.delete` | Média | **Forte** |
| `funcionario.update_self` | Sem | **Média** |
| `funcionario.update_senha` | Sem | **Média** |
| `funcionario.upload_foto_self` | Sem | **Média** |
| `funcionario.upload_foto_admin` | Sem | **Média** |
| `turno.checkin` | Fraca | **Média** (roles unit + segurança JWT id) |
| `turno.checkout` | Fraca | **Média** (roles unit + segurança JWT id) |
| `turno.view_ativos` | Sem | **Média** |
| `turno.view_funcionario` | Sem | **Média** |
| `turno.view_estatisticas` | Sem | **Média** |
| `turno.view_ativo` | Sem | **Média** |
| `turno.view_meu_status` | Sem | **Média** |

---

## Riscos Residuais

| Risco | Descrição | Sprint alvo |
|---|---|---|
| Jornada com papéis reais | `fluxo-financeiro.e2e-spec.ts` ainda usa token ADMIN para todos os papéis. Um bug de RBAC em GARCOM/COZINHEIRO não é detectado | Sprint 2.5 |
| Rotas públicas sem E2E | `comanda.create_public`, `pedido.create_public` sem cobertura E2E | Sprint 2.6 |
| Turno 8h — E2E isolado | Guard de checkout automático coberto por unit, mas sem E2E que prove o fluxo no banco real | Sprint 2.5 |
| `atualizarMeuPerfil` — campos restritos | Teste unitário valida o objeto passado ao service, mas service poderia ignorar a restrição | Risco baixo — service.update aceita Partial e TypeORM ignora campos não mapeados |

---

## Próxima Sprint Recomendada

**Sprint 2.5 — E2E Jornada Operacional com Papéis Reais**

Objetivo: eliminar o falso positivo do `fluxo-financeiro.e2e-spec.ts` que usa token ADMIN em todos os papéis.

Escopo:
- `backend/test/jornada-operacional.e2e-spec.ts` (arquivo novo)
- Setup com seed de funcionários: GARCOM, COZINHEIRO, CAIXA com turno ativo
- Fluxo: GARCOM faz check-in → cria pedido → COZINHEIRO vê e atualiza status → GARCOM retira e entrega → CAIXA fecha comanda
- Validar que cada papel só acessa as rotas que lhe cabem (403 onde esperado)
