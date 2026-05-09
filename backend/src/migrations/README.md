# ⚠️ PASTA CONGELADA - NÃO USAR

**Status:** CONGELADA desde 2026-05-09  
**Motivo:** Consolidação de migrations - Fase 3A

---

## 🚫 PROIBIDO

- ❌ Criar novas migrations nesta pasta
- ❌ Mover migrations para cá
- ❌ Modificar migrations existentes
- ❌ Executar migrations desta pasta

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

---

## 📋 Histórico desta Pasta

Esta pasta contém **6 migrations legadas** que estão sendo avaliadas para consolidação.

**Migrations presentes:**
- `1709380000000-EnforceMultiTenantIsolation.ts`
- `1734550000000-AddTenantIdToRefreshTokens.ts`
- `1765391239827-AddDatabaseIndexes.ts`
- `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts`
- `1766186930942-FixFuncionarioEmailUniquePerTenant.ts`
- `1766250000000-SyncPlanFeaturesWithCode.ts`

**⚠️ ATENÇÃO:** Existe uma migration duplicada com timestamp `1746970000000` na pasta oficial. Consulte o registro antes de qualquer ação.

---

## 📚 Documentação

- Registro completo: `docs/database/migration-registry.md`
- Plano de consolidação: `docs/database/migration-consolidation-plan.md`
- Política de congelamento: `docs/database/migration-freeze-policy.md`

---

## 🔒 Invariantes de Segurança

- NUNCA apagar migrations desta pasta sem aprovação do DBA
- NUNCA renomear arquivos (quebra histórico do TypeORM)
- NUNCA alterar timestamps
- SEMPRE consultar `docs/database/migration-registry.md` antes de tocar

---

**Congelado por:** IA - Fase 3A Auditoria  
**Data:** 2026-05-09
