# Riscos Ocultos e Consequências Indiretas — Fase 15

## 1. Tenant muda slug e perde acesso?

**Análise**: A autenticação usa JWT com `tenantId` (UUID interno), não o `slug`. O `slug` é apenas para URL pública (`{slug}.pubsystem.com.br`). Alterar o slug NÃO invalida tokens JWT existentes, NÃO quebra login, NÃO altera `tenantId` no banco.

**Consequência**: Links externos usando o slug antigo ficam quebrados. O admin é avisado explicitamente no frontend (alerta + double-confirm).

**Severidade**: Baixa — comportamento esperado e comunicado ao usuário. ✅

## 2. Imagem deletada mas cache/CDN mantém URL?

**Análise**: As URLs do GCS são públicas (`storage.googleapis.com/...`). Se houver CDN ou cache reverso na frente, a URL pode continuar respondendo após deleção.

**Cenário**: Admin deleta imagem órfã. Se algum cliente ainda tiver a página em cache com a URL da imagem, verá imagem quebrada após o cache expirar.

**Mitigação atual**: Fase 15 só permite deletar arquivos com `inUse=false` (sem referência no banco). Portanto, nenhuma página/produto ativo usa a URL.

**Severidade**: Muito baixa — arquivo é órfão por definição. ✅

## 3. Exportação usada para scraping de dados?

**Análise**: Um ADMIN autenticado pode exportar todos os dados do próprio tenant a qualquer momento.

**Riscos**:
- Ex-admin com token ainda válido exporta dados antes de ter acesso revogado
- ADMIN malicioso exporta dados de funcionários (email/cargo)

**Mitigação**: AuditLog registra toda exportação com `tenantId`. Se token expirar (configurado no JWT), acesso é revogado automaticamente.

**Severidade**: Baixa — inerente ao design de "backup/export". ✅

## 4. Exclusão de órfão quebra rollback?

**Análise**: Se um produto foi deletado do banco mas a imagem ainda existe no GCS (arquivo ficou "órfão"), deletar a imagem impede restaurar o produto com a imagem original.

**Avaliação**: Sistema não tem funcionalidade de rollback/restore. Fase 15 expressamente não implementa restore. O usuário deve ser consciente de que deleção de órfão é irreversível (comunicado no AlertDialog de confirmação).

**Severidade**: Baixa — sem feature de restore, sem impacto. ✅

## 5. Storage cresce infinitamente?

**Análise**: Cada upload cria arquivo no GCS. Imagens de produtos deletados ficam como órfãos. Sem limpeza automática.

**Volume estimado por tenant**:
- 1 imagem de produto ≈ 200KB
- 100 produtos = 20MB
- Crescimento esperado: <1MB/mês para estabelecimento médio

**Mitigação**: Página de mídias permite limpeza manual. `GcsStorageService.getTenantStorageUsage()` existe para monitoramento futuro.

**Severidade**: Baixa — crescimento lento, gerenciável manualmente. ⚠️ Risco futuro.

## 6. Arquivos em `global/` nunca limpos?

**Análise**: Uploads feitos antes da implementação do isolamento por tenant ficaram em `global/`. `listTenantFiles()` não os lista. São invisíveis para gestão de mídias.

**Impacto**: Esses arquivos consomem espaço e não são gerenciados. URLs salvas no banco que apontem para `global/` continuam funcionando (GCS é público).

**Severidade**: Média — custo de storage sem gestão. Requer migration futura para mover arquivos. ⚠️ Documentado em `storage-orphans-plan.md`.

## 7. Exportação pesada derruba servidor?

**Análise**: Export `type=all` carrega todas as entidades do tenant em memória simultaneamente via `Promise.all`. Para tenant com 10.000 produtos e 5.000 funcionários, o JSON resultante pode ter vários MB.

**Mitigação atual**: Throttle global (1000 req/min). Não há limite específico para export.

**Recomendação futura**: Adicionar `@Throttle(3, 60)` no endpoint de export (3 exports por minuto por usuário).

**Severidade**: Média — risco real para tenants com volume alto. ⚠️ Aceito para V1.

## 8. Tenant faz spam de exportação (DoS)?

**Análise**: Sem rate limit específico no endpoint de export, um tenant poderia fazer N exports simultâneos. Cada export faz 4-6 queries simultâneas ao banco + serializa JSON.

**Mitigação**: Rate limit global (CustomThrottlerGuard) limita por IP. Em ambiente cloud com escala horizontal, não é crítico.

**Severidade**: Baixa para infra atual — throttle global mitiga. ⚠️ Monitorar em produção.

## 9. Mídia com URL igual em dois tenants?

**Análise**: Impossível por design. `GcsStorageService.uploadFile()` monta path como `tenants/{tenantId}/{module}/{unique_filename}`. O `tenantId` no path garante unicidade entre tenants. Dois tenants não podem ter o mesmo path GCS.

**Severidade**: Sem risco. ✅

## 10. Slug como vetor de enumeração de tenants?

**Análise**: Um atacante poderia tentar adivinhar slugs de outros tenants via `PATCH /empresa/slug` com slugs comuns (ex: "bar-do-ze", "restaurante-silva") e observar se retorna 409 (já em uso) vs 200 (disponível).

**Mitigação**: Endpoint requer JWT de ADMIN autenticado — não é público. Tentativas de autenticação são logadas e limitadas pelo rate limiter.

**Severidade**: Muito baixa — requer autenticação prévia. ✅

## Resumo de riscos

| Risco | Severidade | Aceito? |
|-------|-----------|---------|
| Slug alterado quebra links externos | Baixa | ✅ Comunicado |
| Cache CDN após deleção de órfão | Muito baixa | ✅ |
| Export como scraping | Baixa | ✅ AuditLog |
| Deleção quebra rollback | Baixa | ✅ Sem restore |
| Storage crescimento infinito | Baixa | ⚠️ Monitorar |
| Arquivos `global/` não gerenciados | Média | ⚠️ Migration futura |
| Export pesado sem throttle específico | Média | ⚠️ V1 aceito |
| DoS via spam de export | Baixa | ✅ Throttle global |
| Enumeração de tenants via slug | Muito baixa | ✅ Requer auth |
