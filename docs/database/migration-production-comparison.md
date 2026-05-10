# Relatório Comparativo: Migrations Repositório × Banco de PRODUÇÃO

**Data da Coleta:** 2026-05-09  
**Fase:** 3B - Comparação com Banco  
**Status:** ✅ DADOS REAIS COLETADOS

**Banco:** `pubsystem` @ Oracle VM 134.65.248.235 (PostgreSQL 17, container `pub-postgres`)  
**Método de acesso:** SSH + `docker exec pub-postgres psql -U pubuser -d pubsystem`

---

## 📊 Resumo Executivo (Dados Reais)

| Métrica | Valor |
|---------|-------|
| **Migrations no banco de produção** | **13** |
| **Migrations no repositório** | **41** |
| **Aplicadas + na pasta oficial** | **10** |
| **Órfãs no banco (não estão no repo como arquivo oficial)** | **3** |
| **Na pasta oficial mas NÃO aplicadas** | **0** |
| **Timestamps duplicados** | **1 (1746970000000)** |
| **Em pastas congeladas, NÃO aplicadas** | **28** |

### 🔑 Descoberta Principal

**Todas as 10 migrations da pasta oficial JÁ FORAM APLICADAS em produção.** O banco está 100% sincronizado com a pasta oficial.

**3 migrations estão no banco mas não têm arquivo correspondente na pasta oficial:**
- `1707660000000 - AddMissingCargoEnumValues` → ❓ Sem arquivo no repo oficial
- `1709766000000 - MultiTenantFKsAndConstraints` → ❓ Sem arquivo no repo oficial
- `1743868800000 - MakeEmpresaIdNullableInPontosEntrega` → ❓ Sem arquivo no repo oficial

---

## 📋 Tabela Comparativa Completa

### Legenda de Status

| Status | Descrição | Ação |
|--------|-----------|------|
| ✅ Aplicada + Oficial | No banco E na pasta oficial | Manter |
| ❓ Órfã (Banco) | No banco MAS sem arquivo no repo | Localizar nos backups |
| 🗂️ Não Aplicada + Congelada | No repo (pasta congelada) MAS não no banco | Arquivar |
| 🔴 Duplicata | Mesmo timestamp em múltiplas pastas | Investigar |

---

## 🔍 SEÇÃO 1 — Migrations Aplicadas no Banco de Produção (13 rows)

| # | Timestamp (banco) | Nome (banco) | Arquivo no Repo | Pasta | Hash | Status |
|---|-------------------|--------------|-----------------|-------|------|--------|
| 1 | 1707660000000 | AddMissingCargoEnumValues | ❌ Não encontrado | — | — | ❓ Órfã (banco) |
| 2 | 1709766000000 | MultiTenantFKsAndConstraints | ❌ Não encontrado | — | — | ❓ Órfã (banco) |
| 3 | 1743868800000 | MakeEmpresaIdNullableInPontosEntrega | ❌ Não encontrado | — | — | ❓ Órfã (banco) |
| 4 | 1744900000000 | AllowNullTenantInFuncionarios | ✅ `1744900000000-AllowNullTenantInFuncionarios.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 5 | 1745000000000 | RemoveUniqueCnpjFromEmpresas | ✅ `1745000000000-RemoveUniqueCnpjFromEmpresas.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 6 | 1745520000000 | EnableRowLevelSecurity | ✅ `1745520000000-EnableRowLevelSecurity.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 7 | 1745600000000 | TenantOnboardingV2 | ✅ `1745600000000-TenantOnboardingV2.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 8 | 1745700000000 | CreateSuperAdminIfMissing | ✅ `1745700000000-CreateSuperAdminIfMissing.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 9 | 1746180000000 | FixClienteCpfUniqueGlobal | ✅ `1746180000000-FixClienteCpfUniqueGlobal.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 10 | 1746614400000 | AddTemaPaginaEvento | ✅ `1746614400000-AddTemaPaginaEvento.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 11 | 1746816000000 | FixClienteTenantIdNullable | ✅ `1746816000000-FixClienteTenantIdNullable.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 12 | 1746960000000 | CreateLegalTables | ✅ `1746960000000-CreateLegalTables.ts` | database/migrations/ | — | ✅ Aplicada + Oficial |
| 13 | 1746970000000 | AddLegalIndexesAndColumns | ✅ `1746970000000-AddLegalIndexesAndColumns.ts` | database/migrations/ | — | ✅ Aplicada + Oficial (⚠️ duplicata em src/migrations/) |

---

## 🔍 SEÇÃO 2 — Migrations no Repo NÃO Aplicadas (28 arquivos em pastas congeladas)

Nenhuma dessas migrations está registrada no banco. **São seguras para arquivar.**

### src/migrations/ (6 arquivos)

| Timestamp | Nome | Status no Banco | Risco | Recomendação |
|-----------|------|-----------------|-------|--------------|
| 1709380000000 | EnforceMultiTenantIsolation | ❌ NÃO no banco | 🟢 Baixo | Arquivar em `applied/` ou excluir |
| 1734550000000 | AddTenantIdToRefreshTokens | ❌ NÃO no banco | 🟢 Baixo | Arquivar |
| 1746970000000 | **AddLegalIndexesAndColumns** | ✅ No banco (via pasta oficial) | 🔴 **DUPLICATA** | **Remover este arquivo** |
| 1765391239827 | AddDatabaseIndexes | ❌ NÃO no banco | 🟢 Baixo | Arquivar |
| 1765737504053 | AddOnDeleteCascadeToFuncionarioRelations | ❌ NÃO no banco | 🟢 Baixo | Arquivar |
| 1766186930942 | FixFuncionarioEmailUniquePerTenant | ❌ NÃO no banco | 🟢 Baixo | Arquivar |
| 1766250000000 | SyncPlanFeaturesWithCode | ❌ NÃO no banco | 🟢 Baixo | Arquivar |

