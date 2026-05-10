# Auditoria de Segurança Multi-Tenant — Fase 15

## Endpoints auditados

| Endpoint | Guard | Isolamento por tenant | Status |
|----------|-------|-----------------------|--------|
| `GET /empresa/slug` | JWT + ADMIN | BaseTenantRepository (context) | ✅ |
| `PATCH /empresa/slug` | JWT + ADMIN | BaseTenantRepository (context) | ✅ |
| `GET /tenant/me/export` | JWT + ADMIN | `tenantId` do JWT + guard null | ✅ |
| `GET /tenant/me/media` | JWT + ADMIN | `tenantId` do JWT + guard null | ✅ |
| `DELETE /tenant/me/media/:id` | JWT + ADMIN | `tenantId` do JWT + validateMediaPath | ✅ |

## Fonte do tenantId

- **Slug endpoints**: `BaseTenantRepository.getTenantId()` — extrai do TenantContextService, request.tenant, request.user.tenantId (em ordem de prioridade).
- **TenantSettings endpoints**: `req.user?.tenantId` direto do payload JWT. Nunca aceita `tenantId` do body/query/header.

## SUPER_ADMIN bypass — análise

`RolesGuard` permite SUPER_ADMIN passar por qualquer `@Roles()`. Este é comportamento **pré-existente** em todo o sistema.

### TenantSettings endpoints

Após fix da Fase 15 (auditoria), todos os 3 métodos do controller verificam:
```typescript
if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
```

SUPER_ADMIN tem `tenantId = null` no JWT (jwt.strategy.ts:47). Logo, ao chamar esses endpoints, recebe **403 Forbidden** imediatamente. **Não há vazamento de dados.**

### Slug endpoints (EmpresaController)

SUPER_ADMIN pode chamar `GET/PATCH /empresa/slug`. `BaseTenantRepository` detecta SUPER_ADMIN e **retorna null** como tenantId, removendo o filtro. Isso é comportamento de TODOS os endpoints de EmpresaController — pré-existente, não introduzido na Fase 15.

**Risco real**: SUPER_ADMIN chamando `PATCH /empresa/slug` poderia alterar o slug da primeira empresa no banco sem saber qual é. **Severidade: baixa** (SUPER_ADMIN tem acesso por design; tem endpoints próprios; não há razão de negócio para usar o endpoint do tenant).

**Mitigação futura**: Adicionar verificação explícita de tenantId em EmpresaController para rejeitar chamadas sem contexto de tenant.

## Testes de isolamento validados (análise estática)

### Tenant A tentando acessar mídia do Tenant B

1. Tenant A obtém `mediaId` de alguma forma (ex: força bruta ou conhece o path GCS do Tenant B)
2. Chama `DELETE /tenant/me/media/{mediaId}`
3. Controller extrai `tenantId = TenantA` do JWT
4. Service decodifica `mediaId → gcsPath`
5. `validateMediaPath(gcsPath, TenantA)` verifica: `gcsPath.startsWith('tenants/TenantA/')` → **FALSO** para arquivo do Tenant B
6. **Resultado: 403 ForbiddenException** ✅

### Tenant A exportando dados do Tenant B

1. Tenant A chama `GET /tenant/me/export`
2. Controller extrai `tenantId = TenantA` do JWT
3. Service faz `find({ where: { tenantId: TenantA } })` em todas as entidades
4. **Resultado: apenas dados do Tenant A** ✅

### Manipulação de query param `?tenantId=other`

Nenhum endpoint da Fase 15 aceita `tenantId` como query parameter. O `tenantId` é extraído exclusivamente do payload JWT. **Sem vetor de ataque** ✅

### Path traversal em mediaId

`validateMediaPath` bloqueia:
- `..` em qualquer posição do path
- `%2e` (URL encoded dot)
- `%2E` (uppercase URL encoded dot)
- Qualquer path que não inicie com `tenants/{tenantId}/`

**Sem vetor de path traversal** ✅

## IDOR (Insecure Direct Object Reference)

`mediaId` é `base64url(gcsPath)` — não é um UUID de banco. O único dado que contém é o path GCS. A validação em `validateMediaPath` garante que esse path pertença ao tenant autenticado antes de qualquer operação.

**Sem IDOR** ✅

## Recomendações futuras

1. Adicionar verificação de `tenantId` nos métodos `getSlug()` e `updateSlug()` do EmpresaService para rejeitar chamadas sem contexto de tenant (fix para o bypass de SUPER_ADMIN nos slug endpoints).
2. Considerar `@Throttle` específico nos endpoints de exportação além do throttle global.
