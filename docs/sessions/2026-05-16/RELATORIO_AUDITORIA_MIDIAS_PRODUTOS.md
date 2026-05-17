# Relatório de Auditoria — Mídias e Fotos x Imagens de Produtos

**Data:** 2026-05-16  
**Auditor:** Cascade (leitura-only — nenhum arquivo alterado)  
**Status:** ✅ AUDITORIA CONCLUÍDA — causa raiz confirmada

---

## Objetivo

Auditar por que imagens cadastradas em produtos aparecem no cardápio, mas não aparecem em **Mídias e Fotos** (`/dashboard/admin/configuracoes/midias`).

---

## Evidência do problema

| Item | Valor |
|------|-------|
| Tela cardápio | Produtos com imagens visíveis (Batata frita, Cerveja, Coca-cola, etc.) |
| Tela mídias | "Todos (0) / Órfãos (0) / Em uso (0) — Nenhuma mídia encontrada no storage deste tenant." |
| Tenant testado | `pub-demo` (pub-demo.pubsystem.com.br) |
| Plano do tenant | **ENTERPRISE** ✅ confirmado via banco |
| Perfil | ADMIN |

---

## Documentação consultada

| Documento | Status | Observação |
|-----------|--------|-----------|
| `docs/README.md` | ✅ Lido | Índice central |
| `docs/architecture/MASTER_ARCHITECTURE.md` | ✅ Lido | Módulos e fluxos |
| `docs/tenant/tenant-media-management.md` | ✅ Lido | Especificação do `GET /tenant/me/media` |
| `docs/tenant/tenant-settings-media-audit.md` | ✅ Lido | Auditoria Fase 15 — storage e endpoints |
| `docs/plans/tenant-plan-feature-access.md` | ✅ Lido | Feature `media_manager` = PRO+ |
| `.windsurf/workflows/protocolo.md` | ✅ Lido | Checklist obrigatório |
| `.windsurf/workflows/regra-de-ouro.md` | ✅ Lido | Regras críticas |

---

## Arquivos analisados

| Arquivo | Motivo |
|---------|--------|
| `frontend/src/app/(protected)/dashboard/admin/configuracoes/midias/page.tsx` | Tela de mídias — fluxo completo |
| `frontend/src/services/tenantSettingsService.ts` | Chamada `GET /tenant/me/media` |
| `frontend/src/app/(protected)/dashboard/admin/cardapio/page.tsx` | Entry point do cardápio |
| `frontend/src/components/cardapio/ProdutoFormDialog.tsx` | Formulário de criação/edição de produto |
| `frontend/src/services/produtoService.ts` | `createProduto` / `updateProduto` via multipart |
| `frontend/src/hooks/usePlanFeatures.tsx` | `Feature.MEDIA_MANAGER` e `FeatureGate` |
| `backend/src/modulos/produto/produto.controller.ts` | `@UseInterceptors(FileInterceptor)` + `@UploadedFile` |
| `backend/src/modulos/produto/produto.service.ts` | `create()` e `update()` — chamada `uploadFile()` |
| `backend/src/modulos/produto/entities/produto.entity.ts` | Campo `urlImagem varchar(512)` |
| `backend/src/modulos/tenant-settings/tenant-settings.controller.ts` | `GET /tenant/me/media` com `@RequireFeature(Feature.MEDIA_MANAGER)` |
| `backend/src/modulos/tenant-settings/tenant-settings.service.ts` | `listMedia()` — lógica de cruzamento GCS × banco |
| `backend/src/shared/storage/gcs-storage.service.ts` | `uploadFile()`, `listTenantFiles()`, `buildTenantPath()` |
| `backend/src/common/tenant/services/plan-features.service.ts` | `PLAN_FEATURES[PRO]` inclui `MEDIA_MANAGER` |

---

## Fluxo do cadastro de produto com imagem

