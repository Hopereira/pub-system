# Auditoria — Configurações do Tenant, Slug, Backup e Mídias

**Data:** 2026-05-10  
**Fase:** 15 — Configurações do Tenant  
**Status:** ✅ AUDITORIA CONCLUÍDA — sem alterações aplicadas

---

## 1. Páginas Frontend Existentes

| Rota | Arquivo | Roles | Status |
|------|---------|-------|--------|
| `/dashboard/admin/empresa` | `(protected)/dashboard/admin/empresa/page.tsx` | ADMIN | ✅ Existe, reaproveitável |
| `/dashboard/admin/cardapio` | `(protected)/dashboard/admin/cardapio/page.tsx` | ADMIN | ✅ Existe |
| `/dashboard/admin/agenda-eventos` | `(protected)/dashboard/admin/agenda-eventos/...` | ADMIN | ✅ Existe |
| `/dashboard/admin/paginas-evento` | `(protected)/dashboard/admin/paginas-evento/...` | ADMIN | ✅ Existe |
| `/dashboard/admin/funcionarios` | `(protected)/dashboard/admin/funcionarios/...` | ADMIN | ✅ Existe |
| `/dashboard/admin/ambientes` | `(protected)/dashboard/admin/ambientes/...` | ADMIN | ✅ Existe |
| `/dashboard/admin/mesas` | `(protected)/dashboard/admin/mesas/...` | ADMIN | ✅ Existe |
| `/dashboard/configuracoes/plano` | já existe no sidebar | ADMIN | ✅ Existe |
| `/dashboard/admin/configuracoes/slug` | — | ADMIN | 🆕 Criar |
| `/dashboard/admin/configuracoes/backup` | — | ADMIN | 🆕 Criar |
| `/dashboard/admin/configuracoes/midias` | — | ADMIN | 🆕 Criar |

---

## 2. Entidades com Campos de Mídia

| Entidade | Tabela | Campo | Tipo | Módulo GCS | Observação |
|----------|--------|-------|------|------------|------------|
| `Produto` | `produtos` | `urlImagem` | `varchar(512)` | `produtos` | URL pública GCS |
| `Evento` | `eventos` | `urlImagem` | `varchar` | `eventos` | URL pública GCS |
| `PaginaEvento` | `paginas_evento` | `urlImagem` | `text` | `eventos` (presumido) | URL pública GCS |
| `Tenant` | `tenants` | `config.logoUrl` | `jsonb` | `empresas` | JSONB — não é coluna direta |
| `Empresa` | `empresas` | ❌ sem campo de imagem | — | — | **Empresa não tem logo no banco!** |
| `Funcionario` | `funcionarios` | verificar | — | `funcionarios` | Controller tem upload de foto |

> **⚠️ Risco identificado:** A entidade `Empresa` não tem coluna `logo`/`urlImagem`. O logo do tenant fica em `tenants.config.logoUrl` (JSONB). Não criar campo novo — reaproveitar o que existe.

---

## 3. Endpoints Backend Existentes

### Empresa
| Endpoint | Método | Roles | Descrição |
|----------|--------|-------|-----------|
| `/empresa` | GET | ADMIN | Retorna empresa do tenant (inclui `slug`) |
| `/empresa` | POST | ADMIN | Cria empresa |
| `/empresa/:id` | PATCH | ADMIN | Atualiza empresa (inclui `slug`) |

> **Nota:** Empresa já tem campo `slug` (único, indexado). Não há endpoint dedicado para slug — o PATCH /empresa/:id já serve.

### Produto (upload)
| Endpoint | Método | Roles | Descrição |
|----------|--------|-------|-----------|
| `/produtos` | POST | ADMIN,GERENTE | Cria produto (multipart com imagem) |
| `/produtos/:id` | PATCH | ADMIN,GERENTE | Atualiza produto |
| `/produtos/:id/upload` | PATCH | ADMIN | Upload de imagem do produto → GCS |

### Evento (upload)
| Endpoint | Método | Roles | Descrição |
|----------|--------|-------|-----------|
| `/eventos/:id/upload` | PATCH | ADMIN | Upload de imagem do evento → GCS |

### Funcionário (upload)
| Endpoint | Método | Roles | Descrição |
|----------|--------|-------|-----------|
| `/funcionarios/:id/foto` | PATCH (inferred) | ADMIN | Upload foto de perfil |

### Endpoints a criar (Fase 15)
| Endpoint | Método | Roles | Descrição |
|----------|--------|-------|-----------|
| `/empresa/slug` | GET | ADMIN | Retorna slug + URL atual |
| `/empresa/slug` | PATCH | ADMIN | Atualiza slug com validação |
| `/tenant/me/export` | GET | ADMIN | Exporta dados do tenant (JSON) |
| `/tenant/me/media` | GET | ADMIN | Lista todas as mídias do tenant |
| `/tenant/me/media/:mediaId` | DELETE | ADMIN | Remove mídia órfã (inUse=false apenas) |

---

## 4. Storage — GCS

