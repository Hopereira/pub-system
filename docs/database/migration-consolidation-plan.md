# Plano de Consolidação de Migrations - Pub System

**Data:** 2026-05-09  
**Fase:** 3 - Plano de Consolidação Segura  
**Status:** ✅ Plano criado (sem execução)

---

## 🎯 Objetivo

Consolidar todas as migrations espalhadas em uma única pasta oficial (`backend/src/database/migrations/`) sem quebrar o histórico do banco de produção.

---

## 📋 Fases do Plano

### FASE A - Congelar Pastas Antigas (IMMEDIATE - Sem Risco)

**Ação:** Criar arquivos de bloqueio e documentação

```bash
# 1. Criar README em cada pasta não-oficial explicando o congelamento
backend/src/migrations/README.md
backend/src/database/migrations_backup/README.md
backend/src/database/migrations_old/README.md

# 2. Adicionar comentário no topo de cada migration:
// ⚠️ CONGELADO - Não modificar. Ver migration-consolidation-plan.md
```

**Status após Fase A:**
- ✅ Todas as pastas documentadas
- ✅ Nenhuma migration movida ainda
- ✅ Zero risco para produção

---

### FASE B - Comparar com Banco de Produção (INVESTIGAÇÃO)

**Ação:** Verificar tabela `migrations` no banco de produção

```sql
-- Query para verificar migrations aplicadas
SELECT 
    id,
    "timestamp",
    name,
    created_at
FROM migrations
ORDER BY "timestamp" ASC;
```

**Decisões baseadas no resultado:**

| Se a migration está em... | E no banco... | Ação |
|---------------------------|---------------|------|
| `src/migrations/` | ✅ Aplicada | Copiar para `database/migrations/` |
| `src/migrations/` | ❌ Não aplicada | Avaliar se ainda necessária |
| `migrations_backup/` | ✅ Aplicada | Mover para `migrations_backup/applied/` |
| `migrations_backup/` | ❌ Não aplicada | Avaliar se vira migration oficial |
| `migrations_old/` | ✅ Aplicada | Mover para `migrations_old/applied/` |
| `migrations_old/` | ❌ Não aplicada | Arquivar (provavelmente obsoleta) |

**⚠️ ATENÇÃO:** Não executar query em produção sem janela de manutenção e backup.

---

### FASE C - Mover Migrations Não Aplicadas (CUIDADO)

**Apenas para migrations que NÃO estão no banco:**

```bash
# Pre-requisitos:
# 1. Backup do banco
# 2. Teste em staging
# 3. Janela de manutenção

# Fluxo seguro:
1. Copiar (não mover) migration para pasta oficial
2. Rodar `npm run typeorm:migration:run` em staging
3. Se sucesso: repetir em produção
4. Se falhar: investigar e corrigir
5. Após sucesso em produção: mover original para backup
```

**Migrations candidatas (timestamps não conflitantes):**
- `1709380000000-EnforceMultiTenantIsolation.ts`
- `1734550000000-AddTenantIdToRefreshTokens.ts`
- `1765391239827-AddDatabaseIndexes.ts`
- `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts`
- `1766186930942-FixFuncionarioEmailUniquePerTenant.ts`
- `1766250000000-SyncPlanFeaturesWithCode.ts`

---

### FASE D - Arquivar Backups (ORGANIZAÇÃO)

**Migrations já aplicadas:**

```
backend/src/database/
├── migrations/                    # ✅ Oficial (ativa)
├── migrations_backup/
│   ├── applied/                   # Movidas após confirmação
│   │   └── [migrations já rodadas]
│   └── pending/                   # Aguardando decisão
│       └── [migrations não aplicadas]
└── migrations_old/
    ├── applied/                   # Movidas após confirmação
    │   └── [migrations já rodadas]
    └── archived/                  # Obsoletas
        └── [migrations descartadas]
```

---

### FASE E - Atualizar Documentação (FINALIZAÇÃO)

**Documentos a atualizar:**

1. `docs/database/migration-registry.md`
   - Atualizar status de cada migration
   - Registrar data de consolidação

2. `docs/database/migrations.md` (se existir)
   - Atualizar procedimentos

