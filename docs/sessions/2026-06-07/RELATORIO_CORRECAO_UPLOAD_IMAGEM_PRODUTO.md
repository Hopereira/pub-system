# Relatório de Correção — Upload de Imagem de Produto

**Data:** 2026-06-07/08  
**Sessão:** Auditoria e correção completa do fluxo de upload de imagens  
**Status:** ✅ Concluído

---

## 1. Causa Raiz Confirmada

### Bug Principal — Header `Content-Type` manual em todos os serviços de upload

Todos os serviços de upload do frontend definiam manualmente:

```typescript
headers: { 'Content-Type': 'multipart/form-data' }
```

**Por que isso quebra o upload:** Quando o browser ou Axios geram um `FormData`, eles incluem automaticamente o `boundary` no `Content-Type`:

```
Content-Type: multipart/form-data; boundary=----WebKitFormBoundary7MA4YWxkTrZu0gW
```

Ao sobrescrever o header manualmente, o `boundary` é removido. O backend (Multer/NestJS) recebe o corpo sem conseguir identificar os limites dos campos — interpreta tudo como texto corrompido e lança erro `500`.

### Método HTTP do erro

O `API 500` era gerado em **`POST /produtos`** (criação) e **`PATCH /produtos/:id`** (atualização) — qualquer operação que enviasse uma imagem. Operações sem imagem funcionavam normalmente.

---

## 2. Bugs Secundários Corrigidos

### 2.1 — `reject(string)` em vez de `reject(new Error(...))` no `GcsStorageService`

`uploadFile` e `uploadFileLegacy` rejeitavam com `string` em vez de `Error`. Isso causava `err?.message` como `undefined` nos handlers upstream, dificultando diagnóstico.

### 2.2 — Ordem insegura em `update()` no `ProdutoService`

**Antes:** Deletava imagem antiga → fazia upload nova. Se o upload falhava, a imagem antiga já tinha sido removida.

**Depois:** Faz upload da nova imagem primeiro. Só após `save()` com sucesso tenta deletar a antiga (fire-and-forget, falha é apenas warning).

### 2.3 — Ordem insegura em `remove()` no `ProdutoService`

**Antes:** Deletava imagem do GCS → marcava `ativo=false`. Se o `save()` falhava, o produto continuava ativo mas a imagem já estava deletada.

**Depois:** Marca `ativo=false` e salva primeiro. Só depois tenta deletar a imagem (fire-and-forget).

---

## 3. Arquivos Alterados

### Frontend

| Arquivo | Mudança |
|---|---|
| `frontend/src/services/produtoService.ts` | Removido `headers: { 'Content-Type': 'multipart/form-data' }` em `createProduto` e `updateProduto` |
| `frontend/src/services/funcionarioService.ts` | Idem em `uploadFotoPropria` e `uploadFotoFuncionario` |
| `frontend/src/services/eventoService.ts` | Idem em `uploadEventoImagem` |
| `frontend/src/services/paginaEventoService.ts` | Idem em `uploadPaginaEventoMedia` |
| `frontend/src/services/supportService.ts` | Idem em `uploadAttachment` |
| `frontend/src/services/superAdminSupportService.ts` | Idem em `uploadAttachment` |
| `frontend/src/app/api/proxy/[...path]/route.ts` | Log seguro no catch diferenciando timeout de erro real |
| `frontend/src/services/__tests__/produtoService.test.ts` | Testes atualizados para refletir ausência de header manual e parâmetro `limit: 100` |

### Backend

| Arquivo | Mudança |
|---|---|
| `backend/src/modulos/produto/produto.service.ts` | Ordem segura em `update()` e `remove()`; deleteFile agora fire-and-forget |
| `backend/src/modulos/produto/produto.service.spec.ts` | Testes atualizados para nova ordem; adicionado teste `update() não deleta imagem antiga se upload falhar` |
| `backend/src/shared/storage/gcs-storage.service.ts` | `reject(string)` → `reject(new Error(...))` em `uploadFile` e `uploadFileLegacy` |
| `scripts/deploy-blue-green.sh` | `GCS_CREDENTIALS_HOST_PATH` unificado com fallback; validação obrigatória do arquivo antes do `docker run` |

---

## 4. Proteções Mantidas

- ✅ Tenant isolation: `uploadFile(file, 'produtos', tenantId)` — sem alteração
- ✅ `GCS_BUCKET_NAME` / `GOOGLE_APPLICATION_CREDENTIALS` — sem alteração
- ✅ BFF proxy: `content-type` com boundary preservado — sem alteração
- ✅ Feature flags de hard delete — sem alteração
- ✅ Guards JWT/Roles em `ProdutoController` — sem alteração
- ✅ Limite 5 MB validado em `MaxFileSizeValidator` — sem alteração
- ✅ Tipos de arquivo `jpg/jpeg/png/webp` validados — sem alteração

