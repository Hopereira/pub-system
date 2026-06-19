# Relatório Sprint 1.1 — Blindagem Definitiva de SUPER_ADMIN via Update

**Data:** 2026-06-19  
**Escopo:** `FuncionarioService.update()` — bloqueio de promoção para SUPER_ADMIN  
**Produção:** nenhuma ação executada diretamente em produção nesta sessão

---

## Auditoria Prévia

### 1. Onde update() recebe cargo?

`UpdateFuncionarioDto extends PartialType(CreateFuncionarioDto)` (linha 4 de `update-funcionario.dto.ts`).
`PartialType` torna todos os campos opcionais, inclusive `cargo`, sem nenhuma restrição adicional.
Portanto, qualquer valor de `Cargo` — incluindo `SUPER_ADMIN` — poderia ser enviado no payload de `PATCH /funcionarios/:id`.

### 2. Quem pode chamar update()?

`PATCH /funcionarios/:id` está protegido por `@Roles(Cargo.ADMIN, Cargo.SUPER_ADMIN)` (controller linha 233).
Ou seja, apenas ADMIN do tenant e SUPER_ADMIN da plataforma conseguem atingir o método.

### 3. Existe validação de cargo hoje? (antes desta sprint)

**Não.** O método `update()` em `funcionario.service.ts` (linhas 192–220) não continha nenhum bloqueio contra `cargo: SUPER_ADMIN`.
A única proteção existente era no `create()` (linha 126–128), que já lançava `ForbiddenException` para esse caso.

### 4. Existe teste cobrindo promoção para SUPER_ADMIN via update?

**Não.** O `describe('update')` no arquivo `funcionario.service.spec.ts` cobria apenas:
- atualização bem-sucedida de nome
- `NotFoundException` para ID inválido
- `ConflictException` para email duplicado

Nenhum teste verificava o comportamento ao tentar atribuir `cargo: SUPER_ADMIN`.

### 5. Existe fluxo legítimo que dependa de update() para SUPER_ADMIN?

**Não.** Os únicos fluxos legítimos de criação/existência de SUPER_ADMIN são:
- Migration de bootstrap: `1745700000000-CreateSuperAdminIfMissing.ts`
- `onModuleInit()` (apenas para ADMIN de tenant, nunca SUPER_ADMIN)
- Setup dedicado: `auth/create-super-admin.controller.ts` (protegido por `ENABLE_SETUP` + `SETUP_TOKEN`)
- Seed E2E: `backend/scripts/seed-e2e.ts` (criação direta via repositório, fora do módulo de funcionários)

---

## Estado Anterior

`FuncionarioService.update()` recebia `UpdateFuncionarioDto` (que inclui `cargo`) e salvava diretamente no banco via `preload` + `save`, **sem qualquer verificação** sobre o valor de `cargo`.

Fluxo de ataque possível:
```http
PATCH /funcionarios/<uuid-de-qualquer-funcionario>
Authorization: Bearer <token-de-admin>
Content-Type: application/json

{ "cargo": "SUPER_ADMIN" }
```
Resultado anterior: o funcionário seria salvo com `cargo = SUPER_ADMIN` no banco — criando um SUPER_ADMIN dentro do contexto de um tenant.

---

## Risco Encontrado

**Promoção indevida de funcionário para SUPER_ADMIN via `PATCH /funcionarios/:id`.**

- Severidade: **Alta** (conforme auditoria do relatório `RELATORIO_SPRINT1_PERSONAS_E_PERMISSOES.md`, risco nº 4).
- Impacto: Um ADMIN de qualquer tenant poderia elevar qualquer funcionário do seu tenant a SUPER_ADMIN, ganhando acesso irrestrito à plataforma inteira (cross-tenant, gestão de planos, tenants, etc.).
- A proteção em `create()` já existia e estava correta — apenas `update()` estava exposto.

---

## Alteração Realizada

### Arquivo modificado: `backend/src/modulos/funcionario/funcionario.service.ts`

Adicionada guarda no início de `update()`, antes de qualquer processamento:

```typescript
if ((updateFuncionarioDto as any).cargo === Cargo.SUPER_ADMIN) {
  throw new ForbiddenException('Não é permitido promover funcionário para SUPER_ADMIN.');
}
```

- **Localização:** linhas 196–198 (após a assinatura do método)
- **Padrão seguido:** idêntico ao bloqueio já existente em `create()` (linha 126–128)
- **Nenhuma outra linha foi alterada**