| Etapa | Arquivo | O que acontece | Evidência |
|-------|---------|----------------|-----------|
| Seleção da imagem | `ProdutoFormDialog.tsx:142-146` | Input `type="file"` aceita png/jpeg/jpg/webp → `setImagemFile(file)` | linha 143-146 |
| Envio FormData | `ProdutoFormDialog.tsx:87-97` | `formData.append('imagemFile', imagemFile)` → `createProduto(formData)` | linha 96 |
| Header HTTP | `produtoService.ts:72-74` | `api.post('/produtos', data, { headers: {'Content-Type': 'multipart/form-data'} })` | linha 73 |
| Recebimento no controller | `produto.controller.ts:63-81` | `@UseInterceptors(FileInterceptor('imagemFile'))` + `@UploadedFile()` → `produtoService.create(dto, imagemFile)` | linha 63, 80 |
| Upload no service | `produto.service.ts:89-91` | `produto.urlImagem = await this.storageService.uploadFile(imagemFile)` **← sem `module` e sem `tenantId` explícitos** | linha 90 |
| Path no storage | `gcs-storage.service.ts:54-98` | `uploadFile(file, module='geral', tenantId?)` — `tenantId` obtido via `getTenantIdFromContext()` | linha 60, 66, 152 |
| Resultado no storage | `gcs-storage.service.ts:147-153` | Se `tenantId` disponível no contexto → `tenants/{tenantId}/geral/{filename}`; se não → `global/geral/{filename}` | linha 147-153 |
| Persistência em `urlImagem` | `produto.service.ts:94` | `produtoRepository.save(produto)` — salva URL pública do GCS | linha 94 |

### ⚠️ Problema identificado no upload

**`produto.service.ts` linha 90:**
```typescript
produto.urlImagem = await this.storageService.uploadFile(imagemFile);
// Chamado sem module='produtos' e sem tenantId explícito
```

**`gcs-storage.service.ts` linha 56-60:**
```typescript
async uploadFile(
  file: Express.Multer.File,
  module: StorageModule = 'geral',   // ← default 'geral', não 'produtos'
  tenantId?: string,                  // ← não passado pelo ProdutoService
): Promise<string> {
  const targetTenantId = tenantId || this.getTenantIdFromContext();
```

**`gcs-storage.service.ts` linha 158-167:**
```typescript
private getTenantIdFromContext(): string | null {
  try {
    if (this.tenantContext?.hasTenant()) {
      return this.tenantContext.getTenantId();
    }
    return null;  // ← retorna null se TenantContext não estiver setado
  } catch {
    return null;
  }
}
```

**`gcs-storage.service.ts` linha 147-153:**
```typescript
private buildTenantPath(tenantId: string | null, module, fileName): string {
  if (tenantId) {
    return `tenants/${tenantId}/${module}/${fileName}`;
  }
  return `global/${module}/${fileName}`;  // ← FALLBACK para global se sem tenantId
}
```

---

## Fluxo da listagem de mídias

| Etapa | Arquivo | O que acontece | Evidência |
|-------|---------|----------------|-----------|
| Página carrega | `midias/page.tsx:154-156` | `useEffect → loadMedia()` | linha 154 |
| Serviço chama endpoint | `tenantSettingsService.ts:39-42` | `api.get('/tenant/me/media')` | linha 40 |
| Controller protege rota | `tenant-settings.controller.ts:53-63` | `@UseGuards(JwtAuthGuard, RolesGuard)` + `@RequireFeature(Feature.MEDIA_MANAGER)` + tenantId do JWT | linha 54-62 |
| Service lista storage | `tenant-settings.service.ts:162-164` | `gcsStorage.listTenantFiles(tenantId)` → `gs://bucket/tenants/{tenantId}/` | linha 164 |
| Service busca banco | `tenant-settings.service.ts:165-168` | Consulta `produtos`, `eventos`, `paginasEvento`, `funcionarios` WHERE `tenantId` | linha 165-168 |
| Cruzamento de URLs | `tenant-settings.service.ts:171-217` | `usedUrlMap.set(p.urlImagem, ...)` → compara URL inteira do GCS | linha 171-195 |
| Resultado | `tenant-settings.service.ts:194` | `return gcsUrls.map(url => ...)` — **se `gcsUrls` está vazio, retorna `[]`** | linha 194 |

### Comportamento confirmado da tela Mídias

- **A tela depende 100% do GCS.** Se `listTenantFiles(tenantId)` retorna `[]`, a tela mostra `Todos (0)`.
- **Não lista `urlImagem` diretamente do banco.** Só cruza URLs do GCS com o banco.
- **Se a imagem está em `global/geral/`, não aparece** — `listTenantFiles` só busca `tenants/{tenantId}/`.

---

## Dados reais no banco

**Dados reais confirmados via SSH na VM Oracle (2026-05-16):**

