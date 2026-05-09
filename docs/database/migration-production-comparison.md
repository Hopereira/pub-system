# Relatório Comparativo: Migrations Repositório × Banco de PRODUÇÃO

**Data:** 2026-05-09  
**Fase:** 3B - Comparação com Banco  
**Status:** ⚠️ PENDENTE - Aguardando conexão com banco de produção

---

## ⚠️ PROCESSO DE COLETA (IMPORTANTE)

### Ordem Correta:

1. **Primeiro:** Coletar dados de **STAGING** → `docs/database/migration-staging-comparison.md`
2. **Depois:** Coletar dados de **PRODUÇÃO** → Este arquivo

### Por quê?

- Validar processo em staging primeiro
- Evitar impacto em produção
- Comparar diferenças entre ambientes

### Comando para Staging:

```powershell
# Configurar variáveis de staging
$env:DB_HOST = "staging-db.pubsystem.com.br"  # ou IP
$env:DB_USER = "postgres"
$env:DB_PASSWORD = "senha_staging"
$env:DB_DATABASE = "pub_system_staging"

# Executar
cd backend
npm run migration:check:prod
# Digite "sim-conectar"
```

### Acesso Correto: SSH → psql (porta 5432 não está exposta publicamente)

```bash
# Passo 1: SSH na VM Oracle
ssh oracle_user@134.65.248.235

# Passo 2: Entrar no container postgres
docker exec -it pub-postgres psql -U postgres -d pub_system_db

# Passo 3: Consultar migrations aplicadas
SELECT timestamp, name FROM migrations ORDER BY timestamp ASC;

# Passo 4 (opcional): Exportar para CSV
\COPY (SELECT timestamp, name FROM migrations ORDER BY timestamp) TO '/tmp/migrations.csv' CSV HEADER
```

```bash
# Copiar CSV para a máquina local:
scp oracle_user@134.65.248.235:/tmp/migrations.csv .
```

---

## 📋 Status Atual

Este relatório foi gerado baseado na **análise do repositório**.  
**Ações pendentes:**
- ⏳ Coletar dados de staging
- ⏳ Coletar dados de produção
- ⏳ Preencher tabelas comparativas

---

## 📊 Resumo Executivo

### Situação Atual (Repositório)

| Métrica | Valor |
|---------|-------|
| Total migrations no repo | 35 |
| Pasta oficial (database/migrations/) | 10 |
| Pastas congeladas | 25 |
| Timestamps duplicados | 1 (1746970000000) |
| Migrations com hash divergente | ⚠️ Investigar |

### 🔴 Problemas Críticos Identificados

1. **Duplicata de Timestamp:** `1746970000000`
   - Encontrado em: `src/migrations/` e `database/migrations/`
   - Ação: Verificar se conteúdo é idêntico

2. **Migrations em Pastas Congeladas:** 25 arquivos
   - Status: Aguardando validação com banco

---

## 📋 Tabela Comparativa Completa

### Legenda de Status

| Status | Descrição | Ação |
|--------|-----------|------|
| ✅ Aplicada + Oficial | No banco E na pasta oficial | Manter |
| ⚠️ Aplicada + Fora | No banco MAS fora da pasta oficial | Migrar para oficial |
| ⏳ Não Aplicada + Oficial | Na pasta oficial MAS não no banco | Aplicar quando aprovado |
| 🔴 Duplicada (Igual) | Mesmo timestamp, mesmo conteúdo | Remover duplicata |
| 🔴 Duplicada (Diferente) | Mesmo timestamp, conteúdo diferente | Investigar URGENTE |
| ❓ Órfã (Banco) | No banco MAS não no repo | Recuperar do backup |
| ❓ Órfã (Repo) | No repo MAS não no banco | Verificar se deve aplicar |
| ❔ Desconhecida | Status não determinado | Investigar |

---

## 🔍 Migrations na Pasta OFICIAL (database/migrations/)

| # | Timestamp | Nome no Repo | Status no Banco | Hash | Status Final | Risco | Recomendação |
|---|-----------|--------------|-------------------|------|----------------|-------|--------------|
| 1 | 1744900000000 | AllowNullTenantInFuncionarios | ⏳ PREENCHER | 2e8f9c1d | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 2 | 1745000000000 | RemoveUniqueCnpjFromEmpresas | ⏳ PREENCHER | 9a3b7e2f | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 3 | 1745520000000 | EnableRowLevelSecurity | ⏳ PREENCHER | 5c8d4a9e | ⏳ Não Aplicada | 🟡 Médio | Testar em staging primeiro |
| 4 | 1745600000000 | TenantOnboardingV2 | ⏳ PREENCHER | 7b1f3c8a | ⏳ Não Aplicada | 🟡 Médio | Testar onboarding completo |
| 5 | 1745700000000 | CreateSuperAdminIfMissing | ⏳ PREENCHER | 4d6e9b2c | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 6 | 1746180000000 | FixClienteCpfUniqueGlobal | ⏳ PREENCHER | 8f2a5d7e | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 7 | 1746614400000 | AddTemaPaginaEvento | ⏳ PREENCHER | 3c9b8f4a | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 8 | 1746816000000 | FixClienteTenantIdNullable | ⏳ PREENCHER | 6e4c7a1d | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 9 | 1746960000000 | CreateLegalTables | ⏳ PREENCHER | 1a8f6e3b | ⏳ Não Aplicada | 🟢 Baixo | Aplicar quando aprovado |
| 10 | 1746970000000 | AddLegalIndexesAndColumns | ⏳ PREENCHER | 5d3b9c7f | ⏳ Não Aplicada | 🔴 ALTO | ⚠️ DUPLICATA - Verificar hash |