### Arquivo modificado: `backend/src/modulos/funcionario/funcionario.service.spec.ts`

Adicionados 5 testes obrigatórios ao `describe('update')`:

| Caso | Payload | Resultado esperado |
|------|---------|-------------------|
| 1 | `{ cargo: Cargo.SUPER_ADMIN }` | `ForbiddenException` — `preload` não chamado |
| 2 | `{ cargo: 'SUPER_ADMIN' }` (string literal) | `ForbiddenException` — `preload` não chamado |
| 3 | ADMIN → GERENTE `{ cargo: Cargo.GERENTE }` | Sucesso, `cargo === GERENTE` |
| 4 | GERENTE → CAIXA `{ cargo: Cargo.CAIXA }` | Sucesso, `cargo === CAIXA` |
| 5 | BARTENDER → COZINHEIRO `{ cargo: Cargo.COZINHEIRO }` | Sucesso, `cargo === COZINHEIRO` |

---

## Impacto Analisado

### O que poderia quebrar

- Qualquer fluxo interno que chamasse `update()` com `cargo: SUPER_ADMIN` — **nenhum encontrado** após auditoria completa.
- O `atualizarMeuPerfil` (endpoint público de auto-atualização) só aceita `telefone` e `endereco` — não afetado.
- O `atualizarStatusLogin()` é método interno separado que não usa `UpdateFuncionarioDto` — não afetado.

### O que foi validado

| Validação | Resultado |
|-----------|-----------|
| `npm run lint` | ✅ 0 erros |
| `npm run build` | ✅ exit 0 |
| `jest funcionario.service.spec` | ✅ 31/31 testes |
| `npm test` (suite completa) | ✅ 71 suítes / 1248 testes |
| ADMIN → GERENTE não bloqueado | ✅ Caso 3 |
| GERENTE → CAIXA não bloqueado | ✅ Caso 4 |
| BARTENDER → COZINHEIRO não bloqueado | ✅ Caso 5 |

---

## Testes

```
PASS src/modulos/funcionario/funcionario.service.spec.ts

  update
    ✓ deve atualizar funcionário
    ✓ deve lançar NotFoundException se funcionário não existir
    ✓ deve lançar ConflictException se email já existir
    ✓ Caso 1: ADMIN tenta promover funcionário para SUPER_ADMIN → ForbiddenException
    ✓ Caso 2: update com string literal "SUPER_ADMIN" → ForbiddenException
    ✓ Caso 3: ADMIN → GERENTE deve funcionar sem erro
    ✓ Caso 4: GERENTE → CAIXA deve funcionar sem erro
    ✓ Caso 5: BARTENDER → COZINHEIRO deve funcionar sem erro

Tests: 31 passed, 31 total
Suite completa: 71 suítes / 1248 testes ✅
```

---

## Conclusão

### A vulnerabilidade foi eliminada?

**Sim.** `PATCH /funcionarios/:id` com payload `{ "cargo": "SUPER_ADMIN" }` agora retorna `403 ForbiddenException` independente de quem seja o ator (ADMIN ou SUPER_ADMIN).

### Existe alguma rota alternativa ainda capaz de promover SUPER_ADMIN?

Após auditoria completa do módulo de funcionários e dos fluxos de auth, **não existe rota alternativa** dentro do módulo de funcionários.

Os únicos caminhos que podem resultar em `cargo = SUPER_ADMIN` são:
1. **Migration de bootstrap** (`1745700000000-CreateSuperAdminIfMissing.ts`) — execução controlada, sem acesso externo.
2. **Setup dedicado** (`POST /auth/create-super-admin`) — protegido por `ENABLE_SETUP=true` + `SETUP_TOKEN` em variável de ambiente. Em produção, `ENABLE_SETUP` não está habilitado.
3. **Seed E2E** (`backend/scripts/seed-e2e.ts`) — script de banco, sem rota HTTP.

Nenhum desses fluxos é acessível via API pública de funcionários.

---

## Critério de Aceitação

- [x] Update para SUPER_ADMIN bloqueado
- [x] Nenhuma migration criada
- [x] Nenhuma tabela alterada
- [x] Nenhuma entidade alterada
- [x] Nenhuma mudança em tenant
- [x] Nenhuma mudança em auth
- [x] Testes adicionados (5 casos obrigatórios)
- [x] Build passa
- [x] Testes passam (1248/1248)
- [x] Relatório criado
