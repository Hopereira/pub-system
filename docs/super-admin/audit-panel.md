# Painel de Auditoria — Super Admin

## Objetivo

Registro forense e imutável de todas as ações críticas executadas no sistema. Acessível exclusivamente por `SUPER_ADMIN`, com filtros avançados, paginação e visualização detalhada de cada evento.

---

## Campos do AuditLog

| Campo              | Tipo      | Descrição                              |
|--------------------|-----------|----------------------------------------|
| `id`               | uuid      | Identificador único                    |
| `tenantId`         | uuid      | Tenant afetado                         |
| `action`           | enum      | Ação auditada (ver `AuditAction`)      |
| `entityName`       | string    | Entidade afetada (`Tenant`, `Plan`…)   |
| `entityId`         | string?   | ID da entidade                         |
| `funcionarioEmail` | string?   | E-mail do ator                         |
| `actorId`          | string?   | ID do ator                             |
| `oldData`          | jsonb?    | Estado anterior (sanitizado)           |
| `newData`          | jsonb?    | Estado posterior (sanitizado)          |
| `ipAddress`        | string?   | IP da requisição                       |
| `userAgent`        | string?   | User-Agent do cliente                  |
| `endpoint`         | string?   | Rota HTTP chamada                      |
| `method`           | string?   | Método HTTP (GET, POST…)               |
| `description`      | string?   | Descrição livre                        |
| `reason`           | string?   | Motivo informado pelo ator             |
| `requestId`        | string?   | X-Request-Id para correlação de logs   |
| `severity`         | string    | `info` / `success` / `warning` / `error` / `critical` |
| `source`           | string?   | Origem: `support`, `timeline`, etc.    |
| `createdAt`        | timestamp | Data/hora da ação                      |

---

## AuditAction — Enum

### Ações já existentes
`CREATE`, `UPDATE`, `DELETE`, `LOGIN`, `LOGOUT`, `LOGIN_FAILED`, `PASSWORD_CHANGE`, `PERMISSION_CHANGE`, `EXPORT`, `IMPORT`, `ACCESS_DENIED`

### Ações adicionadas (Etapa 5)
`TENANT_SUSPENDED`, `TENANT_REACTIVATED`, `TENANT_PLAN_CHANGED`, `TENANT_SOFT_DELETED`, `TENANT_HARD_DELETE_REQUESTED`, `TENANT_HARD_DELETED`, `TENANT_UPDATED`, `TENANT_CREATED`, `EMPRESA_UPDATED`, `ADMIN_PASSWORD_RESET`, `PASSWORD_LINK_GENERATED`, `WELCOME_EMAIL_RESENT`, `PAYMENT_GATEWAY_UPDATED`, `PLAN_CREATED`, `PLAN_UPDATED`, `PLAN_DEACTIVATED`, `PLAN_FEATURE_CHANGED`, `SUPPORT_TICKET_STATUS_CHANGED`, `SUPPORT_TICKET_INTERNAL_COMMENT`, `CLIENT_ERROR_LINKED`, `MANUAL_TIMELINE_NOTE`

---

## Sanitização de dados sensíveis

Helper: `src/modulos/audit/helpers/sanitize-audit-data.helper.ts`

**Chaves bloqueadas (substituídas por `[REDACTED]`):**
`password`, `senha`, `novaSenha`, `token`, `access_token`, `refresh_token`, `authorization`, `cookie`, `secret`, `jwt`, `webhookSecret`, `privateKey`, `secretKey`, `apiSecret`

**Truncagem:**
- Strings > 2000 chars → truncada com `…[TRUNCATED]`
- Arrays > 50 itens → truncado com contador `…[N more items]`

---

## Rotas Backend

### Super Admin — Todos os logs
```
GET /super-admin/audit-logs
```
Parâmetros de query:
- `tenantId`, `actorEmail`, `action`, `entityName`, `entityId`
- `severity`, `source`, `search`
- `dateFrom`, `dateTo` (ISO date string)
- `page` (padrão: 1), `limit` (padrão: 50, máximo: 100)

