# Auditoria de Acesso Multi-Tenant — Pub System

**Data:** 2026-05-09  
**Fase:** 5 — RLS híbrido sem quebrar produção  
**Auditor:** Cascade AI + revisão manual

---

## 1. Resumo Executivo

| Componente | Isolamento tenant | Risco | Status |
|-----------|-----------------|-------|--------|
| Repositories (TypeORM) | WHERE tenant_id | Baixo | ✅ OK |
| Raw SQL | Manual por query | Médio | ✅ Auditado |
| Query Builder | Manual por query | Médio | ✅ OK |
| Auth / Login | email + tenant_id | Baixo | ✅ OK |
| SUPER_ADMIN | Acesso global (design) | Baixo | ✅ OK |
| WebSocket Gateways | Room por tenant | Baixo | ✅ OK |
| Filas BullMQ | tenantId no payload | Baixo | ✅ OK |
| Analytics | filtro tenant_id | Baixo | ✅ OK |
| Health Checks | Sem dados de tenant | N/A | ✅ OK |
| Redis Cache | Key prefixada por tenant | Baixo | ✅ OK |
| LGPD / Legal | Sem tenant (público) | Design | ✅ OK |

---

## 2. Repositories — Isolamento ORM

### Padrão: `BaseTenantRepository`

Todos os repositories de domínio estendem `BaseTenantRepository`, que aplica automaticamente `WHERE tenant_id = :tenantId` em todas as queries via TypeORM `findAndCount`, `find`, `findOne`.

**Repositories auditados:**

| Repository | Entidade | Filtro tenant_id | Resultado |
|-----------|---------|-----------------|-----------|
| FuncionarioRepository | Funcionario | Sim (BaseTenant) | ✅ |
| ComandaRepository | Comanda | Sim (BaseTenant) | ✅ |
| PedidoRepository | Pedido | Sim (BaseTenant) | ✅ |
| ProdutoRepository | Produto | Sim (BaseTenant) | ✅ |
| MesaRepository | Mesa | Sim (BaseTenant) | ✅ |
| AmbienteRepository | Ambiente | Sim (BaseTenant) | ✅ |
| ClienteRepository | Cliente | Sim (BaseTenant) | ✅ |
| AuditLogRepository | AuditLog | Sim (BaseTenant) | ✅ |

### Exceções esperadas (acesso global por design)

| Repository | Motivo | Risco |
|-----------|--------|-------|
| TenantRepository | Gerencia todos os tenants | Design — SUPER_ADMIN only |
| PlanRepository | Planos são globais | Design — sem dados sensíveis |
| LegalDocumentRepository | Documentos globais | Design — públicos |
| LegalAcceptanceRepository | Associado a user+tenant | ✅ filtrado por user |

---

## 3. Raw SQL — Auditoria

### Consultas identificadas

| Arquivo | Query | Tenant filtrado | Resultado |
|---------|-------|----------------|-----------|
| `health.controller.ts:116` | `SELECT 1` | N/A (ping) | ✅ OK |
| `health.controller.ts:159-170` | `pg_stat_activity` | N/A (infra) | ✅ OK |
| `internal-status.controller.ts:147` | `COUNT tenants WHERE isActive` | N/A (admin only) | ✅ OK |
| `legal-versions.helper.ts` | `SELECT FROM legal_documents WHERE is_active` | N/A (público) | ✅ OK |
| `tenant-rls.middleware.ts` | `SET app.current_tenant_id` | É o setter de contexto | ✅ OK |
| `tenant-rls.subscriber.ts` | `SET LOCAL app.current_tenant_id` | É o setter de contexto | ✅ OK |
| `tenant-resolver.service.ts` | `SELECT tenants WHERE slug` | N/A (resolução) | ✅ OK |

**Resultado:** Nenhuma raw SQL acessa dados de negócio sem filtro de tenant.

---

## 4. Auth / Login

### `AuthService.validateUser()`
```typescript
// Busca SEMPRE por email + tenantId
findByEmailAndTenant(email, tenantId)
// → SELECT * FROM funcionarios WHERE email = $1 AND tenant_id = $2
```
- Impossível autenticar usuário de tenant A em tenant B.

### `AuthService.validateSuperAdmin()`
```typescript
// Busca SUPER_ADMIN com tenantId IS NULL
findSuperAdminByEmail(email)
// → SELECT * FROM funcionarios WHERE email = $1 AND tenant_id IS NULL
```
- SUPER_ADMIN nunca pertence a um tenant específico.

### JWT Payload
```typescript
{ sub, email, nome, cargo, role, ambienteId, tenantId }
```
- `tenantId` incluído no JWT — validado em cada requisição pelo `TenantInterceptor`.

