# Support Attachments — Guia Operacional

> Fase 3 — concluída em 2026-05-22

## Variáveis de Ambiente

| Variável | Default | Descrição |
|---|---|---|
| `SUPPORT_ATTACHMENTS_ENABLED` | `false` | Liga/desliga uploads globalmente |
| `SUPPORT_ATTACHMENTS_MAX_FILE_MB` | `10` | Tamanho máximo por arquivo (MB) |
| `SUPPORT_ATTACHMENTS_MAX_FILES_PER_TICKET` | `5` | Máximo de anexos por ticket |
| `SUPPORT_ATTACHMENTS_ALLOWED_MIME_TYPES` | `image/png,image/jpeg,image/webp,application/pdf,text/plain` | MIME types aceitos |

## Estrutura de Storage (GCS)

```
tenants/{tenant_id}/support/{ticket_id}/{uuid}_{sanitized_filename}
```

Exemplos:
```
tenants/abc-123/support/ticket-456/1748700000000_screenshot.png
tenants/abc-123/support/ticket-456/1748700001000_log.pdf
```

**Isolamento**: cada tenant só consegue acessar seus próprios arquivos — o path inclui o `tenant_id` e o backend valida ownership antes de gerar qualquer URL assinada.

## Endpoints

### Tenant
| Método | Path | Descrição |
|---|---|---|
| `POST` | `/support/tickets/:id/attachments` | Upload de arquivo (`multipart/form-data`, campo `file`) |
| `GET` | `/support/tickets/:id/attachments` | Listar anexos ativos do ticket |
| `GET` | `/support/tickets/:id/attachments/:attachId/download` | Gerar URL assinada (15 min) |
| `DELETE` | `/support/tickets/:id/attachments/:attachId` | Soft delete |

### Super Admin
Mesmos endpoints sob `/super-admin/support/tickets/:id/...`

## Segurança

- **MIME validation** — lista de allowlist configurável, verificada no serviço (não confia no `Content-Type` do browser)
- **Extensão bloqueada** — `.exe .bat .sh .cmd .ps1 .js .ts .html .htm .svg .xml .php .py .rb .java .zip .tar .gz .rar .7z`
- **Tamanho** — rejeitado antes do upload ao GCS
- **Limite por ticket** — verificado antes do upload; excesso gera audit `SUPPORT_ATTACHMENT_UPLOAD_BLOCKED`
- **Download seguro** — nunca expõe `storageKey`; retorna apenas URL assinada temporária (15 min)
- **Isolamento multi-tenant** — `tenantId` validado no serviço; SUPER_ADMIN pode acessar qualquer tenant
- **Sanitização de nome** — caracteres não alfanuméricos removidos; prefixo com timestamp para evitar colisão

## Audit Events

| AuditAction | Quando |
|---|---|
| `SUPPORT_ATTACHMENT_UPLOADED` | Upload bem-sucedido |
| `SUPPORT_ATTACHMENT_DELETED` | Soft delete executado |
| `SUPPORT_ATTACHMENT_UPLOAD_BLOCKED` | Limite de arquivos atingido |

## Ciclo de Vida e Retenção

### Ticket fechado (`status = closed`)
- Anexos **permanecem** no banco (status `active`) e no GCS
- Download ainda é possível via URL assinada
- Novos uploads são **bloqueados** no frontend (botão oculto)
- O backend não bloqueia explicitamente (tickets fechados são imutáveis por convenção)

### Tenant soft deleted
- Anexos **permanecem** no banco com `status = active`
- Não são acessíveis ao tenant (o tenant guard bloqueia todas as rotas)
- Super Admin ainda pode listá-los e baixá-los via painel admin
- **Recomendação operacional**: executar `SupportAttachmentService.cleanupByTenant(tenantId)` num job de offboarding (método pendente de implementação)

### Tenant hard deleted
- **Risco atual**: os registros no banco são removidos em cascata (FK `tenant_id`), mas os arquivos **ficam órfãos no GCS**
- **Mitigação necessária** (pendente — ver roadmap): adicionar step no `HardDeleteService` para listar e deletar todos os arquivos do path `tenants/{tenant_id}/support/` antes de remover o tenant
- Workaround manual: `gsutil -m rm -r gs://BUCKET/tenants/{tenant_id}/support/`

### Arquivo no GCS sem registro no banco (GCS orphan)
- Causa: upload concluiu no GCS mas falhou ao persistir no banco → `cleanup()` no serviço tenta `deleteFile(storageKey)` automaticamente
- Se o cleanup também falhar (rede, permissão): o arquivo fica órfão
- **Detecção**: comparar listagem `gs://BUCKET/tenants/*/support/**` com registros ativos do banco mensalmente
- **Limpeza manual**: `gsutil ls gs://BUCKET/tenants/*/support/` → cruzar com query `SELECT storage_key FROM support_attachments WHERE status = 'active'`

### Registro no banco sem arquivo no GCS (DB orphan)
- Causa: arquivo deletado manualmente no GCS Console sem passar pelo soft delete
- Sintoma: `getDownloadUrl` lança `NotFoundException` com mensagem amigável (não vaza info)
- **Detecção**: script periódico que tenta `storage.file(storageKey).exists()` para todos os registros `active`
- **Limpeza**: marcar como `status = 'deleted'` no banco

## Checklist de Deploy

1. Definir `SUPPORT_ATTACHMENTS_ENABLED=true` quando pronto para produção (default `false`)
2. Garantir que a service account do GCS tem permissão `storage.objects.create` e `storage.objects.get` no bucket
3. Para URLs assinadas funcionarem: service account precisa de `iam.serviceAccounts.signBlob` (role `roles/iam.serviceAccountTokenCreator`)
4. Executar migration `1748700000000-CreateSupportAttachments` antes de subir o backend
5. Configurar CORS no bucket GCS para permitir downloads do domínio do frontend (se necessário)

## Roadmap Pendente

- [ ] Job de offboarding: deletar arquivos GCS ao fazer hard delete de tenant
- [ ] Script de reconciliação GCS ↔ banco (órfãos em ambos os sentidos)
- [ ] Expiração automática de anexos de tickets fechados há N dias (policy configurável)
- [ ] Thumbnails de imagens para preview no frontend
