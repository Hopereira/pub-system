# Plano de Storage — Arquivos Órfãos e Isolamento por Tenant

## Estado Atual

### Provider
- **Google Cloud Storage (GCS)** via `@google-cloud/storage`
- Bucket único configurado em `GCS_BUCKET_NAME`

### Estrutura de Paths (já implementada)

```
tenants/{tenant_id}/produtos/{filename}
tenants/{tenant_id}/eventos/{filename}
tenants/{tenant_id}/funcionarios/{filename}
tenants/{tenant_id}/empresas/{filename}
global/{module}/{filename}          ← fallback sem tenant (legado)
```

### Isolamento por Tenant

✅ **Totalmente implementado** — `GcsStorageService` separa por tenant via `buildTenantPath()`:
- `uploadFile(file, module, tenantId?)` — usa tenantId do contexto ou parâmetro
- `listTenantFiles(tenantId)` — lista apenas arquivos do tenant informado
- `deleteAllTenantFiles(tenantId)` — exclui tudo de um tenant (LGPD)
- `getTenantStorageUsage(tenantId)` — retorna uso em bytes por tenant

### Campos de Mídia no Banco

| Tabela | Campo | Módulo GCS |
|--------|-------|------------|
| `produtos` | `urlImagem` | `produtos` |
| `eventos` | `urlImagem` | `eventos` |
| `paginas_evento` | `url_imagem` | `eventos` |
| `funcionarios` | `foto_url` | `funcionarios` |

## Riscos Identificados

### 1. Arquivos de Uploads Anteriores sem `tenants/`

Se uploads foram feitos antes da implementação do isolamento por tenant, o path pode estar em `global/` ou raiz do bucket, sem prefixo `tenants/{tenantId}/`.

**Risco:** Esses arquivos não seriam detectados pelo `listTenantFiles()` e não aparecem na gestão de mídias.

**Mitigação:** Verificar bucket manualmente no GCS Console. Futuramente, migrar para path com tenant.

### 2. Exclusão Acidental em Massa

`deleteAllTenantFiles()` é uma operação irreversível. Deve ser chamada apenas em contexto de LGPD/exclusão de conta, nunca pela interface de mídias.

**Mitigação:** Método não exposto via API pública. Apenas disponível internamente.

### 3. Bucket Público vs. Privado

Se o bucket GCS tem política de acesso público, qualquer pessoa com a URL pode ver a imagem.

**Mitigação:** Para imagens sensíveis, configurar bucket privado com Signed URLs.

### 4. Custos de Storage

Arquivos órfãos acumulam custo de armazenamento sem propósito.

**Mitigação:** Interface de gestão de mídias permite remoção manual de órfãos.

## Detecção de Arquivos Órfãos

### Algoritmo atual (Fase 15)

```
1. GCS: listTenantFiles(tenantId) → lista de URLs
2. DB: SELECT urlImagem FROM produtos WHERE tenant_id = X
       + SELECT urlImagem FROM eventos WHERE tenant_id = X
       + SELECT url_imagem FROM paginas_evento WHERE tenant_id = X
       + SELECT foto_url FROM funcionarios WHERE tenant_id = X
3. Cross-reference: URL em GCS mas não no DB → orphan
```

### Limitações

- Não detecta arquivos em `global/` (legado)
- Não inclui campos de texto com URLs embutidas (ex: HTML em `descricao`)
- Sem auditoria histórica de uploads deletados

## Plano Futuro

### Fase 1 (atual) ✅
- Detecção manual de órfãos via `GET /tenant/me/media`
- Remoção manual com confirmação
- Auditoria de deleções

### Fase 2 (próxima iteração)
- Relatório de uso de storage por tenant (`getTenantStorageUsage`)
- Alerta quando tenant ultrapassa limite do plano
- Página de storage com gráfico de uso

### Fase 3 (longo prazo)
- Migrar arquivos em `global/` para `tenants/{id}/`
- Lifecycle policy no GCS para arquivos não acessados há N dias
- CDN com cache invalidation para troca de imagens
- Signed URLs para acesso controlado

## Comandos Úteis (GCS CLI)

```bash
# Listar arquivos de um tenant
gsutil ls gs://BUCKET_NAME/tenants/TENANT_ID/

# Calcular uso de storage
gsutil du -sh gs://BUCKET_NAME/tenants/TENANT_ID/

# Remover arquivo específico
gsutil rm gs://BUCKET_NAME/tenants/TENANT_ID/produtos/filename.jpg

# Listar arquivos globais (legado sem tenant)
gsutil ls gs://BUCKET_NAME/global/
```

## Regras de Não Fazer Agora

- ❌ Não migrar arquivos existentes de `global/` para `tenants/`
- ❌ Não trocar provider de storage
- ❌ Não compactar imagens em massa
- ❌ Não implementar deleção automática agendada
- ❌ Não criar CDN paralelo