### Arquitetura atual
- **Provider:** Google Cloud Storage (GCS)
- **Serviço:** `backend/src/shared/storage/gcs-storage.service.ts`
- **Isolamento:** ✅ **Já separado por tenant** via path `tenants/{tenantId}/{module}/`
- **Módulos:** `produtos`, `eventos`, `funcionarios`, `empresas`, `geral`
- **URL pública:** `https://storage.googleapis.com/{GCS_BUCKET_NAME}/tenants/{tenantId}/{module}/{filename}`
- **Filename:** `{timestamp}-{sanitized_original_name}`
- **Upload legado:** path `global/{module}/{filename}` (sem tenant — arquivos antigos podem existir aqui)

### Métodos já disponíveis no GcsStorageService
| Método | Uso |
|--------|-----|
| `uploadFile(file, module, tenantId?)` | Upload com isolamento |
| `uploadFileLegacy(file, folderPath)` | Upload antigo (deprecated) |
| `deleteFile(publicUrl)` | Delete por URL |
| `listTenantFiles(tenantId, module?)` | **✅ Pronto para usar na gestão de mídias** |
| `deleteAllTenantFiles(tenantId)` | LGPD — não expor ao tenant admin |
| `getTenantStorageUsage(tenantId)` | **✅ Pronto para usar no backup/mídias** |

### Riscos de storage
| Risco | Severidade | Detalhes |
|-------|-----------|---------|
| Arquivos sem tenant no path | P2 | `uploadFileLegacy` não usa tenant path — arquivos legados em `global/` |
| Logo da empresa não em GCS | P2 | `config.logoUrl` no Tenant é JSONB — pode ser URL externa |
| Orphans potenciais | P2 | Se produto/evento deletado sem chamar `deleteFile`, URL fica no GCS |
| Path traversal | P1 | Garantir que DELETE valida URL contra bucket/tenant prefix |

---

## 5. Sidebar Atual

O sidebar é um array flat em `Sidebar.tsx` — **não suporta submenu nativo**.  
Itens existentes relevantes:
- `/dashboard/admin/empresa` — label "Empresa"
- `/dashboard/configuracoes/plano` — label "Meu Plano"

**Ação:** Adicionar 3 novos itens flat sob grupo "Configurações":

```typescript
{ href: '/dashboard/admin/configuracoes/slug', label: 'Slug e URL Pública', icon: Link2, roles: ['ADMIN'] },
{ href: '/dashboard/admin/configuracoes/backup', label: 'Backup / Exportação', icon: Download, roles: ['ADMIN'] },
{ href: '/dashboard/admin/configuracoes/midias', label: 'Mídias e Fotos', icon: Image, roles: ['ADMIN'] },
```

---

## 6. O que será reaproveitado

| Item | Fonte | Reúso |
|------|-------|-------|
| `GcsStorageService.listTenantFiles()` | `gcs-storage.service.ts` | Listar mídias por tenant |
| `GcsStorageService.deleteFile()` | `gcs-storage.service.ts` | Deletar mídia órfã |
| `GcsStorageService.getTenantStorageUsage()` | `gcs-storage.service.ts` | Exibir uso no painel |
| `PATCH /empresa/:id` | `empresa.controller.ts` | Atualizar slug (via campo slug) |
| `GET /empresa` | `empresa.controller.ts` | Leitura de slug atual |
| Módulo `audit` existente | `modulos/audit/` | Registrar audit log de exportações e deletes |
| `TenantContextService` | `common/tenant/` | Isolar todas as operações por tenant |
| `RolesGuard + @Roles(ADMIN)` | existente | Proteção de endpoints |

---

## 7. O que precisa ser criado

| Item | Tipo | Prioridade |
|------|------|------------|
| `GET /empresa/slug` + `PATCH /empresa/slug` | Backend endpoint | Alta |
| `GET /tenant/me/export` | Backend endpoint | Alta |
| `GET /tenant/me/media` | Backend endpoint | Alta |
| `DELETE /tenant/me/media/:mediaId` | Backend endpoint | Alta |
| Módulo `tenant-settings` no backend | NestJS module/controller | Alta |
| `/dashboard/admin/configuracoes/slug` | Frontend page | Alta |
| `/dashboard/admin/configuracoes/backup` | Frontend page | Alta |
| `/dashboard/admin/configuracoes/midias` | Frontend page | Alta |
| Sidebar items (3 links) | Frontend | Alta |
| `docs/tenant/storage-orphans-plan.md` | Documentação | Média |
| `docs/tenant/configuracoes-tenant.md` | Documentação | Média |
| `docs/tenant/tenant-export.md` | Documentação | Média |
| `docs/tenant/tenant-media-management.md` | Documentação | Média |

---

## 8. Restrições absolutas desta fase

- ❌ Não alterar schema do banco de dados
- ❌ Não criar migrations
- ❌ Não implementar restore/importação
- ❌ Não criar novo storage provider
- ❌ Não mover arquivos existentes no GCS
- ❌ Não expor `deleteAllTenantFiles` ao tenant admin
- ❌ Não deletar automaticamente arquivos (somente manual + confirmação)
- ❌ Não permitir acesso cross-tenant
- ❌ Não deletar arquivo com `inUse=true`