### migrations_backup/ e migrations_old/ (35 arquivos)

Todos os timestamps dessas pastas **não constam na tabela `migrations` do banco de produção.**

| Range de Timestamps | Pasta | Qtd | Status no Banco | Conclusão |
|--------------------|-------|-----|-----------------|-----------|
| 1700000000000 – 1733838000000 | migrations_backup/ | 4 | ❌ NÃO no banco | Foram substituídas/reescritas |
| 1759808901232 – 1760100000000 | migrations_backup/ | 8 | ❌ NÃO no banco | Foram substituídas |
| 1765461300000 – 1765468000000 | migrations_backup/ | 8 | ❌ NÃO no banco | Substituídas pela pasta oficial |
| 1730760000000 – 1731363600000 | migrations_old/ | 8 | ❌ NÃO no banco | Antigas, nunca aplicadas ou substituídas |

---

## 🔴 SEÇÃO 3 — Investigação Especial: 3 Órfãs no Banco

Estas migrations estão aplicadas em produção mas **não têm arquivo na pasta oficial**:

### 1. `1707660000000 - AddMissingCargoEnumValues`

| Campo | Valor |
|-------|-------|
| **Timestamp** | 1707660000000 |
| **No banco** | ✅ Aplicada |
| **Arquivo oficial** | ❌ Não encontrado |
| **Buscar em** | `migrations_backup/`, `migrations_old/`, git history |
| **Risco** | 🟡 Médio — Schema já aplicado, mas sem rastreabilidade |

### 2. `1709766000000 - MultiTenantFKsAndConstraints`

| Campo | Valor |
|-------|-------|
| **Timestamp** | 1709766000000 |
| **No banco** | ✅ Aplicada |
| **Arquivo oficial** | ❌ Não encontrado |
| **Buscar em** | `migrations_backup/`, git history |
| **Risco** | 🟡 Médio — Envolve FKs e constraints multi-tenant |

### 3. `1743868800000 - MakeEmpresaIdNullableInPontosEntrega`

| Campo | Valor |
|-------|-------|
| **Timestamp** | 1743868800000 |
| **No banco** | ✅ Aplicada |
| **Arquivo oficial** | ❌ Não encontrado |
| **Buscar em** | `migrations_backup/`, git history |
| **Risco** | 🟢 Baixo — Schema simples (nullable column) |

**Ação para as 3 órfãs:**
```bash
# Buscar no git history
git log --all --oneline -- backend/src/database/migrations/*1707660000000*
git log --all --oneline -- backend/src/database/migrations/*1709766000000*
git log --all --oneline -- backend/src/database/migrations/*1743868800000*
```

---

## 🔴 SEÇÃO 4 — Duplicata 1746970000000

**Situação confirmada:**
- `database/migrations/1746970000000-AddLegalIndexesAndColumns.ts` → ✅ **Aplicada no banco**
- `src/migrations/1746970000000-AddLegalIndexesAndColumns.ts` → 🚫 **Duplicata na pasta congelada**

**Ação imediata na Fase 3C:** Remover ou arquivar `src/migrations/1746970000000-AddLegalIndexesAndColumns.ts`.

---

## 🎯 Recomendações para Fase 3C (Ordenadas por Prioridade)

### Prioridade 1 — 🔴 URGENTE: Resolver Duplicata

1. Comparar hashes dos dois arquivos `1746970000000-AddLegalIndexesAndColumns.ts`
2. Se idênticos: **deletar** `src/migrations/1746970000000-AddLegalIndexesAndColumns.ts`
3. Se diferentes: investigar qual foi efetivamente aplicada (a pasta oficial é a correta)

### Prioridade 2 — 🟡 ALTA: Recuperar Órfãs do Banco

Para as 3 migrations aplicadas no banco mas sem arquivo:
1. `git log --all --oneline` para localizar nos commits anteriores
2. Se encontradas: copiar para `database/migrations/` com comentário de recuperação
3. Se não encontradas: criar arquivo documentando apenas o schema (sem `up()` ativo)

### Prioridade 3 — 🟢 MÉDIA: Arquivar Pastas Congeladas

28 migrations nas pastas congeladas **não estão no banco**:
- Mover para `migrations_backup/archived/` ou `migrations_old/archived/`
- Não deletar ainda — manter rastreabilidade

---

## ✅ Checklist de Segurança (Fase 3C)

- [ ] Backup do banco antes de qualquer ação
- [ ] Nenhuma migration executada nesta fase
- [ ] Apenas arquivos movidos/renomeados
- [ ] git commit para cada ação

---

**Relatório gerado por:** IA - Fase 3B (dados reais via SSH)  
**Data:** 2026-05-09  
**Banco consultado:** `pubsystem` @ Oracle VM 134.65.248.235  
**Query executada:** `SELECT timestamp, name FROM migrations ORDER BY timestamp ASC;`  
**Resultado:** 13 rows

---

## 📚 Referências

- `docs/database/migration-registry.md` — Registro completo
- `docs/database/migration-consolidation-plan.md` — Plano de consolidação
- `docs/database/migration-freeze-policy.md` — Política de congelamento

