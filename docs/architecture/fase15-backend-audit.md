# Auditoria Backend — Fase 15

## Módulos/arquivos criados ou modificados

| Arquivo | Tipo | Status |
|---------|------|--------|
| `empresa/dto/update-slug.dto.ts` | Criado | ✅ |
| `empresa/empresa.service.ts` | Modificado (+getSlug, +updateSlug) | ✅ |
| `empresa/empresa.controller.ts` | Modificado (route order fix) | ✅ |
| `tenant-settings/tenant-settings.service.ts` | Criado | ✅ |
| `tenant-settings/tenant-settings.controller.ts` | Criado | ✅ |
| `tenant-settings/tenant-settings.module.ts` | Criado | ✅ |
| `app.module.ts` | Modificado (+TenantSettingsModule) | ✅ |

## Guards e autenticação

| Endpoint | JwtAuthGuard | RolesGuard | Roles |
|----------|-------------|------------|-------|
| `GET /empresa/slug` | ✅ | ✅ | ADMIN |
| `PATCH /empresa/slug` | ✅ | ✅ | ADMIN |
| `GET /tenant/me/export` | ✅ | ✅ | ADMIN |
| `GET /tenant/me/media` | ✅ | ✅ | ADMIN |
| `DELETE /tenant/me/media/:id` | ✅ | ✅ | ADMIN |

Todos os endpoints têm `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(Cargo.ADMIN)`. ✅

## DTOs e validação

### UpdateSlugDto
- `@IsString()`, `@MinLength(3)`, `@MaxLength(100)`, `@Matches(regex)` ✅
- `ValidationPipe` global aplicado — DTO validado automaticamente ✅
- RESERVED_SLUGS verificado no service após normalização ✅

### ExportType
- Definido como `type = 'empresa' | 'cardapio' | 'operacional' | 'all'`
- Sem validação formal no DTO (é query param opcional)
- Default `'all'` aplicado no controller: `type ?? 'all'`
- **Risco**: `type=invalid_value` seria aceito e resultaria em apenas `{ exportedAt, tenantId, type }` sem dados — comportamento aceitável, não é erro de segurança

## Queries — filtro de tenant

Todas as queries em `TenantSettingsService` usam `{ where: { tenantId } as any }` com o `tenantId` extraído do JWT. O `as any` é necessário pela tipagem estrita do TypeORM com herança, não é bypass de segurança.

**Verificação**: Nenhuma query usa `find()` sem condição de tenant. ✅

## N+1 queries

### listMedia
```
1x GCS API call (listTenantFiles)
1x DB: produtos.find()
1x DB: eventos.find()
1x DB: paginasEvento.find()
1x DB: funcionarios.find()
Total: 5 queries em Promise.all (paralelo)
```
**Sem N+1** ✅

### deleteMedia
```
1x GCS API call (listTenantFiles via listMedia)
4x DB queries (via listMedia)
1x GCS API call (deleteFile)
Total: 6 operações
```
**Aceitável** — deleteMedia re-executa listMedia para validação de segurança.

## Logs e observabilidade

| Ação | Logger | AuditLog |
|------|--------|----------|
| Export executado | ✅ `this.logger.log(...)` | ✅ `AuditAction.EXPORT` |
| Mídia deletada | ✅ `this.logger.log(...)` | ✅ `AuditAction.DELETE` |
| Slug atualizado | ✅ `this.logger.log(...)` | ❌ Não auditado |
| Slug consultado | ❌ (read-only, normal) | ❌ (aceitável) |

**Recomendação**: Adicionar `AuditAction.UPDATE` quando slug é alterado, para rastreabilidade.

## Exceções e status HTTP

| Situação | Exception | HTTP Status |
|----------|-----------|-------------|
| Empresa não encontrada (getSlug) | NotFoundException | 404 |
| Slug reservado | BadRequestException | 400 |
| Slug em uso | ConflictException | 409 |
| mediaId inválido | BadRequestException | 400 |
| Mídia em uso | ForbiddenException | 403 |
| Mídia de outro tenant | ForbiddenException | 403 |
| Mídia não encontrada | NotFoundException | 404 |
| tenantId null (SUPER_ADMIN) | ForbiddenException | 403 |
| Erro genérico | Propaga para filtro global | 500 |

Exceções não expõem stack trace ao cliente (NestJS default: apenas `message` no JSON). ✅

## Endponits públicos acidentais

- `TenantSettingsController` — prefixo `tenant/me`, todos com guards ✅
- `EmpresaController` novos métodos — todos com guards de classe ✅
- Nenhum endpoint público acidental criado ✅

## Bugs corrigidos durante auditoria

### BUG 1 — Route ordering em EmpresaController
**Problema**: `@Patch(':id')` declarado antes de `@Patch('slug')`.
**Risco**: Ambiguidade de rota — NestJS pode rotear `/empresa/slug` para `update()` em vez de `updateSlug()`, causando erro de ParseUUIDPipe.
**Correção**: Movidos `@Get('slug')` e `@Patch('slug')` para antes de `@Patch(':id')`.

### BUG 2 — getBucketName() usando process.env
**Problema**: `private getBucketName()` usava `process.env.GCS_BUCKET_NAME` diretamente.
**Risco**: Se `ConfigModule` não tiver carregado `.env` em `process.env` (ex: variáveis injetadas via secrets manager), o valor seria `undefined`.
**Correção**: Substituído por `this.configService.get<string>('GCS_BUCKET_NAME', '')`.

### BUG 3 — SUPER_ADMIN com tenantId null
**Problema**: Controller não validava `tenantId` nulo antes de chamar service.
**Risco**: SUPER_ADMIN chamando endpoint de tenant com `tenantId=null` causaria queries com `WHERE tenant_id IS NULL` (retornando dados incorretos ou vazios).
**Correção**: Guard explícito `if (!tenantId) throw new ForbiddenException(...)` em todos os métodos do controller.
