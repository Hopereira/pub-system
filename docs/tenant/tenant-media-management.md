# Gestão de Mídias do Tenant

## Objetivo

Permitir que o admin do tenant visualize, inspecione e remova com segurança arquivos de imagem armazenados no Google Cloud Storage, com detecção de arquivos órfãos.

## Endpoints

### Listar mídias

```
GET /tenant/me/media
```

**Resposta:**
```json
[
  {
    "id": "base64url_do_gcs_path",
    "url": "https://storage.googleapis.com/bucket/tenants/{id}/produtos/img.jpg",
    "filename": "1716300000000-produto.jpg",
    "type": "produto",
    "entityId": "uuid-do-produto",
    "entityName": "Cerveja Heineken",
    "inUse": true,
    "canDelete": false,
    "warnings": ["Imagem em uso: produto \"Cerveja Heineken\""]
  },
  {
    "id": "base64url_do_gcs_path_2",
    "url": "https://storage.googleapis.com/bucket/tenants/{id}/produtos/old.jpg",
    "filename": "1716200000000-old.jpg",
    "type": "orphan",
    "entityId": null,
    "entityName": null,
    "inUse": false,
    "canDelete": true,
    "warnings": []
  }
]
```

### Remover mídia órfã

```
DELETE /tenant/me/media/:mediaId
```

- `mediaId` é o `id` retornado pelo `GET /tenant/me/media` (base64url do path GCS)
- **Somente** mídias com `inUse=false` podem ser removidas

## Lógica de Detecção de Órfãos

1. Listar todos os arquivos em `tenants/{tenantId}/` via `GcsStorageService.listTenantFiles(tenantId)`
2. Consultar banco de dados para URLs registradas:
   - `produtos.urlImagem`
   - `eventos.urlImagem`
   - `paginas_evento.url_imagem`
   - `funcionarios.foto_url`
3. Cruzar: arquivo GCS sem correspondência no banco → `orphan`

## Tipos de Mídia

| `type` | Campo no banco | Entidade |
|--------|----------------|----------|
| `produto` | `produtos.urlImagem` | Produto |
| `evento` | `eventos.urlImagem` | Evento |
| `pagina` | `paginas_evento.url_imagem` | PaginaEvento |
| `funcionario` | `funcionarios.foto_url` | Funcionario |
| `orphan` | — | Arquivo sem referência |
| `unknown` | — | Arquivo não classificado |

## Segurança na Deleção

### Validações aplicadas

1. **Pertencimento ao tenant:** path GCS deve iniciar com `tenants/{tenantId}/`
2. **Path traversal:** bloqueio de `../`, `%2e%2e`, caminhos absolutos
3. **Em uso:** `inUse=true` bloqueia deleção com mensagem explicativa
4. **Path livre do frontend:** nunca aceito — frontend envia apenas `mediaId` (opaco)
5. **Auditoria:** toda deleção registrada em `audit_logs`

### Fluxo seguro

```
Frontend
  → DELETE /tenant/me/media/{mediaId}
  → Controller: extrai tenantId do JWT
  → Service: decodifica mediaId (base64url → gcsPath)
  → Service: valida prefixo tenants/{tenantId}/
  → Service: valida path traversal
  → Service: consulta listMedia() para confirmar inUse=false
  → GcsStorageService.deleteFile(publicUrl)
  → AuditLog registrado
```

## Frontend

Página: `/dashboard/admin/configuracoes/midias`

- Grid de previews de imagens
- Badge "Em uso" (cinza) / "Órfã" (vermelho)
- Filtros: Todos / Órfãos / Em uso
- Alerta quando há órfãos detectados
- AlertDialog de confirmação antes de remover
- Botão bloqueado para imagens em uso

## Não permitido

- Deletar imagem em uso
- Upload via esta página (usar fluxos existentes de produto/evento/funcionário)
- Editar path manualmente
- Deleção em massa
- Deleção automática agendada
- Acesso a arquivos de outros tenants