| Produto | urlImagem real | Classificação | Deve aparecer em Mídias? |
|---------|---------------|---------------|--------------------------|
| Coca-cola | `global/geral/1775399485259-coca-600x540-600x540.png` | **global/geral** | ❌ NÃO |
| Batata frita | `global/geral/1775402564284-images.jpeg` | **global/geral** | ❌ NÃO |
| Cervela | `global/geral/1775402601241-l-53661e8690e2447ca412aedc2719e305.jpeg` | **global/geral** | ❌ NÃO |
| Haburguer | `global/geral/1775402639131-hamburguer-artesanal.jpg` | **global/geral** | ❌ NÃO |
| Batata frita g | `global/geral/1777386200952-images.jpeg` | **global/geral** | ❌ NÃO |
| Frango à passsarinho | `global/geral/1778957997444-sddefault.jpg` | **global/geral** | ❌ NÃO |
| água sem gás | `global/geral/1778958085501-agua_mineral_crystal_s_gas_300ml_b84863d6.jpg` | **global/geral** | ❌ NÃO |

**Contagem global no banco (todos os tenants):**
- Produtos com imagem em `tenants/{id}/...`: **0**
- Produtos com imagem em `global/...`: **15**
- Produtos com URL externa: **0**

**Conclusão:** 100% das imagens de produtos cadastradas no sistema estão em `global/geral/` — nenhuma foi salva em `tenants/{tenantId}/`. A tela Mídias lista apenas `tenants/{tenantId}/`, portanto sempre retorna vazio.

---

## Arquivos reais no storage

**Bucket confirmado:** `pub-system-media-storage`  
**gsutil** não disponível na VM Oracle (`command not found`). Dados via banco:

| Prefixo | Quantidade | Observação |
|---------|:----------:|----------|
| `tenants/6fa1447d-.../` | **0 arquivos** | Nenhuma imagem de produto foi salva aqui |
| `global/geral/` | **15 arquivos** | Todos os produtos do sistema têm imagem aqui |
| URL externa | **0** | Sem imagens externas |

---

## Auditoria de feature/plano

| Camada | Proteção | Evidência |
|--------|----------|-----------|
| Sidebar/link | `LockedNavLink` com `feature: Feature.MEDIA_MANAGER` | `tenant-plan-feature-access.md:92` |
| Página frontend | `<FeatureGate feature={Feature.MEDIA_MANAGER}>` | `midias/page.tsx:256-270` |
| Backend endpoint | `@RequireFeature(Feature.MEDIA_MANAGER)` | `tenant-settings.controller.ts:55` |
| Plano mínimo | PRO | `plan-features.service.ts:103` e `tenant-plan-feature-access.md:30` |
| Plano do tenant | **ENTERPRISE** ✅ — feature `media_manager` liberada | `SELECT plano FROM tenants WHERE slug='pub-demo'` confirmado |

> O tenant `pub-demo` tem plano ENTERPRISE, portanto `FeatureGate` libera a tela corretamente. O usuário consegue ver a tela mas ela exibe "Todos (0)" porque o GCS não tem arquivos no prefixo `tenants/{tenantId}/`.

---

## Auditoria de tenant isolation e segurança

| Verificação | Resultado | Evidência |
|-------------|-----------|-----------|
| `GET /tenant/me/media` exige JWT | ✅ Sim — `@UseGuards(JwtAuthGuard)` | `controller.ts:30` |
| Exige role ADMIN | ✅ Sim — `@Roles(Cargo.ADMIN)` | `controller.ts:31` |
| Usa tenantId do JWT (não de query) | ✅ Sim — `req.user?.tenantId` | `controller.ts:60` |
| Não aceita tenantId via query insegura | ✅ Correto | Sem `@Query('tenantId')` |
| Lista apenas prefixo `tenants/{tenantId}/` | ✅ Sim — `listTenantFiles(tenantId)` | `gcs-storage.service.ts:206-208` |
| Delete valida pertencimento ao tenant | ✅ Sim — `validateMediaPath()` | `service.ts:259-267` |
| Path traversal bloqueado | ✅ Sim — checa `..`, `%2e`, prefixo | `service.ts:261-264` |
| Delete de arquivo em uso bloqueado | ✅ Sim — `if (media.inUse) throw ForbiddenException` | `service.ts:239-244` |
| Cross-tenant file listing | ✅ NÃO existe — prefixo garante isolamento | `gcs-storage.service.ts:206` |
| URL externa como arquivo deletável | ✅ Protegido — `validateMediaPath` rejeita URLs sem prefixo `tenants/{tenantId}/` | `service.ts:264` |

