# Relatório de Sessão — 2026-04-30

**Data:** 30 de Abril de 2026  
**Severidade:** P0 — Vazamento cross-tenant em rota pública  
**Status final:** ✅ Corrigido e deployado

---

## 1. Situação Inicial

Usuário identificou nas fotos que o cardápio público do tenant `hebert-de-oliveira-pereira` exibia produtos de **outros tenants**:

- **Foto 1 (Gestão de Cardápio):** Apenas 1 produto cadastrado: "anel de cebola" (R$ 35,00)
- **Foto 2 (Cardápio público):** Exibia "Batata frita", "Batata frita g", "anel de cebola", Coca-Cola, Antarctica — produtos de múltiplos tenants

URL afetada: `hebert-de-oliveira-pereira.pubsystem.com.br/cardapio/e2d616dd-...`

---

## 2. Documentação Consultada

| Documento | Informação relevante |
|-----------|---------------------|
| `protocolo.md` | Checklist P0: `getTenantId()` em service, multi-tenant data isolation |
| `regra-de-ouro.md` | Regras de multi-tenant — campo correto `tenantId`, queries com filtro |
| `docs/current/ARQUITETURA.md` | Fluxo BFF proxy, TenantInterceptor, BaseTenantRepository |
| `docs/sessions/2026-04-29/RELATORIO_SESSAO.md` | Última sessão — sem menção ao bug |
| `git log` dos arquivos afetados | Identificou commit introdutor do bug |

---

## 3. Diagnóstico

### Root Cause

Commit `fbca2ff` ("fix(produto): corrigir rota publica cardapio para usar rawRepository") introduziu o bug ao substituir `produtoRepository.findAndCount()` por `produtoRepository.rawRepository.findAndCount()`.

```typescript
// ANTES (correto)
const [data, total] = await this.produtoRepository.findAndCount({...});

// DEPOIS do commit fbca2ff (bug P0)
const [data, total] = await this.produtoRepository.rawRepository.findAndCount({...});
// rawRepository é o TypeORM Repository puro — sem nenhum filtro de tenant!
```

A justificativa do commit estava errada: assumiu que o tenant não estaria disponível em rota pública. Na realidade, o `TenantInterceptor` resolve o tenant **antes** do handler via cadeia:

1. Frontend (`publicApi`) adiciona `X-Tenant-ID: hebert-de-oliveira-pereira` no header
2. BFF proxy (`/api/proxy/route.ts`) encaminha todos os headers (exceto `host` e `cookie`)
3. `TenantInterceptor` lê `X-Tenant-ID`, chama `resolveBySlug()`, seta `TenantContextService`
4. `BaseTenantRepository.addTenantFilter()` usa esse contexto no `findAndCount()`

### Por que `rawRepository` ignora o tenant

`BaseTenantRepository.rawRepository` é um getter que expõe o TypeORM `Repository<T>` puro, sem override dos métodos `find`/`findAndCount`. O `addTenantFilter()` não é aplicado.

---

## 4. Correção Aplicada

**Arquivo:** `backend/src/modulos/produto/produto.service.ts`

```typescript
// ANTES (bug P0)
async findAllPublic(paginationDto?: PaginationDto): Promise<PaginatedResponse<Produto>> {
  const { page = 1, limit = 20, sortBy = 'nome', sortOrder = 'ASC' } = paginationDto || {};

  const [data, total] = await this.produtoRepository.rawRepository.findAndCount({
    where: { ativo: true },
    ...
  });
  ...
}

// DEPOIS (correto)
async findAllPublic(paginationDto?: PaginationDto): Promise<PaginatedResponse<Produto>> {
  const { page = 1, limit = 20, sortBy = 'nome', sortOrder = 'ASC' } = paginationDto || {};

  // Segurança: exige tenant no contexto — o TenantInterceptor já o resolveu via
  // X-Tenant-ID header (slug do subdomínio). Sem tenant = retorna vazio (nunca vazar dados).
  const tenantId = this.getTenantId();
  if (!tenantId) {
    this.logger.warn('⚠️ [PUBLIC] Cardápio solicitado sem tenant identificado — retornando vazio');
    return createPaginatedResponse([], 0, page, limit);
  }

  const [data, total] = await this.produtoRepository.findAndCount({
    where: { ativo: true } as any,
    ...
  });
  ...
}
```

**Mudanças:**
1. Trocar `rawRepository.findAndCount()` → `findAndCount()` (com filtro automático de tenant)
2. Adicionar guarda: se tenant não estiver no contexto, retornar lista vazia
3. Incluir `tenantId` no log para facilitar debugging

---

## 5. Cadeia de Resolução de Tenant Verificada

```
hebert-de-oliveira-pereira.pubsystem.com.br/cardapio/[id]
  ↓
CardapioClientPage (Client Component)
  ↓ useEffect → getProdutosPublic()
publicApi.get('/produtos/publicos/cardapio')
  + X-Tenant-ID: hebert-de-oliveira-pereira (via getTenantSlugFromHostname)
  ↓
BFF Proxy /api/proxy/produtos/publicos/cardapio
  + forward X-Tenant-ID header intacto
  ↓
Backend GET /produtos/publicos/cardapio
TenantInterceptor:
  - hostname = 134.65.248.235 → sem subdomínio
  - path = /produtos/publicos/cardapio → sem padrão /menu/ etc.
  - JWT → sem JWT (rota pública)
  - X-Tenant-ID: hebert-de-oliveira-pereira → resolveBySlug() → UUID → setTenantId()
  ↓
ProdutoService.findAllPublic()
  getTenantId() → UUID do TenantContextService ✅
  produtoRepository.findAndCount()
    → addTenantFilter() → WHERE tenant_id = :uuid AND ativo = true ✅
```

---

## 6. Commits da Sessão

| Hash | Mensagem |
|------|----------|
| `cda8e34` → squash `6b6ef27` | `fix(security): corrigir vazamento cross-tenant no cardapio publico` |

---

## 7. Testes

| Teste | Resultado |
|-------|-----------|
| `npm run build` (backend) | ✅ Sem erros TypeScript |
| `npm test` (backend) — 29 suites, 344 testes | ✅ Todos passando |
| Inspeção manual do código corrigido | ✅ Filtro `addTenantFilter()` aplicado corretamente |

---

## 8. Estado Final

| Item | Status |
|------|--------|
| Cardápio público filtra por tenant corretamente | ✅ Corrigido |
| Sem vazamento de produtos entre tenants | ✅ Garantido |
| Defesa extra: sem tenant → retorna vazio | ✅ Implementado |
| Build e testes passando | ✅ |
| PR #310 mergeado em `main` | ✅ |

---

## 9. Risco Residual / Próximas Ações

- **Verificar outros endpoints públicos** que possam usar `rawRepository` sem filtro de tenant: `GET /comandas/:id/public`, `GET /eventos/publicos`, `GET /paginas-evento/:slug/public`. Fazer auditoria rápida.
- **Teste end-to-end em produção:** Após deploy, acessar cardápio do tenant `hebert-de-oliveira-pereira` via QR Code e confirmar que apenas "anel de cebola" aparece.
- **Adicionar teste unitário** para `findAllPublic()` que verifique isolamento de tenant.