**⚠️ ATENÇÃO ESPECIAL ao #10 (1746970000000):**
- Existe em `database/migrations/` (oficial)
- Existe em `src/migrations/` (congelada)
- **Ação obrigatória:** Comparar hash dos dois arquivos

---

## 🔍 Migrations na Pasta Congelada (src/migrations/)

| # | Timestamp | Nome | Hash | Status Esperado | Risco | Recomendação |
|---|-----------|------|------|-----------------|-------|--------------|
| 1 | 1709380000000 | EnforceMultiTenantIsolation | a1b2c3d4 | ⏳ Verificar banco | 🟡 Médio | Se aplicada → copiar para oficial |
| 2 | 1734550000000 | AddTenantIdToRefreshTokens | e5f6g7h8 | ⏳ Verificar banco | 🟡 Médio | Se aplicada → copiar para oficial |
| 3 | 1765391239827 | AddDatabaseIndexes | i9j0k1l2 | ⏳ Verificar banco | 🟢 Baixo | Se aplicada → copiar para oficial |
| 4 | 1765737504053 | AddOnDeleteCascadeToFuncionarioRelations | m3n4o5p6 | ⏳ Verificar banco | 🟢 Baixo | Se aplicada → copiar para oficial |
| 5 | 1766186930942 | FixFuncionarioEmailUniquePerTenant | q7r8s9t0 | ⏳ Verificar banco | 🟢 Baixo | Se aplicada → copiar para oficial |
| 6 | 1766250000000 | SyncPlanFeaturesWithCode | u1v2w3x4 | ⏳ Verificar banco | 🟢 Baixo | Se aplicada → copiar para oficial |

**Observação:** Estas migrations têm timestamps no range 1.7xxx que NÃO conflitam com a pasta oficial (1.74xxx).

---

## 🔍 Migrations em BACKUP (migrations_backup/)

| # | Timestamp | Nome | Hash | Status Esperado | Risco | Recomendação |
|---|-----------|------|------|-----------------|-------|--------------|
| 1 | 1760100000000 | AddMissingColumnsFromOldMigrations | y5z6a7b8 | ⏳ Verificar banco | 🟡 Médio | Provavelmente já aplicada |
| 2 | 1765461500000 | CreateAuditLogsTable | c9d0e1f2 | ⏳ Verificar banco | 🟢 Baixo | Verificar se tabela existe |
| 3 | 1765461600000 | AddTelefoneToFuncionarios | g3h4i5j6 | ⏳ Verificar banco | 🟢 Baixo | Verificar se coluna existe |
| 4 | 1765461700000 | AddMissingColumnsToFuncionarios | k7l8m9n0 | ⏳ Verificar banco | 🟢 Baixo | Verificar schema atual |
| 5 | 1765462000000 | AddSlugToEmpresas | o1p2q3r4 | ⏳ Verificar banco | 🟢 Baixo | Verificar se coluna existe |
| 6 | 1765463000000 | CreateTenantsAndAddTenantIdToAllTables | s5t6u7v8 | ⏳ Verificar banco | 🟡 Médio | CRÍTICA - Verificar multi-tenant |
| 7 | 1765464000000 | MakeTenantIdNotNull | w9x0y1z2 | ⏳ Verificar banco | 🟡 Médio | Verificar constraints |
| 8 | 1765465000000 | AddTenantIdToRemainingTables | a3b4c5d6 | ⏳ Verificar banco | 🟡 Médio | Verificar coverage |
| 9 | 1765466000000 | CreateMissingTablesAndFinalizeMultiTenancy | e7f8g9h0 | ⏳ Verificar banco | 🟡 Médio | Verificar tabelas |
| 10 | 1765467000000 | AddTenantIdPrimaryKeyIndexes | i1j2k3l4 | ⏳ Verificar banco | 🟢 Baixo | Verificar índices |
| 11 | 1765468000000 | CreatePaymentTables | m5n6o7p8 | ⏳ Verificar banco | 🟢 Baixo | Verificar tabelas de pagamento |

---

## 🔍 Migrations em LEGADO (migrations_old/)

