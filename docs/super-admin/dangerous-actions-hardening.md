# Super Admin — Hardening de Ações Críticas

## Visão Geral

Este documento descreve as camadas de proteção implementadas para ações críticas do Super Admin no Pub System. O foco é segurança por profundidade (*defense in depth*): múltiplas camadas independentes que, juntas, tornam ações destrutivas difíceis de acionar acidentalmente ou maliciosamente.

---

## Camadas de Proteção

### Camada 1 — Autenticação e Autorização (Backend)

- **JwtAuthGuard**: Toda requisição deve apresentar um JWT válido.
- **`checkSuperAdmin()`**: Verificação inline do `cargo === 'SUPER_ADMIN'` em cada método do controller. Lança `ForbiddenException` para qualquer outro cargo.
- **`@SkipTenantGuard()`**: O controller não está vinculado a um tenant — opera na camada de plataforma.

```ts
// super-admin.controller.ts
private checkSuperAdmin(user: any): void {
  if (user.cargo !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
  }
}
```

### Camada 2 — Validação de Inputs (Backend DTO)

Toda ação crítica exige um `reason` obrigatório:

```ts
// super-admin-critical-actions.dto.ts
export function validateReason(reason: unknown, fieldName = 'reason'): string {
  if (typeof reason !== 'string' || reason.trim().length < 5) {
    throw new BadRequestException(`O campo "${fieldName}" é obrigatório e deve ter no mínimo 5 caracteres.`);
  }
  if (reason.trim().length > 500) {
    throw new BadRequestException(`O campo "${fieldName}" não pode ultrapassar 500 caracteres.`);
  }
  return reason.trim();
}
```

**Regras de validação:**
| Campo       | Tipo    | Mínimo | Máximo | Obrigatório |
|-------------|---------|--------|--------|-------------|
| `reason`    | string  | 5 chars| 500 chars| Sim (exceto ações opcionais) |
| `confirmSlug` | string | —    | —      | Hard Delete somente |
| `confirmText` | string | —    | —      | Hard Delete somente |

### Camada 3 — Tripla Confirmação para Hard Delete (Backend)

O hard delete exige **três confirmações independentes**:

1. **Feature flag de ambiente**: `SUPER_ADMIN_HARD_DELETE_ENABLED=true` (padrão: `false`)
2. **Slug de confirmação**: deve corresponder exatamente ao `tenant.slug`
3. **Texto de confirmação**: deve ser exatamente `EXCLUIR DEFINITIVAMENTE`

```ts
// super-admin.service.ts
if (process.env.SUPER_ADMIN_HARD_DELETE_ENABLED !== 'true') {
  throw new ForbiddenException('Hard delete is disabled in this environment');
}
if (confirmText !== 'EXCLUIR DEFINITIVAMENTE') {
  throw new BadRequestException('Confirmação inválida');
}
if (tenant.slug !== confirmSlug) {
  throw new BadRequestException(`Slug de confirmação inválido. O slug do tenant é "${tenant.slug}".`);
}
```

### Camada 4 — Audit Logging (Backend)

Toda ação crítica é registrada no `AuditLog` **antes** e/ou **depois** da execução, de forma assíncrona (BullMQ) com fallback síncrono. O log nunca bloqueia a operação principal.

**Ações auditadas:**

| Ação                           | `AuditAction` enum               |
|-------------------------------|-----------------------------------|
| Suspender tenant               | `TENANT_SUSPENDED`               |
| Reativar tenant                | `TENANT_REACTIVATED`             |
| Alterar plano                  | `TENANT_PLAN_CHANGED`            |
| Resetar senha do admin         | `ADMIN_PASSWORD_RESET`           |
| Soft delete                    | `TENANT_SOFT_DELETED`            |
| Solicitar hard delete          | `TENANT_HARD_DELETE_REQUESTED`   |
| Confirmar hard delete          | `TENANT_HARD_DELETED`            |
| Reenviar e-mail boas-vindas    | `WELCOME_EMAIL_RESENT`           |
| Gerar link de senha            | `PASSWORD_LINK_GENERATED`        |
| Atualizar empresa              | `EMPRESA_UPDATED`                |

**Campos obrigatórios no log:**
- `action`, `entityName`, `entityId`
- `reason` (o motivo informado pelo Super Admin)
- `tenantId` (contexto da operação)
- `actorId` + `funcionarioEmail` (quem executou)
- `ipAddress` + `userAgent` (origem da requisição)