3. `backend/src/database/migrations/README.md`
   - Documentar pasta oficial

---

## 🛡️ Procedimentos de Segurança

### Antes de Qualquer Movimentação

- [ ] Backup completo do banco
- [ ] Verificar tabela `migrations` em produção
- [ ] Testar em ambiente de staging
- [ ] Janela de manutenção agendada
- [ ] Rollback plan definido

### Rollback Plan (Se algo der errado)

```bash
# 1. Identificar migration problemática
# 2. Reverter migration (se possível):
npm run typeorm:migration:revert

# 3. Se reverso falhar:
#    - Restaurar backup do banco
#    - Redeploy da versão anterior
```

---

## 📅 Cronograma Sugerido

| Fase | Duração | Quem | Ambiente |
|------|---------|------|----------|
| A - Congelar | 1 dia | Dev | Local |
| B - Investigar | 2 dias | DBA | Produção (read-only) |
| C - Mover | 1 dia | DBA | Staging → Produção |
| D - Arquivar | 1 dia | Dev | Local |
| E - Documentar | 1 dia | Dev | Local |
| **Total** | **6 dias** | - | - |

---

## ⚠️ Riscos Identificados

### Risco 1: Migration Duplicada
**Descrição:** `1746970000000-AddLegalIndexesAndColumns.ts` existe em duas pastas.

**Mitigação:**
1. Comparar MD5 dos arquivos
2. Se iguais: manter apenas na oficial
3. Se diferentes: investigar qual está em produção

### Risco 2: Timestamp Conflitante
**Descrição:** Migrations com timestamps próximos podem ter dependências.

**Mitigação:**
1. Analisar conteúdo de cada migration
2. Verificar ordem de aplicação necessária
3. Manter ordem cronológica na pasta oficial

### Risco 3: Migration Quebrada
**Descrição:** Migration pode falhar ao rodar em produção.

**Mitigação:**
1. Testar em staging idêntico à produção
2. Verificar idempotência
3. Ter rollback plan pronto

---

## ✅ Checklist de Validação Final

Após consolidação completa:

- [ ] Apenas 1 pasta de migrations ativa
- [ ] Todas as migrations no banco estão na pasta oficial
- [ ] `npm run typeorm:migration:run` executa sem erro
- [ ] `npm run typeorm:migration:show` lista todas
- [ ] Build do backend passa
- [ ] Deploy em staging funciona
- [ ] Documentação atualizada

---

## 📚 Referências

- `docs/database/migration-registry.md` - Registro completo das migrations
- `scripts/check-migrations-consistency.ts` - Script de diagnóstico
- `backend/src/database/data-source.ts` - Configuração TypeORM

---

**Plano criado em:** 2026-05-09  
**Última atualização:** 2026-05-09 (Fase 3C concluída)

---

## ✅ STATUS DAS FASES — ATUALIZADO (2026-05-09)

| Fase | Descrição | Status | Data |
|------|-----------|--------|------|
| **3A** | Congelar pastas antigas + READMEs | ✅ Concluída | 2026-05-09 |
| **3B** | Comparar repositório × banco de produção | ✅ Concluída | 2026-05-09 |
| **3C** | Resolver duplicatas | ✅ Concluída | 2026-05-09 |
| **3D** | Arquivar pastas congeladas | ⏳ Pendente | — |
| **3E** | Limpeza final e validação | ⏳ Pendente | — |

### Resultado das Fases 3A–3C

- ✅ `database/migrations/` é a **única pasta oficial ativa**
- ✅ **13 migrations** na pasta oficial = **13 migrations** no banco de produção
- ✅ **0 duplicatas** detectadas pelo `migration:check`
- ✅ **3 orphans** recuperadas do git history e adicionadas à pasta oficial
- ✅ Duplicata `1760100000000` arquivada em `migrations_backup/resolved-duplicates/`
- ✅ Backend build: exit 0

### Próxima Fase (3D) — Arquivar Pastas Congeladas

39 arquivos em pastas congeladas, **nenhum aplicado em produção**.  
Ação futura: mover para subpasta `archived/` dentro de cada pasta congelada.

