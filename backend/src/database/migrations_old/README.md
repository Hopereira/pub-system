# ⚠️ PASTA CONGELADA - NÃO USAR

**Status:** CONGELADA desde 2026-05-09  
**Motivo:** Consolidação de migrations - Fase 3A  
**Conteúdo:** Migrations legadas (muito antigas)

---

## 🚫 PROIBIDO

- ❌ Criar novas migrations nesta pasta
- ❌ Mover migrations para cá (use `applied/` ou `archived/`)
- ❌ Modificar migrations existentes
- ❌ Executar migrations desta pasta (provavelmente já aplicadas)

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

### Se precisar arquivar uma migration legada:

Mova para a subpasta `archived/` (criar se não existir):
```
backend/src/database/migrations_old/archived/
```

---

## 📋 Histórico desta Pasta

Esta pasta contém **8 migrations legadas** de períodos anteriores do projeto.

**Migrations presentes:**
- `1730760000000-CreateTurnoFuncionarioTable.ts`
- `1730927000000-AddEntregaFieldsToItemPedido.ts`
- `1730928000000-AddStatusToFuncionario.ts`
- `1730938000000-AddTimestampsAndResponsaveis.ts`
- `1730990000000-AddFluxoGarcomCompleto.ts`
- `1731000000000-AddAmbienteEPontoEntregaToCliente.ts`
- `1731000000001-CreateMedalhasTables.ts`
- `1731363600000-CreateRetiradaItensTable.ts`

**Status:** Provavelmente já aplicadas em produção (timestamps antigos).

---

## 📚 Documentação

- Registro completo: `docs/database/migration-registry.md`
- Plano de consolidação: `docs/database/migration-consolidation-plan.md`
- Política de congelamento: `docs/database/migration-freeze-policy.md`

---

## 🔒 Invariantes de Segurança

- NUNCA apagar migrations sem certeza absoluta
- NUNCA renomear arquivos (quebra histórico do TypeORM)
- NUNCA executar migrations legadas sem validar no banco primeiro
- SEMPRE verificar tabela `migrations` do banco antes de qualquer ação
- SEMPRE consultar `docs/database/migration-registry.md`

---

**Congelado por:** IA - Fase 3A Auditoria  
**Data:** 2026-05-09
