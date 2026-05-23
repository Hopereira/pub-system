# Super Admin — Hardening de Ações Críticas

> **Última atualização:** 2026-05-22 — Fase 2 Hard Delete Seguro
> **Testes:** 750/750 PASS | Backend tsc: 0 erros | Frontend tsc: 0 erros

## Visão Geral

Este documento descreve as camadas de proteção implementadas para ações críticas do Super Admin no Pub System. O foco é segurança por profundidade (*defense in depth*): múltiplas camadas independentes que, juntas, tornam ações destrutivas difíceis de acionar acidentalmente ou maliciosamente.

---

## Camadas de Proteção

### Camada 1 — Autenticação e Autorização (Backend)

- **JwtAuthGuard**: Toda requisição deve apresentar um JWT válido.
- **`checkSuperAdmin()`**: Verificação inline do `cargo === 'SUPER_ADMIN'` em cada método do controller.
- **`@SkipTenantGuard()`**: O controller opera na camada de plataforma, não vinculado a tenant.

### Camada 2 — Validação de Inputs (Backend)

Ações gerais exigem `reason` ≥ 5 chars. **Hard delete exige `reason` ≥ 10 chars** (validado no `TenantDeletionService`):

**Regras de validação por ação:**
| Campo              | Ações gerais | Hard Delete |
|--------------------|-------------|-------------|
| `reason`           | mín. 5 chars, máx. 500 | mín. **10** chars, máx. 500 |
| `confirmationToken`| —           | slug exato do tenant |
| `confirmText`      | —           | `'EXCLUIR DEFINITIVAMENTE'` (exato) |

### Camada 3 — Dez Bloqueios para Hard Delete (Backend)

`TenantDeletionService.executeHardDelete` valida em sequência:

| # | Verificação | Erro lançado |
|---|-------------|-------------|
| 1 | `SUPER_ADMIN_HARD_DELETE_ENABLED === 'true'` | `ForbiddenException` |
| 2 | `reason.trim().length >= 10` | `BadRequestException` |
| 3 | `reason.trim().length <= 500` | `BadRequestException` |
| 4 | `confirmText === 'EXCLUIR DEFINITIVAMENTE'` | `BadRequestException` |
| 5 | Tenant encontrado no banco | `BadRequestException` |
| 6 | `confirmationToken === tenant.slug` | `ForbiddenException` |
| 7 | `lifecycleType !== DEMO_INTERNAL` | `ForbiddenException` + audit BLOCKED |
| 8 | `status !== ATIVO` | `ForbiddenException` + audit BLOCKED |
| 9 | `status !== TRIAL` | `ForbiddenException` + audit BLOCKED |
| 10 | Sem assinatura ativa | `ForbiddenException` + audit BLOCKED |
| 11 | `scheduledDeletionAt` definido e no passado | `ForbiddenException` + audit BLOCKED |

```ts
// tenant-deletion.service.ts — interface HardDeleteParams
export interface HardDeleteParams {
  confirmationToken: string;  // slug exato do tenant
  confirmText: string;        // 'EXCLUIR DEFINITIVAMENTE'
  reason: string;             // mín. 10 chars, máx. 500 chars
  actor: { id: string; email: string; ip?: string; userAgent?: string };
}
```

### Camada 4 — Audit Logging Completo (Backend)

**Hard delete — auditoria obrigatória antes da exclusão** (se falhar, aborta a operação):

| Evento | `AuditAction` | Quando | Comportamento |
|--------|--------------|--------|---------------|
| Solicitação | `TENANT_HARD_DELETE_REQUESTED` | Pré-delete | **Obrigatório** — aborta se falhar |
| Bloqueio | `TENANT_HARD_DELETE_BLOCKED` | Quando bloqueado | Best-effort |
| Sucesso | `TENANT_HARD_DELETED` | Pós-delete | Best-effort |
| Falha | `TENANT_HARD_DELETE_FAILED` | Em exceção | Best-effort |

**Outras ações auditadas:**