### `TenantInterceptor` — Validação JWT vs URL
```typescript
if (userTenantId && tenant.id !== userTenantId) {
  throw new UnauthorizedException('Acesso negado: cross-tenant');
}
```
- Usuário do tenant A com token válido NÃO pode acessar tenant B via URL.

---

## 5. WebSocket Gateways

### `BaseTenantGateway`

```typescript
// Clientes autenticados entram em room isolado por tenant
socket.join(`tenant_${tenantId}`);

// Eventos emitidos apenas para o room do tenant
this.server.to(`tenant_${tenantId}`).emit(event, data);
```

- Eventos de tenant A não chegam a clientes de tenant B.
- Clientes sem tenant entram em room público separado.
- `BaseTenantGateway.getMetrics()` retorna apenas contadores (sem dados de tenant).

---

## 6. Filas BullMQ

Todos os jobs BullMQ incluem `tenantId` no payload:

```typescript
await this.queue.add('audit-log', {
  tenantId,
  action,
  entityName,
  // ...
});
```

- Workers processam o `tenantId` do payload para identificar o tenant.
- Sem `tenantId` → job de plataforma (ex: cleanup global) — sem acesso a dados de tenant.

---

## 7. Analytics

`AnalyticsController` usa query builder com filtro explícito:

```typescript
qb.where('p.tenantId = :tenantId', { tenantId })
```

- Acesso restrito a `ADMIN` e `GERENTE` (roles com acesso ao tenant).
- SUPER_ADMIN com tenantId `null` não acessa analytics de tenant específico sem contexto.

---

## 8. Redis Cache

Padrão de chaves:

```
<tenant_id>:<entidade>:<id>
# Exemplo: 550e8400-...-0001:funcionarios:list
```

- Chaves por tenant isoladas no Redis.
- Cache miss nunca retorna dados de outro tenant (chave diferente → `null`).

---

## 9. LGPD / Legal (Sem Tenant — Design Intencional)

| Endpoint | Auth | Motivo |
|---------|------|--------|
| `GET /legal/current-versions` | Público | Documentos são globais |
| `POST /privacy-requests` | Público | Qualquer pessoa pode solicitar |
| `GET /admin/privacy-requests` | JWT+ADMIN | Filtrado por tenant do ADMIN |

- `POST /privacy-requests` não expõe dados de outros tenants — apenas cria solicitação.
- `GET /admin/privacy-requests` usa `tenantId` do JWT para filtrar.

---

## 10. Health Checks

| Endpoint | Dados retornados | Risco |
|---------|-----------------|-------|
| `GET /health` | Status up/down | Nenhum dado de tenant |
| `GET /health/live` | uptime | Nenhum |
| `GET /health/ready` | Status de serviços | Nenhum dado de tenant |
| `GET /health/metrics` | Métricas de processo | JWT requerido |
| `GET /internal/status` | Pool DB, RLS, WS count | ADMIN only |

---

## 11. SUPER_ADMIN — Acesso Global

### Por design, SUPER_ADMIN:
- Não pertence a nenhum tenant (`tenantId = null` no JWT)
- Acessa `GET /super-admin/tenants` — lista todos os tenants
- Pode auditar qualquer tenant via `PATCH /admin/privacy-requests/:id/status`
- Bypass explícito no `TenantGuard` e nos logs de diagnóstico

### Proteções:
- SUPER_ADMIN só pode ser criado com `tenantId IS NULL` no banco
- Password setup obrigatório (sem senha padrão em produção)
- Login logado no audit_log com `AuditAction.LOGIN`

---

## 12. Lacunas Identificadas (Baixo Risco, Sem Bloqueio)

| Lacuna | Risco | Mitigação atual | Plano |
|--------|-------|----------------|-------|
| Sem RLS policies no PostgreSQL | Médio | Filtros ORM (Camada 1) | Fase strict (sem data) |
| `SET app.current_tenant_id` só em hybrid | Baixo | Filtros ORM suficientes | Ativar hybrid em staging |
| BullMQ jobs sem verificação de tenant no worker | Baixo | tenantId no payload | Adicionar validação futura |
| Analytics sem rate limit por tenant | Baixo | Auth requerida (ADMIN) | Monitorar |

---

## 13. Recomendações

1. **Manter `TENANT_SECURITY_MODE=legacy`** em produção até staging validar hybrid.
2. **Ativar `TENANT_SECURITY_MODE=hybrid`** em staging para diagnosticar warnings.
3. **Monitorar** `[RLS_RISK] TENANT_CONTEXT_MISSING` — cada warning indica endpoint que não resolve tenant.
4. **Nunca ativar `strict`** sem políticas RLS criadas e testadas.
5. **SUPER_ADMIN password** deve ser rotacionado a cada 90 dias.