### Camada 5 — Middleware de Rota (Frontend)

O arquivo `frontend/src/middleware.ts` protege todas as rotas `/super-admin/*` no edge do Next.js:

1. Ausência de token → redireciona para `/` (login) com `?redirect=<caminho>`
2. `cargo !== 'SUPER_ADMIN'` no payload JWT → redireciona para `/dashboard`
3. Token com `cargo === 'SUPER_ADMIN'` → acesso liberado

> **Nota de segurança**: O middleware **não verifica assinatura** do JWT (impossível no edge sem segredo). A verificação criptográfica ocorre no backend. O middleware é uma proteção UX, não a barreira de segurança principal.

### Camada 6 — Modais de Confirmação (Frontend)

Todas as ações críticas no frontend usam modais com:

- Campo de motivo obrigatório (mín. 5 chars)
- Validação inline antes de disparar a requisição
- Botão "Confirmar" desabilitado até que o motivo seja válido
- Exibição de erro da API dentro do modal (sem `alert()`)
- Feedback de loading para evitar duplo clique

**Componentes envolvidos:**
- `TenantDetailsModal.tsx` → suspend, reactivate, changePlan, resetPassword, hardDelete, softDelete
- `super-admin/page.tsx` (QuickActionModal) → suspend, reactivate, changePlan (ações rápidas da tabela)

---

## Feature Flag: SUPER_ADMIN_HARD_DELETE_ENABLED

| Ambiente   | Valor padrão | Recomendação                         |
|-----------|-------------|--------------------------------------|
| dev local  | `false`     | Manter `false` — usar soft delete    |
| staging    | `false`     | Ativar somente para testes de deleção|
| produção   | `false`     | **Nunca ativar** sem procedimento documentado |

Para ativar em staging para testes:
```bash
SUPER_ADMIN_HARD_DELETE_ENABLED=true
```

---

## Testes Implementados

Arquivo: `backend/src/common/tenant/tests/super-admin-hardening.spec.ts`

**Suites cobertas:**
1. `validateReason` — 10 casos (vazio, null, undefined, número, curto, longo, trim, fieldName)
2. `HARD_DELETE_CONFIRM_TEXT` — constante correta
3. `hardDeleteTenant` — feature flag, confirmText inválido, confirmSlug inválido, ordem dos audit logs
4. `checkSuperAdmin` — todos os cargos (ADMIN, GERENTE, GARCOM, undefined, null)
5. Reason obrigatório em todas as ações críticas (6 ações × 3 casos)
6. Audit log em todas as ações críticas (8 ações)
7. `resendWelcomeEmail` — usa `api.ts`, não `fetch` direto

---

## Fluxo de Hard Delete (Produção)

```
Super Admin → Frontend Modal
  ↓
1. Informa reason (5-500 chars)
2. Confirma slug do tenant
3. Digita "EXCLUIR DEFINITIVAMENTE"
  ↓
Backend recebe POST /super-admin/tenants/:id/hard
  ↓
1. checkSuperAdmin() → cargo === SUPER_ADMIN ✓
2. SUPER_ADMIN_HARD_DELETE_ENABLED === 'true' ✓
3. confirmText === 'EXCLUIR DEFINITIVAMENTE' ✓
4. tenant.slug === confirmSlug ✓
5. validateReason(reason) ✓
  ↓
AuditLog: TENANT_HARD_DELETE_REQUESTED (pre-delete)
  ↓
Deletar dados em ordem:
  item_pedido → pedidos → comandas → mesas → produtos → ambientes
  → funcionarios → empresa → tenant
  → DNS (Cloudflare)
  ↓
AuditLog: TENANT_HARD_DELETED (post-delete)
  ↓
Retorna: { success: true, deletedData: {...} }
```

---

## Checklist de Segurança

- [x] JWT obrigatório em todos os endpoints do super admin
- [x] Cargo SUPER_ADMIN verificado em cada método
- [x] `reason` obrigatório (mín. 5 chars) em todas as ações críticas
- [x] Hard delete com feature flag + triple confirmation
- [x] Audit log para todas as ações (antes e após hard delete)
- [x] Middleware de rota no frontend (edge protection)
- [x] Modais de confirmação — sem `prompt()`/`alert()` nativo
- [x] Erro da API exibido dentro do modal
- [x] Feature flag documentada no `env.micro.example`
- [x] Testes unitários para toda lógica de hardening
