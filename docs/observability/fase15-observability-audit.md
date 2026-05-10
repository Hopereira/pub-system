# Auditoria de Observabilidade — Fase 15

## Logs gerados

### TenantSettingsService

| Ação | Nível | Mensagem |
|------|-------|----------|
| Export executado | LOG | `📦 Exportação tipo="X" para tenant {id}` |
| Mídia deletada | LOG | `🗑️ Mídia órfã removida: {gcsPath} (tenant {id})` |

### EmpresaService

| Ação | Nível | Mensagem |
|------|-------|----------|
| Slug atualizado | LOG | `🔗 Slug atualizado: {slug} (empresa {id})` |

## Audit Logs (banco de dados)

| Ação | AuditAction | entityName | Inclui tenantId |
|------|-------------|------------|-----------------|
| Export | `EXPORT` | `TenantExport` | ✅ |
| Delete mídia | `DELETE` | `TenantMedia` | ✅ |
| Alterar slug | ❌ Não registrado | — | — |

**Recomendação**: Adicionar `AuditAction.UPDATE` para alteração de slug.

## Dados sensíveis em logs

### Verificação de log poisoning

| Item | Está em logs? | Status |
|------|---------------|--------|
| JWT/token | ❌ | ✅ Seguro |
| Senhas | ❌ | ✅ Seguro |
| CPF | ❌ (entidade Funcionario não tem CPF) | ✅ Seguro |
| Path GCS completo em delete | ✅ `gcsPath` aparece em LOG | ⚠️ Ver abaixo |
| tenantId em LOG | ✅ | Aceitável (interno) |
| email em audit log | ✅ `funcionarioEmail` no AuditService | Aceitável (audit trail) |

### gcsPath em logs de deleção

O path GCS (`tenants/{tenantId}/produtos/{filename}`) aparece no log de deleção. Este dado não é sensível do ponto de vista de negócio (é apenas um path de arquivo), mas expõe a estrutura interna do bucket.

**Avaliação**: Aceitável para logs internos de servidor. Esses logs não são expostos ao cliente (resposta retorna apenas `message: 'Mídia removida com sucesso.'`). ✅

## Stack trace exposto ao frontend

NestJS por padrão retorna apenas `{ statusCode, message }` nas respostas de erro. Stack trace não é enviado ao frontend em produção (`NODE_ENV=production` desativa `ExceptionFilter` verboso). ✅

## Dados internos em responses

Responses da Fase 15:
- `GET /empresa/slug` → `{ slug, publicUrl }` — sem dados internos ✅
- `PATCH /empresa/slug` → `{ slug, publicUrl }` — sem dados internos ✅
- `GET /tenant/me/export` → dados do tenant filtrados (sem senha/token) ✅
- `GET /tenant/me/media` → lista de MediaItem — sem paths internos sensíveis, apenas URL pública ✅
- `DELETE /tenant/me/media/:id` → `{ message: 'Mídia removida com sucesso.' }` ✅

## Sentry integration

O `SentryModule` já configurado captura exceções 5xx. Exceções 4xx (incluindo 403/404 dos novos endpoints) são filtradas por design (não são erros inesperados). ✅

## Mascaramento de email/CPF em logs de audit

O `AuditService` não mascara email automaticamente. O email do funcionário aparece no campo `funcionarioEmail` do log. Para os endpoints da Fase 15, o `AuditService.log()` é chamado sem `funcionario` ou `funcionarioEmail`:
```typescript
await this.auditService.log({
  action: AuditAction.EXPORT,
  entityName: 'TenantExport',
  tenantId,
  description: `...`,
}).catch(() => {});
```

Logo, `funcionarioEmail` fica `undefined` no audit log de export/delete. **Sem mascaramento necessário** ✅
