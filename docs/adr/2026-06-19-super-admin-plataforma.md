# ADR: SUPER_ADMIN é persona de plataforma

**Data:** 2026-06-19  
**Status:** Aceito  
**Sprints de referência:** Sprint 1.1 (2026-06-19), auditoria Sprint 1.3 (2026-06-19)

---

## Contexto

O sistema possui dois escopos distintos de autoridade:

1. **Plataforma SaaS** — gerenciamento de tenants, planos, assinaturas, saúde operacional global.
2. **Tenant** — operação do estabelecimento (ADMIN, GERENTE, cargos operacionais).

O cargo `SUPER_ADMIN` pertence exclusivamente ao escopo de plataforma.

Antes da Sprint 1.1, o módulo de funcionários (`POST /funcionarios`, `PATCH /funcionarios/:id`) **permitia** que um `ADMIN` criasse ou promovesse um funcionário para `SUPER_ADMIN`, desde que o payload contivesse `cargo: SUPER_ADMIN`. Isso abria uma falha de elevação de privilégios.

---

## Decisão

**`SUPER_ADMIN` nunca é criado nem promovido via módulo de funcionários tenant-scoped.**

O `SUPER_ADMIN` é uma persona de plataforma e sua criação deve ocorrer apenas por:

1. **Script de bootstrap controlado** — `POST /setup/super-admin` (protegido por variável de ambiente; deve ser desabilitado em produção após o setup inicial).
2. **Seed E2E** — `backend/scripts/seed-e2e.ts` (bloqueia execução contra hosts de produção).
3. **Migration/seed de provisionamento** — quando necessário por operação de plataforma.

---

## O que é proibido

| Ação | Quem tenta | Resultado esperado |
|---|---|---|
| `POST /funcionarios` com `cargo: SUPER_ADMIN` | ADMIN | 403 Forbidden |
| `PATCH /funcionarios/:id` promovendo para `SUPER_ADMIN` | ADMIN | 403 Forbidden |
| `POST /funcionarios` com `cargo: SUPER_ADMIN` | GERENTE | 403 Forbidden (GERENTE não cria funcionários) |
| Qualquer promoção via API tenant | Qualquer cargo | 403 Forbidden |

---

## Como criar SUPER_ADMIN

```bash
# Apenas em ambiente controlado (dev/bootstrap):
POST /setup/super-admin
{
  "email": "superadmin@platform.com",
  "senha": "senha-segura",
  "nome": "Super Admin"
}
```

> ⚠️ Este endpoint deve ser **removido ou bloqueado por variável de ambiente** em produção após o setup inicial.

---

## Consequências

**Positivas:**
- Elimina a falha de elevação de privilégios via API tenant.
- `SUPER_ADMIN` permanece exclusivamente sob controle da equipe de plataforma.
- Simplifica auditoria: toda criação de `SUPER_ADMIN` passa por canais controlados.

**Neutras:**
- `SUPER_ADMIN` existentes no banco não são afetados.
- A `RolesGuard` continua concedendo acesso irrestrito a `SUPER_ADMIN` via bypass explícito (`if (user.cargo === Cargo.SUPER_ADMIN) return true`).

**A atentar:**
- O endpoint `/setup/super-admin` deve ser monitorado e desabilitado após o uso inicial.
- Nenhuma migration foi criada para esta regra — é puramente uma validação de negócio no `FuncionarioController`.

---

## Implementação técnica

**Arquivo:** `backend/src/modulos/funcionario/funcionario.controller.ts`

```typescript
// Sprint 1.1 — bloqueia criação/promoção para SUPER_ADMIN
if (dto.cargo === Cargo.SUPER_ADMIN) {
  throw new ForbiddenException('Não é permitido criar SUPER_ADMIN via este endpoint.');
}
```

**Teste E2E:** `backend/test/gerente-permissions.e2e-spec.ts` — bloco 4 verifica que `ADMIN` recebe 403 ao tentar criar `SUPER_ADMIN`.

---

## Referências

- `backend/src/modulos/funcionario/funcionario.controller.ts`
- `backend/src/auth/create-super-admin.controller.ts`
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_1_SUPER_ADMIN_UPDATE.md`
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_3_AUDITORIA_GERENTE.md`
