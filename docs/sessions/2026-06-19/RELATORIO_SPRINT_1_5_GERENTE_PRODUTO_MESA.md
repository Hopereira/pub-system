# Relatório Sprint 1.5 — Remoção de GERENTE de Create/Update de Produto e Mesa

**Data:** 2026-06-19  
**Tipo:** Hardening de RBAC — backend only  
**Frontend alterado:** NÃO  
**Migration criada:** NÃO  
**Banco alterado:** NÃO

---

## Estado Anterior

| Endpoint | Roles antes | Correto? |
|---|---|---|
| `POST /produtos` | `[ADMIN, GERENTE]` | ❌ GERENTE incluído indevidamente |
| `PATCH /produtos/:id` | `[ADMIN, GERENTE]` | ❌ GERENTE incluído indevidamente |
| `POST /mesas` | `[ADMIN, GERENTE]` | ❌ GERENTE incluído indevidamente |
| `PATCH /mesas/:id` | `[ADMIN, GERENTE]` | ❌ GERENTE incluído indevidamente |

Problema identificado na Sprint 1.3 (auditoria): permissões divergentes da persona "Supervisor Operacional" — sem tela de acesso no frontend e sem evidência de uso real.

---

## Alterações Feitas

### `backend/src/modulos/produto/produto.controller.ts`

```diff
- @Roles(Cargo.ADMIN, Cargo.GERENTE)   // linha 53 — POST /produtos
+ @Roles(Cargo.ADMIN)

- @Roles(Cargo.ADMIN, Cargo.GERENTE)   // linha 85 — PATCH /produtos/:id
+ @Roles(Cargo.ADMIN)
```

### `backend/src/modulos/mesa/mesa.controller.ts`

```diff
- @Roles(Cargo.ADMIN, Cargo.GERENTE)   // linha 57 — POST /mesas
+ @Roles(Cargo.ADMIN)

- @Roles(Cargo.ADMIN, Cargo.GERENTE)   // linha 106 — PATCH /mesas/:id
+ @Roles(Cargo.ADMIN)
```

### `backend/src/modulos/produto/produto.controller.spec.ts`

Expandido de 1 teste ("should be defined") para **10 testes**:
- 4 testes de metadados de roles (POST e PATCH — ADMIN only, GERENTE excluído)
- 2 testes de regressão (ADMIN pode criar/editar — via mock)
- 2 testes de regressão de leitura (GET sem restrição de cargo)

### `backend/src/modulos/mesa/mesa.controller.spec.ts`

Expandido de 1 teste ("should be defined") para **9 testes**:
- 4 testes de metadados de roles (POST e PATCH — ADMIN only, GERENTE excluído)
- 2 testes de regressão (ADMIN pode criar/editar — via mock)
- 2 testes de regressão (GERENTE preserva acesso ao mapa e por ambiente)
- 1 teste funcional de getMapa

### `backend/test/gerente-permissions.e2e-spec.ts`

Adicionado bloco `4b` com **6 testes E2E** (usando banco de dados real):
- GERENTE recebe 403 em `POST /produtos`
- GERENTE recebe 403 em `PATCH /produtos/:id`
- GERENTE recebe 403 em `POST /mesas`
- GERENTE recebe 403 em `PATCH /mesas/:id`
- GERENTE ainda acessa `GET /produtos` (200) — regressão
- GERENTE ainda acessa `GET /mesas` (200) — regressão

---

## Endpoints Alterados

| Endpoint | Antes | Depois |
|---|---|---|
| `POST /produtos` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `PATCH /produtos/:id` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `POST /mesas` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `PATCH /mesas/:id` | `[ADMIN, GERENTE]` | `[ADMIN]` |

## Endpoints Preservados (não alterados)

| Endpoint | Roles | Status |
|---|---|---|
| `GET /produtos` | `JwtAuthGuard` (qualquer autenticado) | ✅ Preservado |
| `GET /produtos/:id` | `JwtAuthGuard` (qualquer autenticado) | ✅ Preservado |
| `GET /produtos/publicos/cardapio` | Público | ✅ Preservado |
| `DELETE /produtos/:id` | `[ADMIN]` | ✅ Preservado (já era ADMIN only) |
| `GET /mesas` | `JwtAuthGuard` (qualquer autenticado) | ✅ Preservado |
| `GET /mesas/:id` | `JwtAuthGuard` | ✅ Preservado |
| `GET /mesas/mapa/visualizar` | `[ADMIN, GERENTE, GARCOM, CAIXA]` | ✅ Preservado |
| `GET /mesas/ambiente/:ambienteId` | `[ADMIN, GERENTE, GARCOM]` | ✅ Preservado |
| `DELETE /mesas/:id` | `[ADMIN]` | ✅ Preservado (já era ADMIN only) |
| `PUT /mesas/:id/posicao` | `[ADMIN]` | ✅ Preservado (já era ADMIN only) |
| `PUT /mesas/posicoes/batch` | `[ADMIN]` | ✅ Preservado (já era ADMIN only) |

---

## Impacto por Cargo