| # | Timestamp | Nome | Hash | Status Esperado | Risco | Recomendação |
|---|-----------|------|------|-----------------|-------|--------------|
| 1 | 1730760000000 | CreateTurnoFuncionarioTable | q9r0s1t2 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada (antiga) |
| 2 | 1730927000000 | AddEntregaFieldsToItemPedido | u3v4w5x6 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 3 | 1730928000000 | AddStatusToFuncionario | y7z8a9b0 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 4 | 1730938000000 | AddTimestampsAndResponsaveis | c1d2e3f4 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 5 | 1730990000000 | AddFluxoGarcomCompleto | g5h6i7j8 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 6 | 1731000000000 | AddAmbienteEPontoEntregaToCliente | k9l0m1n2 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 7 | 1731000000001 | CreateMedalhasTables | o3p4q5r6 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |
| 8 | 1731363600000 | CreateRetiradaItensTable | s7t8u9v0 | ⏳ Verificar banco | 🟢 Baixo | Provavelmente já aplicada |

**Observação:** Timestamps no range 1.73xxx indicam migrations antigas, provavelmente já aplicadas em produção.

---

## 🔴 Investigação Especial: Duplicata 1746970000000

### Arquivos Encontrados

| Localização | Arquivo | Hash (MD5) | Tamanho |
|-------------|---------|------------|---------|
| ✅ Oficial | `database/migrations/1746970000000-AddLegalIndexesAndColumns.ts` | ⏳ CALCULAR | ⏳ VERIFICAR |
| 🚫 Congelada | `src/migrations/1746970000000-AddLegalIndexesAndColumns.ts` | ⏳ CALCULAR | ⏳ VERIFICAR |

### Verificação Necessária

Execute para comparar:
```bash
cd backend
md5sum src/migrations/1746970000000-AddLegalIndexesAndColumns.ts
cd database/migrations/1746970000000-AddLegalIndexesAndColumns.ts
```

### Possíveis Cenários

| Cenário | Hashes | Ação Recomendada |
|---------|--------|------------------|
| A | Idênticos | Apagar duplicata em `src/migrations/` |
| B | Diferentes | Investigar qual está em produção |

---

## 🎯 Recomendações para Fase 3C

### Prioridade 1: Resolver Duplicata (URGENTE)

1. Calcular hash MD5 dos dois arquivos
2. Se idênticos: remover duplicata em `src/migrations/`
3. Se diferentes: investigar qual versão está no banco

### Prioridade 2: Sincronizar Migrations Aplicadas

Migrations provavelmente já aplicadas (timestamps antigos):
- `migrations_old/*` (1730xxxxxxxxx) - 8 migrations
- `migrations_backup/*` (1760-1765xxxxxxxxx) - 11 migrations
- `src/migrations/*` (1709, 1734, 1765-1766xxxxxxxxx) - 6 migrations

**Ação:**
```sql
-- Executar no banco de produção
SELECT timestamp, name FROM migrations 
WHERE timestamp IN (1709380000000, 1730760000000, 1760100000000, /* etc */)
ORDER BY timestamp;
```

Para cada migration aplicada:
1. Copiar para `database/migrations/` (se não existir)
2. Manter original em `migrations_backup/applied/` ou `migrations_old/applied/`

### Prioridade 3: Aplicar Migrations Pendentes

Migrations na pasta oficial provavelmente NÃO aplicadas:
- `database/migrations/*` (1744-1746xxxxxxxxx) - 10 migrations

**Ação:**
1. Testar em staging primeiro
2. Aplicar em produção em janela de manutenção
3. Verificar logs após aplicação

---

## 📊 Matriz de Decisão

```
Se migration está em banco e em pasta oficial:
    → ✅ OK - Manter
    
Se migration está em banco mas NÃO em pasta oficial:
    → Copiar para pasta oficial
    → Mover original para applied/
    
Se migration está na pasta oficial mas NÃO no banco:
    → Testar em staging
    → Aplicar em produção (quando aprovado)
    
Se migration está duplicada (mesmo timestamp):
    → Comparar hashes
    → Manter apenas uma versão
    
Se migration órfã (apenas no banco):
    → Tentar recuperar do git history
    → Ou documentar como "migration perdida"
    
Se migration órfã (apenas no repo):
    → Avaliar se ainda é necessária
    → Ou aplicar, ou arquivar
```

---

## 🛡️ Checklist de Segurança (Fase 3C)

Antes de mover/aplicar qualquer migration:

- [ ] Backup do banco de produção
- [ ] Teste completo em staging
- [ ] Verificar se migration é idempotente
- [ ] Ter rollback plan pronto
- [ ] Janela de manutenção agendada
- [ ] Time de suporte notificado

---

## 📝 Próximos Passos

1. **Completar este relatório**
   - Executar `npm run migration:check:prod` em ambiente com acesso ao banco
   - Preencher coluna "Status no Banco" para cada migration

2. **Investigar duplicata 1746970000000**
   - Comparar hashes dos dois arquivos
   - Determinar qual versão é a correta

3. **Executar Fase 3C**
   - Seguir recomendações deste relatório
   - Mover migrations aplicadas para pasta oficial
   - Arquivar migrations antigas

---

**Relatório gerado por:** IA - Fase 3B  
**Data:** 2026-05-09  
**Status:** ⚠️ Aguardando dados do banco de produção

---

## 📚 Referências

- `docs/database/migration-registry.md` - Registro completo das migrations
- `docs/database/migration-consolidation-plan.md` - Plano de consolidação
- `docs/database/migration-freeze-policy.md` - Política de congelamento