Resposta: `{ items, total, page, limit }`

### Super Admin — Log por ID
```
GET /super-admin/audit-logs/:id
```

### Super Admin — Logs de um tenant
```
GET /super-admin/tenants/:tenantId/audit-logs
```
(mesmos filtros, sem `tenantId` no query)

**Segurança:**
- `@UseGuards(JwtAuthGuard)` + verificação manual `cargo === 'SUPER_ADMIN'`
- `@SkipTenantGuard()` — consultas cross-tenant via `createQueryBuilderUnsafe`
- `@SkipRateLimit()` + `@SkipThrottle()`

---

## Integrações automáticas

| Serviço | Ação gerada |
|---------|-------------|
| `SuperAdminService` | `TENANT_SUSPENDED`, `TENANT_REACTIVATED`, `TENANT_PLAN_CHANGED`, `TENANT_UPDATED`, `ADMIN_PASSWORD_RESET`, `TENANT_SOFT_DELETED` |
| `SupportService.resolveTicket` | `SUPPORT_TICKET_STATUS_CHANGED` (→ `resolved`) |
| `SupportService.closeTicket` | `SUPPORT_TICKET_STATUS_CHANGED` (→ `closed`) |
| `SupportService.addCommentBySuperAdmin` | `SUPPORT_TICKET_INTERNAL_COMMENT` (só notas internas) |
| `ClientErrorsService.linkToTicket` | `CLIENT_ERROR_LINKED` |
| `TenantTimelineController.addManualNote` | `MANUAL_TIMELINE_NOTE` |

---

## Frontend

### Serviço
`src/services/superAdminAuditService.ts`

Métodos:
- `listAuditLogs(filters)` → `AuditLogListResult`
- `getAuditLog(id)` → `AuditLogItem`
- `listTenantAuditLogs(tenantId, filters)` → `AuditLogListResult`

### Página global
`/super-admin/auditoria`

Funcionalidades:
- Tabela com todos os logs (paginada, 50/página)
- Filtros: busca textual, severidade, source, dateFrom, dateTo
- Modal de detalhe: todos os campos incluindo before/after diff

### Aba Auditoria no TenantDetailsModal
Nova aba disponível em `TenantDetailsModal` com:
- Lista de logs do tenant (20/página)
- Filtro por severidade e busca textual
- Modal de detalhe inline (z-70)

### Sidebar
Link "Auditoria" (`ShieldCheck`) visível apenas para `SUPER_ADMIN`.

---

## Migration

Arquivo: `1747700000000-AddRequestIdSeveritySourceToAuditLogs.ts`

Adiciona:
- `request_id VARCHAR(255)` nullable
- `severity VARCHAR(50)` default `'info'`
- `source VARCHAR(100)` nullable
- Novas entradas no enum `audit_logs_action_enum`
- Índices em `request_id`, `severity`, `source`

---

## Testes

Arquivo: `src/modulos/audit/tests/super-admin-audit.spec.ts`

**19 testes** cobrindo:
- `findAllForSuperAdmin`: paginação, filtros (tenantId, actorEmail, action, date range, search), limite máximo 100
- `findByTenantForSuperAdmin`: delegação correta, isolamento de tenant
- `getAuditLogById`: encontrado / não encontrado
- `sanitizeAuditData`: password, jwt, secretKey, webhookSecret, campos não-sensíveis, null, string longa

---

## Segurança

- Apenas `SUPER_ADMIN` acessa — verificação dupla (guard + check manual)
- `oldData`/`newData` sempre sanitizados antes de salvar (nunca persiste senhas/tokens)
- Consultas cross-tenant via `createQueryBuilderUnsafe` (bypass intencional e controlado)
- Audit logs são apenas leitura via API — sem endpoint de edição ou deleção

---

## Pendências futuras

- Exportar CSV/XLSX dos logs filtrados
- Alertas automáticos em ações `critical`
- Integração com serviço de pagamento (quando implementado)
- Retenção configurável por plano (hoje: limpo via `AuditCleanupService`)