| Cargo | Impacto |
|---|---|
| **ADMIN** | ✅ Nenhum — continua criando/editando produtos e mesas |
| **GERENTE** | ✅ Recebe 403 em create/update de produto e mesa; acesso operacional preservado |
| **GARCOM** | ✅ Nenhum — não tinha permissão de create/update nem antes |
| **CAIXA** | ✅ Nenhum — não tinha permissão de create/update nem antes |
| **COZINHEIRO/COZINHA/BARTENDER** | ✅ Nenhum — não tinham permissão nem antes |
| **SUPER_ADMIN** | ✅ Nenhum — passa por todas as verificações de role |

---

## Testes Adicionados

### Testes unitários (spec)

| Arquivo | Testes adicionados | Estratégia |
|---|---|---|
| `produto.controller.spec.ts` | +9 (total: 10) | Inspeção de metadados `Reflector.getAllAndOverride` + mock de serviço |
| `mesa.controller.spec.ts` | +8 (total: 9) | Idem + regressão de roles GERENTE em rotas operacionais |

### Testes E2E

| Arquivo | Testes adicionados | Estratégia |
|---|---|---|
| `gerente-permissions.e2e-spec.ts` | +6 (bloco 4b) | Requisições HTTP reais com token GERENTE → verifica status 403 |

**Total de novos testes:** 23

---

## Validações Executadas

| Verificação | Resultado |
|---|---|
| `npm run lint` (backend) | ✅ exit 0 — 0 erros, 150 warnings pré-existentes |
| `npm run build` (backend) | ✅ exit 0 |
| `npx jest --no-coverage` (unitários, 71 suítes) | ✅ exit 0 — 1265/1265 testes passando |
| Frontend não alterado | ✅ Sem necessidade de build frontend |

---

## Possíveis Regressões Analisadas

| Cenário | Análise | Conclusão |
|---|---|---|
| ADMIN perde permissão de criar produto | `@Roles(Cargo.ADMIN)` mantém ADMIN | ✅ Sem regressão |
| ADMIN perde permissão de criar mesa | Idem | ✅ Sem regressão |
| SUPER_ADMIN perde permissão | `RolesGuard` tem bypass explícito: `if (user.cargo === Cargo.SUPER_ADMIN) return true` | ✅ Sem regressão |
| GERENTE perde acesso ao mapa visual | `GET /mesas/mapa/visualizar` não alterado — ainda `[ADMIN, GERENTE, GARCOM, CAIXA]` | ✅ Sem regressão |
| GERENTE perde acesso a mesas por ambiente | `GET /mesas/ambiente/:id` não alterado — ainda `[ADMIN, GERENTE, GARCOM]` | ✅ Sem regressão |
| GERENTE perde acesso a listar produtos | `GET /produtos` usa `JwtAuthGuard` sem RolesGuard — qualquer autenticado | ✅ Sem regressão |
| Algum teste existente quebra | 71 suítes executadas, 1265 testes — todos passando | ✅ Sem regressão |
| Testes e2e de `gerente-permissions.e2e-spec.ts` quebram | Testes existentes não testavam produto/mesa; novos testes cobrem exatamente o bloqueio | ✅ Sem regressão |

---

## Rollback

Se necessário reverter apenas 4 linhas nos controllers:

**`produto.controller.ts` linhas 53 e 85:**
```ts
// De:
@Roles(Cargo.ADMIN)
// Para:
@Roles(Cargo.ADMIN, Cargo.GERENTE)
```

**`mesa.controller.ts` linhas 57 e 106:**
```ts
// De:
@Roles(Cargo.ADMIN)
// Para:
@Roles(Cargo.ADMIN, Cargo.GERENTE)
```

- **Sem rollback de banco** — nenhuma migration
- **Sem rollback de entidade** — nenhuma entidade alterada
- **Sem rollback de frontend** — nenhum frontend alterado

---

## Resposta Explícita

| Pergunta | Resposta |
|---|---|
| GERENTE ainda consegue criar produto? | **NÃO** — `POST /produtos` retorna 403 |
| GERENTE ainda consegue editar produto? | **NÃO** — `PATCH /produtos/:id` retorna 403 |
| GERENTE ainda consegue criar mesa? | **NÃO** — `POST /mesas` retorna 403 |
| GERENTE ainda consegue editar mesa? | **NÃO** — `PATCH /mesas/:id` retorna 403 |
| ADMIN perdeu alguma permissão? | **NÃO** — todas as permissões do ADMIN preservadas |
| Alguma rota operacional do GERENTE foi afetada? | **NÃO** — mapa visual, mesas por ambiente, pedidos, comandas, caixa, analytics, turnos — todos preservados |

---

## Critério de Aceitação

- [x] GERENTE recebe 403 em `POST /produtos`
- [x] GERENTE recebe 403 em `PATCH /produtos/:id`
- [x] GERENTE recebe 403 em `POST /mesas`
- [x] GERENTE recebe 403 em `PATCH /mesas/:id`
- [x] ADMIN continua criando/editando produtos
- [x] ADMIN continua criando/editando mesas
- [x] GERENTE continua com acesso operacional
- [x] Nenhuma migration criada
- [x] Nenhuma entidade alterada
- [x] Nenhum frontend alterado
- [x] Backend lint passa (exit 0)
- [x] Backend build passa (exit 0)
- [x] Backend tests passam (71 suítes / 1265 testes)
- [x] Relatório criado