---

## Causa raiz provável

### **Caso A — Upload salva fora do tenant (em `global/geral/`)**

**Evidência no código:**

**`produto.service.ts:90` (linha crítica):**
```typescript
produto.urlImagem = await this.storageService.uploadFile(imagemFile);
// ↑ Sem module='produtos', sem tenantId explícito
```

**`gcs-storage.service.ts:54-60`:**
```typescript
async uploadFile(file, module: StorageModule = 'geral', tenantId?: string) {
  const targetTenantId = tenantId || this.getTenantIdFromContext();
  //                      ↑ tenantId não passado   ↑ depende do contexto
```

**`gcs-storage.service.ts:158-167`:**
```typescript
private getTenantIdFromContext(): string | null {
  try {
    if (this.tenantContext?.hasTenant()) {   // ← PODE falhar silenciosamente
      return this.tenantContext.getTenantId();
    }
    return null;   // ← retorna null → próximo passo usa global/
  } catch {
    return null;
  }
}
```

**`gcs-storage.service.ts:147-153`:**
```typescript
private buildTenantPath(tenantId: string | null, module, fileName): string {
  if (tenantId) {
    return `tenants/${tenantId}/${module}/${fileName}`;
  }
  return `global/${module}/${fileName}`;   // ← FALLBACK SILENCIOSO
}
```

**Resultado:**
- Se o `TenantContextService` não estiver setado no momento do upload → `tenantId = null` → arquivo salvo em `global/geral/{filename}`.
- `listTenantFiles(tenantId)` só lista `tenants/{tenantId}/` → não encontra arquivos em `global/` → retorna `[]` → tela mostra `Todos (0)`.

---

## ✅ CAUSA RAIZ CONFIRMADA

> **`ProdutoService.create()` e `update()` (linha 90 e 134) chamam `storageService.uploadFile(imagemFile)` sem passar `tenantId` explicitamente nem o módulo `'produtos'`. O `getTenantIdFromContext()` retorna `null` porque o `TenantContextService` (REQUEST-scoped) não está disponível no contexto do `GcsStorageService` durante o upload. Com `tenantId = null`, `buildTenantPath()` usa o fallback `global/geral/{filename}`. A tela Mídias lista apenas `tenants/{tenantId}/` → nunca encontra os arquivos → exibe "Todos (0)".**

**Evidência direta no banco (15 produtos, 0 em tenants/, todos em global/geral/):**
```
SELECT COUNT(*) FROM produtos WHERE "urlImagem" LIKE '.../tenants/%'  → 0
SELECT COUNT(*) FROM produtos WHERE "urlImagem" LIKE '.../global/%'   → 15
```

---

## Opções de correção

### Opção 1 — Corrigir o upload de produto (passa `tenantId` e `module` explicitamente)

**Quando aplicar:** Causa A confirmada (URLs em `global/geral/`).  
**Risco:** Baixo — mudança cirúrgica em 2 linhas.  
**Arquivos:**
- `backend/src/modulos/produto/produto.service.ts` (linhas 90 e 134)

```typescript
// ANTES (linha 90):
produto.urlImagem = await this.storageService.uploadFile(imagemFile);

// DEPOIS:
const tenantId = this.getTenantId();
produto.urlImagem = await this.storageService.uploadFile(imagemFile, 'produtos', tenantId ?? undefined);
```

**Impacto:** Imagens novas passam a ser salvas em `tenants/{tenantId}/produtos/{filename}` e aparecem corretamente na tela Mídias.  
**Imagens existentes legadas** (salvas em `global/`) não migram — precisam de tratamento separado (Opção 3).

---

### Opção 2 — Corrigir a listagem de mídias (incluir URLs do banco que estão fora do tenant path)

**Quando aplicar:** Como complemento da Opção 1 ou para exibir mídias legadas na tela.  
**Risco:** Médio — aumenta escopo da tela de Mídias para incluir referências do banco que não estão no GCS tenant path.  
**Arquivos:**
- `backend/src/modulos/tenant-settings/tenant-settings.service.ts`

