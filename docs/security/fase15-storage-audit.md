# Auditoria de Storage e Arquivos — Fase 15

## Estrutura de armazenamento

```
GCS bucket: {GCS_BUCKET_NAME}
├── tenants/{tenantId}/produtos/{filename}
├── tenants/{tenantId}/eventos/{filename}
├── tenants/{tenantId}/funcionarios/{filename}
├── tenants/{tenantId}/empresas/{filename}
└── global/{module}/{filename}    ← legado, sem tenant
```

`GcsStorageService.listTenantFiles(tenantId)` lista apenas `tenants/{tenantId}/` — nunca outros tenants nem `global/`.

## Detecção de arquivos em uso vs. órfãos

### Fontes consultadas
| Campo | Entidade |
|-------|----------|
| `produtos.urlImagem` | Produto |
| `eventos.urlImagem` | Evento |
| `paginas_evento.url_imagem` | PaginaEvento |
| `funcionarios.foto_url` | Funcionario |

### Pontos cegos (risco documentado)

- **Logo da empresa**: `Empresa` não tem campo de logo. Nenhum upload de logo existe atualmente. Se implementado futuramente, adicionar ao cross-reference.
- **Arquivos em `global/`**: Não detectados pelo `listTenantFiles()`. Aparecem como invisíveis para gestão de mídias. Risco: arquivos legados não gerenciados. Mitigação futura: migrar `global/` para `tenants/` com migration controlada.
- **URLs em campos de texto (HTML/rich text)**: Se `descricao` de um produto contiver uma `<img src="...">` com URL GCS, não será detectada no cross-reference. Risco: falso positivo de órfão para imagens embutidas em texto.

## Validação de deleção

### Fluxo de deleção seguro (verificado)
```
DELETE /tenant/me/media/{mediaId}
  1. Extrai tenantId do JWT (nunca do body)
  2. Decodifica mediaId (base64url → gcsPath)
  3. validateMediaPath: bloqueia ../,  %2e, caminhos sem tenants/{tenantId}/
  4. Constrói publicUrl a partir do gcsPath + bucket do ConfigService
  5. listMedia() — confirma que arquivo existe E inUse=false
  6. GcsStorageService.deleteFile(publicUrl)
  7. AuditLog registrado
```

### Cenários de deleção validados

| Cenário | Resultado |
|---------|-----------|
| Arquivo em uso (produto/evento/página/funcionário) | 403 — bloqueado ✅ |
| Arquivo de outro tenant | 403 — path mismatch ✅ |
| Path traversal `../` | 403 — bloqueado ✅ |
| Path encoded `%2e%2e` | 403 — bloqueado ✅ |
| Arquivo inexistente no GCS | GcsStorageService ignora 404 (warning, sem erro) ✅ |
| GCS indisponível durante deleção | Propaga erro ao cliente ✅ |

## Race conditions

### Deleção concorrente
**Cenário**: Dois admins tentam deletar o mesmo arquivo simultaneamente.
- Primeiro delete: executa `GcsStorageService.deleteFile()` — sucesso
- Segundo delete: `listMedia()` retorna lista atualizada sem o arquivo → **404 NotFoundException**

**Avaliação**: Comportamento correto. Segundo request recebe 404 ao invés de erro de storage. ✅

### Arquivo criado após lista mas antes de delete
**Cenário**: Admin lista mídia → produto é criado com essa URL → admin tenta deletar.
- `listMedia()` é chamado novamente dentro de `deleteMedia()` — confirma `inUse=false`
- Se produto foi criado entre o `listMedia()` do frontend e o `DELETE` do backend, o segundo `listMedia()` dentro de `deleteMedia()` detectará `inUse=true` → **403 Forbidden**

**Avaliação**: Race condition mitigada pelo re-check interno. ✅

## Consistência banco × storage

### Produto deletado mas arquivo mantido no GCS
- Produto removido via endpoint existente: `urlImagem` deixa de existir no banco
- Próxima listagem de mídias marcará o arquivo como `orphan`
- Admin pode removê-lo manualmente
- **Sem inconsistência crítica** — é o behavior esperado de "arquivo órfão"

### Arquivo deletado no GCS mas URL mantida no banco
- Produto/evento mantém `urlImagem` apontando para arquivo inexistente
- Imagem quebrará no frontend (`<img>` 404)
- Fase 15 não permite deletar arquivos em uso — este cenário só ocorre se:
  1. Arquivo foi deletado diretamente no GCS Console (fora do sistema)
  2. Bug em outro módulo
- **Risco aceito**: fora do escopo da Fase 15

## Uploads existentes não afetados

Fase 15 não altera:
- `GcsStorageService.uploadFile()` — inalterado
- Endpoints de upload de produto (`POST /produto/:id/imagem`)
- Endpoints de upload de evento
- Endpoints de upload de funcionário
- URLs públicas existentes

**Sem regressão em uploads** ✅