---

## 5. Divergência de Infra Corrigida ✅

**Risco corrigido:** O caminho do `gcs-credentials.json` estava divergente:

| Arquivo | Antes | Depois |
|---|---|---|
| `docker-compose.micro.yml` | `${GCS_CREDENTIALS_HOST_PATH}:/app/...` | sem alteração |
| `scripts/deploy-blue-green.sh` | `${HOME}/pub-system/gcs-credentials.json` (hardcoded) | `${GCS_CREDENTIALS_HOST_PATH:-${HOME}/pub-system/gcs-credentials.json}` |

**O que foi feito em `deploy-blue-green.sh`:**

1. **Variável unificada** na linha 39: `GCS_CREDENTIALS_HOST_PATH` com fallback para o path atual — compatibilidade total com deploys existentes sem exigir mudança de configuração na VM.

2. **Validação obrigatória pré-deploy** (antes do `docker run`):
   - Aborta com `exit 1` se o arquivo não existe
   - Aborta com `exit 1` se o arquivo tem menos de 100 bytes (vazio ou corrompido)
   - Loga o path e o tamanho confirmado sem exibir o conteúdo
   - Mensagem de erro clara com instrução de correção

**Comportamento em produção atual:** Como o path hardcoded anterior era `${HOME}/pub-system/gcs-credentials.json` e o fallback da nova variável é o mesmo, nenhuma mudança de configuração é necessária na VM para o próximo deploy. Se quiser usar um path diferente, basta exportar `GCS_CREDENTIALS_HOST_PATH` antes de rodar o script (ou no `.env` do CI).

---

## 6. Validação

### Backend
```
Test Suites: 68 passed, 68 total
Tests: 1179 passed, 1179 total
```

### Frontend
```
npx tsc --noEmit -p tsconfig.json → zero erros em src/
```

---

## 7. Riscos Residuais

| Risco | Severidade | Ação |
|---|---|---|
| GCS sem bucket configurado retorna erro genérico (sem `ServiceUnavailableException`) | Baixo | Melhoria futura: `validateStorageReady()` |
| Imagens legadas em `global/geral/` (anteriores à correção do tenantId) | Baixo | Coexistência ok; não aparecem na tela de Mídias mas URLs ainda funcionam |

---

## 8. Checklist de Validação Pós-Deploy

### Pré-deploy (na VM, via SSH, antes de acionar o CI)

```bash
# 1. Confirmar que o arquivo existe e tem tamanho razoável (sem imprimir conteúdo)
test -f ~/pub-system/gcs-credentials.json && wc -c < ~/pub-system/gcs-credentials.json || echo "ARQUIVO NAO ENCONTRADO"

# 2. Confirmar que é JSON válido (sem imprimir chaves)
python3 -c "import json,sys; json.load(open('${HOME}/pub-system/gcs-credentials.json')); print('JSON OK')" 2>&1
```

Saída esperada: tamanho > 2000 bytes e `JSON OK`.

### Smoke tests de upload pós-deploy (manual, por módulo)

| Módulo | Ação | Resultado esperado |
|---|---|---|
| **Produto** | Admin → Cardápio → Adicionar produto com imagem JPG | Upload GCS, `urlImagem` em `tenants/{id}/produtos/` |
| **Produto** | Admin → Editar produto → trocar imagem | Nova URL em `tenants/{id}/produtos/`; antiga deletada do GCS |
| **Funcionário** | Admin → Equipe → Upload foto própria ou de funcionário | Foto exibida no perfil |
| **Evento** | Admin → Eventos → Upload imagem do evento | Imagem exibida na página do evento |
| **Página de Evento** | Admin → Página de Evento → Upload mídia | Mídia exibida |
| **Suporte** | Usuário → Abrir ticket → Anexar arquivo | Anexo disponível para download |

### Verificações de código (local, antes do merge)

```bash
# Não deve retornar resultados — confirma remoção dos headers manuais
grep -rIn "Content-Type.*multipart/form-data" frontend/src/services

# Deve mostrar 'produtos' e tenantId em todas as chamadas de uploadFile de produto
grep -rIn "uploadFile(" backend/src/modulos/produto

# Não deve existir path global/geral para uploads autenticados
grep -rIn "global/geral" backend/src frontend/src
```