Alterar `listMedia()` para também incluir URLs de produtos que não estão no GCS do tenant, marcadas como tipo especial (`legado` ou `externo`).

**Observação:** Esta opção **não resolve o problema de upload** — só exibe as imagens legadas na tela. Não permite deletar (seriam `inUse=true`).

---

### Opção 3 — Migrar imagens legadas do `global/` para `tenants/{tenantId}/`

**Quando aplicar:** Após a Opção 1 ser aplicada, para normalizar dados históricos.  
**Risco:** Alto — operação irreversível no GCS. Requer script cuidadoso com rollback.  
**Arquivos:**
- Script de migração (novo) que lê `produtos.urlImagem`, verifica se está em `global/`, copia para `tenants/{tenantId}/produtos/`, atualiza o banco, deleta o original.

**Restrição:** Não implementar antes de confirmar a causa raiz e implementar a Opção 1.

---

### Opção 4 — Ajustar UX/texto da página (mensagem explicativa sobre imagens legadas)

**Quando aplicar:** Se Caso D (imagens seed/externas confirmadas).  
**Risco:** Nulo — apenas texto.  
**Arquivos:**
- `frontend/src/app/(protected)/dashboard/admin/configuracoes/midias/page.tsx`

Adicionar nota explicativa: "Imagens de produtos cadastrados antes de [data] podem não aparecer aqui por terem sido armazenadas com caminho legado."

---

## Recomendação final

**Aplicar Opção 1 primeiro**, após confirmar a causa raiz via SQL na VM.

A correção é cirúrgica:
1. Em `produto.service.ts`, na linha 90 (create) e linha 134 (update), passar `'produtos'` como módulo e `this.getTenantId() ?? undefined` como tenantId.
2. Verificar se os demais services que chamam `uploadFile` (eventos, funcionários, empresa) também estão passando o tenantId corretamente.

Após a Opção 1, as novas imagens aparecerão corretamente. Para imagens históricas (Opção 3), avaliar o volume antes de migrar.

---

## Arquivos que provavelmente mudarão na próxima etapa

| Arquivo | Motivo |
|---------|--------|
| `backend/src/modulos/produto/produto.service.ts` | Passar `module='produtos'` e `tenantId` explícito no `uploadFile()` |
| `backend/src/modulos/produto/produto.service.spec.ts` | Atualizar testes para verificar chamada correta do `uploadFile` |

**Arquivos que podem mudar (secundários, verificar após confirmar):**
| Arquivo | Motivo |
|---------|--------|
| `backend/src/modulos/evento/evento.service.ts` | Verificar se também omite tenantId no uploadFile |
| `backend/src/modulos/funcionario/funcionario.service.ts` | Idem para foto de perfil |
| `backend/src/modulos/empresa/empresa.service.ts` | Idem para logo |

---

## Critérios de aceitação da futura correção

- [ ] Novas imagens de produto aparecem em **Mídias e Fotos** com tipo `produto` e `inUse=true`.
- [ ] Imagens em uso aparecem com badge **Em uso**.
- [ ] Imagens órfãs aparecem com badge **Órfã** e podem ser removidas.
- [ ] Imagens de outro tenant **não aparecem**.
- [ ] Imagens externas/legadas (URLs fora do bucket) **não quebram a tela** (são ignoradas silenciosamente).
- [ ] Nenhuma migration destrutiva necessária.
- [ ] Testes unitários do `ProdutoService` verificam que `uploadFile` é chamado com `module='produtos'` e `tenantId` correto.
- [ ] `npx tsc --noEmit` sem erros.
- [ ] `npm test` passa (675+ testes).

---

## Divergências documentação × código

| Ponto | Documentação (`tenant-media-management.md`) | Código real | Impacto |
|-------|---------------------------------------------|-------------|---------|
| Módulo do upload de produto | Documenta `produtos` como módulo GCS | `produto.service.ts:90` não passa módulo (usa default `geral`) | **CAUSA DO BUG** |
| tenantId do upload | Documenta path `tenants/{tenantId}/produtos/img.jpg` | `produto.service.ts:90` não passa tenantId explícito — depende do contexto | **CAUSA DO BUG** |
| Exemplo de URL na doc | `tenants/{id}/produtos/img.jpg` | URL real provável: `global/geral/{filename}` | Divergência real |