| Ação | `AuditAction` |
|------|--------------|
| Suspender tenant | `TENANT_SUSPENDED` |
| Reativar tenant | `TENANT_REACTIVATED` |
| Alterar plano | `TENANT_PLAN_CHANGED` |
| Resetar senha do admin | `ADMIN_PASSWORD_RESET` |
| Soft delete | `TENANT_SOFT_DELETED` |
| Reenviar e-mail | `WELCOME_EMAIL_RESENT` |
| Gerar link de senha | `PASSWORD_LINK_GENERATED` |
| Atualizar empresa | `EMPRESA_UPDATED` |

**Snapshot pré-delete (sem PII):** `id`, `nome`, `slug`, `plano`, `status`, `lifecycleType`, `createdAt`, `scheduledDeletionAt`, `totalRows`, `itemCounts` — nunca contém email, cpf, cnpj, senha.

### Camada 5 — Middleware de Rota (Frontend)

O arquivo `frontend/src/middleware.ts` protege todas as rotas `/super-admin/*` no edge do Next.js. É uma proteção UX — a verificação criptográfica ocorre no backend.

### Camada 6 — Modais de Confirmação (Frontend)

Hard delete exige no modal:
1. **Reason** ≥ 10 chars (validado inline antes de enviar)
2. **Slug exato** do tenant digitado manualmente
3. **Texto exato** `EXCLUIR DEFINITIVAMENTE` digitado manualmente
4. **Checkbox** "Entendo que esta ação é permanente e não pode ser desfeita"

Botão "Confirmar" permanece `disabled` até todas as condições satisfeitas.

### Camada 7 — Feature Flag no Frontend (UI)

Quando `NEXT_PUBLIC_HARD_DELETE_ENABLED !== 'true'`:
- Botões "Deletar Permanentemente" ficam `disabled` com `cursor-not-allowed`
- Tooltip explica: _"Hard delete desabilitado neste ambiente"_
- Subtexto mostra `🔒 Desabilitado neste ambiente` em vez de `⚠️ IRREVERSÍVEL`
- O usuário **não consegue abrir o modal** — falha antes do clique

---

## Feature Flags

### Backend: `SUPER_ADMIN_HARD_DELETE_ENABLED`

| Ambiente   | Valor padrão | Recomendação |
|-----------|-------------|--------------|
| dev local  | `false`     | Manter `false` — usar soft delete |
| staging    | `false`     | Ativar somente para testes de deleção controlados |
| produção   | `false`     | **Nunca ativar** sem procedimento documentado + aprovação |

### Frontend: `NEXT_PUBLIC_HARD_DELETE_ENABLED`

Deve espelhar o estado da flag backend. Quando `false` (padrão), o botão fica desabilitado na UI.

```bash
# .env.local (dev) — ambos desabilitados por padrão
SUPER_ADMIN_HARD_DELETE_ENABLED=false
NEXT_PUBLIC_HARD_DELETE_ENABLED=false

# Para ativar em staging (temporariamente)
SUPER_ADMIN_HARD_DELETE_ENABLED=true
NEXT_PUBLIC_HARD_DELETE_ENABLED=true
```

> **Importante:** mesmo com a flag frontend ativada, o backend aplica todas as 10+ validações independentemente. A flag frontend é apenas UX — a segurança real está no backend.

---

## Testes Implementados

**Arquivo principal:** `backend/src/common/tenant/tests/tenant-deletion-hardened.spec.ts` (37 casos)

| Suite | Casos |
|-------|-------|
| Feature flag | 4 |
| Validação de reason (10 chars) | 7 |
| confirmText exato | 6 |
| Slug de confirmação | 3 |
| Bloqueadores de negócio | 7 |
| Audit logs (BLOCKED/REQUESTED/DELETED) | 5 |
| Timeline events (pre/post/blocked) | 3 |
| Snapshot sem PII | 2 |

**Arquivo legado:** `backend/src/common/tenant/tests/super-admin-hardening.spec.ts` (testes de controller, validateReason, checkSuperAdmin)

---

## Fluxo de Hard Delete (Produção)

