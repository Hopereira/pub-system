# ⚠️ PASTA CONGELADA - NÃO USAR

**Status:** CONGELADA desde 2026-05-09  
**Motivo:** Consolidação de migrations - Fase 3A  
**Conteúdo:** Backups de migrations antigas

---

## 🚫 PROIBIDO

- ❌ Criar novas migrations nesta pasta
- ❌ Mover migrations para cá (use `applied/` ou `archived/`)
- ❌ Modificar migrations existentes
- ❌ Executar migrations desta pasta sem validação prévia

---

## ✅ O QUE FAZER

### Se precisar criar uma nova migration:

Use a pasta oficial:
```
backend/src/database/migrations/
```

Comando correto:
```bash
cd backend
npm run typeorm:migration:generate -- src/database/migrations/NomeDaMigration
```

### Se precisar arquivar uma migration já aplicada:

Mova para a subpasta `applied/` (criar se não existir):
```
backend/src/database/migrations_backup/applied/
```

---

## 📋 Histórico desta Pasta

Esta pasta contém **11 migrations de backup** que representam estado anterior do sistema.

**Migrations presentes:**
- `1760100000000-AddMissingColumnsFromOldMigrations.ts`
- `1765461500000-CreateAuditLogsTable.ts`
- `1765461600000-AddTelefoneToFuncionarios.ts`
- `1765461700000-AddMissingColumnsToFuncionarios.ts`
- `1765462000000-AddSlugToEmpresas.ts`
- `1765463000000-CreateTenantsAndAddTenantIdToAllTables.ts`
- `1765464000000-MakeTenantIdNotNull.ts`
- `1765465000000-AddTenantIdToRemainingTables.ts`
- `1765466000000-CreateMissingTablesAndFinalizeMultiTenancy.ts`
- `1765467000000-AddTenantIdPrimaryKeyIndexes.ts`
- `1765468000000-CreatePaymentTables.ts`

**Status:** Aguardando validação com tabela `migrations` do banco.

---

## 📚 Documentação

- Registro completo: `docs/database/migration-registry.md`
- Plano de consolidação: `docs/database/migration-consolidation-plan.md`
- Política de congelamento: `docs/database/migration-freeze-policy.md`

---

## 🔒 Invariantes de Segurança

- NUNCA apagar migrations sem backup do banco
- NUNCA renomear arquivos (quebra histórico)
- NUNCA executar migrations sem saber se já foram aplicadas
- SEMPRE verificar tabela `migrations` do banco antes de qualquer ação
- SEMPRE consultar `docs/database/migration-registry.md`

---

**Congelado por:** IA - Fase 3A Auditoria  
**Data:** 2026-05-09