```
Super Admin → Frontend
  ↓
[FRONTEND — Camada 6+7]
Flag NEXT_PUBLIC_HARD_DELETE_ENABLED=true? Senão: botão desabilitado ✗
  ↓
Modal de confirmação:
  1. reason ≥ 10 chars (validado inline)
  2. slug exato do tenant digitado
  3. "EXCLUIR DEFINITIVAMENTE" digitado
  4. checkbox "entendo que é irreversível" marcado
  ↓
DELETE /super-admin/tenants/:id/hard
  { confirmationToken, confirmText, reason }
  ↓
[BACKEND — Camada 1]
checkSuperAdmin() → cargo === SUPER_ADMIN ✓
  ↓
[BACKEND — Camada 3 — executeHardDelete]
1. SUPER_ADMIN_HARD_DELETE_ENABLED === 'true' ✓
2. reason.trim().length >= 10 ✓
3. reason.trim().length <= 500 ✓
4. confirmText === 'EXCLUIR DEFINITIVAMENTE' ✓
5. tenant encontrado ✓
6. confirmationToken === tenant.slug ✓
7-11. checkDeletionBlockers() → nenhum bloqueio ativo ✓
  ↓
[BACKEND — Camada 4]
Snapshot seguro sem PII gerado
AuditLog: TENANT_HARD_DELETE_REQUESTED (OBRIGATÓRIO — aborta se falhar)
Timeline: tenant_hard_delete_requested (critical)
  ↓
Transação: deletar em cascata
  retiradas_itens → itens_pedido → pedidos → comandas
  → produtos → mesas → ambientes → clientes → funcionarios
  → empresas → subscriptions → payment_transactions
  → tenant_timeline_events → DELETE tenant
  ↓
AuditLog: TENANT_HARD_DELETED (best-effort)
Timeline: tenant_hard_delete_completed (best-effort)
  ↓
Retorna: DeletionReport { tenantId, tenantSlug, totalRows, items, ... }
```

**Em caso de erro na transação:**
```
AuditLog: TENANT_HARD_DELETE_FAILED (best-effort)
throw Error('Falha durante a exclusão...')
```

---

## Checklist de Segurança

- [x] JWT obrigatório em todos os endpoints do super admin
- [x] Cargo SUPER_ADMIN verificado em cada método do controller
- [x] `reason` obrigatório (mín. 5 chars) em todas as ações críticas
- [x] Hard delete: `reason` mín. 10 chars
- [x] Hard delete: feature flag backend `SUPER_ADMIN_HARD_DELETE_ENABLED` (padrão: `false`)
- [x] Hard delete: feature flag frontend `NEXT_PUBLIC_HARD_DELETE_ENABLED` (padrão: `false`)
- [x] Hard delete: `confirmText === 'EXCLUIR DEFINITIVAMENTE'` (case-sensitive, sem espaços extras)
- [x] Hard delete: `confirmationToken === tenant.slug` (exato)
- [x] Hard delete: bloqueio DEMO_INTERNAL
- [x] Hard delete: bloqueio status ATIVO
- [x] Hard delete: bloqueio status TRIAL
- [x] Hard delete: bloqueio assinatura ativa
- [x] Hard delete: bloqueio `scheduledDeletionAt` ausente ou no futuro
- [x] Audit `TENANT_HARD_DELETE_REQUESTED` obrigatório antes da exclusão (aborta se falhar)
- [x] Audit `TENANT_HARD_DELETE_BLOCKED` em qualquer bloqueio
- [x] Audit `TENANT_HARD_DELETE_FAILED` em exceção durante deleção
- [x] Snapshot pré-delete sem dados pessoais (sem email, cpf, cnpj, senha)
- [x] Timeline events: requested / completed / blocked
- [x] Checkbox "entendo que é irreversível" obrigatório no modal
- [x] Botão desabilitado na UI quando flag desligada (com tooltip explicativo)
- [x] Erro da API exibido inline no modal (sem `alert()`)
- [x] 37 testes unitários cobrindo todos os bloqueios e fluxos de audit
- [x] Migration `1748600000000-HardDeleteAuditActions.ts` para novos enum values
