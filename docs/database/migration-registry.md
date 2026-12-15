# Registro de Migrations - Pub System

**Data:** 2026-05-09 (atualizado 2026-06-14)
**Fase:** 3 - Auditoria e Consolidação + Atualização pós-sprints ZD4  
**Status:** ✅ Mapeamento completo — 40 migrations oficiais

---

## 📁 Estrutura de Pastas de Migrations

```
backend/src/
├── migrations/                          ⚠️ LEGADO - NÃO OFICIAL
│   └── 6 arquivos .ts
│
├── database/
│   ├── migrations/                      ✅ OFICIAL (TypeORM config)
│   │   └── 10 arquivos .ts
│   ├── migrations_backup/               ⚠️ BACKUP - 10 arquivos
│   └── migrations_old/                  ⚠️ LEGADO - 8 arquivos
│
└── dist/src/migrations/                 🔧 BUILD OUTPUT (auto-gerado)
```

### Configuração TypeORM (Source of Truth)

**Arquivo:** `backend/src/database/data-source.ts`

```typescript
migrations: [
  path.join(__dirname, 'migrations', '**', '*.{ts,js}'),
],
```

**Resultado:** Pasta oficial é `backend/src/database/migrations`

---

## 📋 Tabela Completa de Migrations

### 1. Pasta: `backend/src/migrations/` (NÃO OFICIAL - Legado)

| # | Nome do Arquivo | Timestamp | Entidade/Tabela Afetada | Status | Risco |
|---|-----------------|-----------|------------------------|--------|-------|
| 1 | `1709380000000-EnforceMultiTenantIsolation.ts` | 1709380000000 | Multi-tenant (todas as tabelas) | 🔴 Duplicada | Alto |
| 2 | `1734550000000-AddTenantIdToRefreshTokens.ts` | 1734550000000 | refresh_tokens | 🔴 Duplicada | Alto |
| 3 | `1765391239827-AddDatabaseIndexes.ts` | 1765391239827 | Múltiplas tabelas | 🟡 Oficial | Médio |
| 4 | `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts` | 1765737504053 | funcionarios | 🟡 Oficial | Médio |
| 5 | `1766186930942-FixFuncionarioEmailUniquePerTenant.ts` | 1766186930942 | funcionarios | 🟡 Oficial | Médio |
| 6 | `1766250000000-SyncPlanFeaturesWithCode.ts` | 1766250000000 | plans | 🟡 Oficial | Médio |

**Observações:**
- ⚠️ Migrations 1-2 têm timestamps que NÃO existem na pasta oficial
- ⚠️ Migrations 3-6 têm timestamps que EXISTEM na pasta oficial (possíveis duplicatas)

---

### 2. Pasta: `backend/src/database/migrations/` (✅ OFICIAL)

| # | Nome do Arquivo | Timestamp | Entidade/Tabela Afetada | Status | Risco |
|---|-----------------|-----------|------------------------|--------|-------|
| 1 | `1707660000000-AddMissingCargoEnumValues.ts` | 1707660000000 | cargo enum (valores faltando) | ✅ Oficial | Baixo |
| 2 | `1709766000000-MultiTenantFKsAndConstraints.ts` | 1709766000000 | FKs e constraints multi-tenant | ✅ Oficial | Baixo |
| 3 | `1743868800000-MakeEmpresaIdNullableInPontosEntrega.ts` | 1743868800000 | pontos_entrega (empresa_id nullable) | ✅ Oficial | Baixo |
| 4 | `1744900000000-AllowNullTenantInFuncionarios.ts` | 1744900000000 | funcionarios | ✅ Oficial | Baixo |
| 5 | `1745000000000-RemoveUniqueCnpjFromEmpresas.ts` | 1745000000000 | empresas | ✅ Oficial | Baixo |
| 6 | `1745520000000-EnableRowLevelSecurity.ts` | 1745520000000 | RLS (todas as tabelas) | ✅ Oficial | Baixo |
| 7 | `1745600000000-TenantOnboardingV2.ts` | 1745600000000 | tenants, empresas | ✅ Oficial | Baixo |
| 8 | `1745700000000-CreateSuperAdminIfMissing.ts` | 1745700000000 | funcionarios | ✅ Oficial | Baixo |
| 9 | `1746180000000-FixClienteCpfUniqueGlobal.ts` | 1746180000000 | clientes | ✅ Oficial | Baixo |
| 10 | `1746614400000-AddTemaPaginaEvento.ts` | 1746614400000 | pagina_evento | ✅ Oficial | Baixo |
| 11 | `1746816000000-FixClienteTenantIdNullable.ts` | 1746816000000 | clientes | ✅ Oficial | Baixo |
| 12 | `1746960000000-CreateLegalTables.ts` | 1746960000000 | legal_acceptances, privacy_requests | ✅ Oficial | Baixo |
| 13 | `1746970000000-AddLegalIndexesAndColumns.ts` | 1746970000000 | privacy_requests, legal_acceptances | ✅ Oficial | Baixo |
| 14 | `1747400000000-CreateSupportTables.ts` | 1747400000000 | support_tickets, support_comments | ✅ Oficial | Baixo |
| 15 | `1747500000000-CreateClientErrorReports.ts` | 1747500000000 | client_error_reports | ✅ Oficial | Baixo |
| 16 | `1747600000000-CreateTenantTimelineEvents.ts` | 1747600000000 | tenant_timeline_events | ✅ Oficial | Baixo |
| 17 | `1747700000000-AddRequestIdSeveritySourceToAuditLogs.ts` | 1747700000000 | audit_logs (request_id, severity, source) | ✅ Oficial | Baixo |
| 18 | `1747800000000-CreateIncidentsTables.ts` | 1747800000000 | incidents, incident_events, incident_affected_tenants | ✅ Oficial | Baixo |
| 19 | `1747900000000-CreateBackupMonitorTables.ts` | 1747900000000 | backup_records, backup_validation_events | ✅ Oficial | Baixo |
| 20 | `1748000000000-NormalizeCozinhaToCozinheiro.ts` | 1748000000000 | cargo enum (COZINHA→COZINHEIRO) | ✅ Oficial | Baixo |
| 21 | `1748200000000-AuditLogSuperAdminFields.ts` | 1748200000000 | audit_logs (actor_id, reason) | ✅ Oficial | Baixo |
| 22 | `1748300000000-AddSlaFieldsToSupportTickets.ts` | 1748300000000 | support_tickets (SLA), super_admin_notifications | ✅ Oficial | Baixo |
| 23 | `1748400000000-TenantLifecycleFields.ts` | 1748400000000 | tenants (lifecycle_type, scheduled_deletion_at, suspended_at, suspension_reason) | ✅ Oficial | Baixo |
| 24 | `1748500000000-BackupRestoreTestFields.ts` | 1748500000000 | backup_records (restore_test_status, restore_test_at, restore_test_log) | ✅ Oficial | Baixo |
| 25 | `1748600000000-HardDeleteAuditActions.ts` | 1748600000000 | audit_logs enum (TENANT_HARD_DELETE_*) | ✅ Oficial | Baixo |
| 26 | `1748700000000-CreateSupportAttachments.ts` | 1748700000000 | support_attachments | ✅ Oficial | Baixo |
| 27 | `1748800000000-CreateTenantSupportNotifications.ts` | 1748800000000 | tenant_support_notifications | ✅ Oficial | Baixo |
| 28 | `1748900000000-CreateCommercialLeads.ts` | 1748900000000 | commercial_leads | ✅ Oficial | Baixo |
| 29 | `1748950000000-AddPublicFieldsToIncidents.ts` | 1748950000000 | incidents (is_public, published_at, public_summary, public_title) | ✅ Oficial | Baixo |
| 30 | `1749000000000-AddActionRouteToNotifications.ts` | 1749000000000 | super_admin_notifications (action_route) | ✅ Oficial | Baixo |
| 31 | `1749100000000-CreatePaymentConfigsAndHomologationStatus.ts` | 1749100000000 | payment_configs, homologation_status | ✅ Oficial | Baixo |
| 32 | `1749200000000-CreatePlansTable.ts` | 1749200000000 | plans | ✅ Oficial | Baixo |
| 33 | `1750900000000-AddFuncionarioStatusTrackingFields.ts` | 1750900000000 | funcionarios (status tracking) | ✅ Oficial | Baixo |
| 34 | `1750950000000-AddOperationalEventsAuditActions.ts` | 1750950000000 | audit_logs enum (operational events) | ✅ Oficial | Baixo |
| 35 | `1751000000000-AddRunbookFieldsToIncidents.ts` | 1751000000000 | incidents (runbook_slug, recommended_action) | ✅ Oficial | Baixo |
| 36 | `1751100000000-AddImpactFieldsToIncidents.ts` | 1751100000000 | incidents (impact_scope, acknowledged_at, +6 campos) | ✅ Oficial | Baixo |
| 37 | `1751150000000-AddExternalWebhooksAuditActions.ts` | 1751150000000 | audit_logs enum (webhook events) | ✅ Oficial | Baixo |
| 38 | `1751200000000-AlterIncidentSourceIdToVarchar.ts` | 1751200000000 | incidents (source_id varchar(255)) | ✅ Oficial | Baixo |
| 39 | `1751200000000-AddFinancialAnalyticsIndexes.ts` | 1751200000000 | índices para analytics financeiro | ✅ Oficial — exceção histórica congelada | Baixo |
| 40 | `1751300000000-EnhanceBackupLifecycleAndAudit.ts` | 1751300000000 | backup_records e audit_logs enum | ✅ Oficial — pendente de deploy | Baixo |
| Candidato OP41 | `1752700000000-ActivateLegalVersions11.ts` | 1752700000000 | ativa versões 1.1 de Termos e Privacidade | 🟡 Branch candidata; não aplicada nem confirmada em runtime | Médio |

**Total:** 40 migrations oficiais ativas no repositório (verificado em 2026-06-14).
O candidato OP41 acima não integra essa contagem e não constitui evidência de aplicação em produção.

### Exceção histórica congelada — timestamp `1751200000000`

As migrations `AlterIncidentSourceIdToVarchar` e `AddFinancialAnalyticsIndexes` compartilham
o mesmo timestamp. Como o sistema já está em produção e ambas podem estar registradas na
tabela `migrations`, seus nomes, classes e timestamps não devem ser alterados.

O comando `npm run migration:check` reconhece exclusivamente esse par como exceção histórica
permitida e bloqueia qualquer nova duplicata. A confirmação de quais nomes estão aplicados no
banco deve ser feita por consulta somente leitura à tabela `migrations` antes de qualquer ação futura.

---

### 3. Pasta: `backend/src/database/migrations_backup/` (⚠️ BACKUP)

| # | Nome do Arquivo | Timestamp | Entidade/Tabela Afetada | Status | Risco |
|---|-----------------|-----------|------------------------|--------|-------|
| 1 | `1760100000000-AddMissingColumnsFromOldMigrations.ts` | 1760100000000 | Múltiplas | 🔴 Backup | Alto |
| 2 | `1765461500000-CreateAuditLogsTable.ts` | 1765461500000 | audit_logs | 🔴 Backup | Alto |
| 3 | `1765461600000-AddTelefoneToFuncionarios.ts` | 1765461600000 | funcionarios | 🔴 Backup | Alto |
| 4 | `1765461700000-AddMissingColumnsToFuncionarios.ts` | 1765461700000 | funcionarios | 🔴 Backup | Alto |
| 5 | `1765462000000-AddSlugToEmpresas.ts` | 1765462000000 | empresas | 🔴 Backup | Alto |
| 6 | `1765463000000-CreateTenantsAndAddTenantIdToAllTables.ts` | 1765463000000 | tenants (todas) | 🔴 Backup | Alto |
| 7 | `1765464000000-MakeTenantIdNotNull.ts` | 1765464000000 | tenant_id NOT NULL | 🔴 Backup | Alto |
| 8 | `1765465000000-AddTenantIdToRemainingTables.ts` | 1765465000000 | tenant_id (todas) | 🔴 Backup | Alto |
| 9 | `1765466000000-CreateMissingTablesAndFinalizeMultiTenancy.ts` | 1765466000000 | Múltiplas tabelas | 🔴 Backup | Alto |
| 10 | `1765467000000-AddTenantIdPrimaryKeyIndexes.ts` | 1765467000000 | Índices multi-tenant | 🔴 Backup | Alto |
| 11 | `1765468000000-CreatePaymentTables.ts` | 1765468000000 | pagamentos | 🔴 Backup | Alto |

**Total:** 11 migrations em backup

---

### 4. Pasta: `backend/src/database/migrations_old/` (⚠️ LEGADO)

| # | Nome do Arquivo | Timestamp | Entidade/Tabela Afetada | Status | Risco |
|---|-----------------|-----------|------------------------|--------|-------|
| 1 | `1730760000000-CreateTurnoFuncionarioTable.ts` | 1730760000000 | turno_funcionario | 🔴 Legado | Alto |
| 2 | `1730927000000-AddEntregaFieldsToItemPedido.ts` | 1730927000000 | itens_pedido | 🔴 Legado | Alto |
| 3 | `1730928000000-AddStatusToFuncionario.ts` | 1730928000000 | funcionarios | 🔴 Legado | Alto |
| 4 | `1730938000000-AddTimestampsAndResponsaveis.ts` | 1730938000000 | Múltiplas tabelas | 🔴 Legado | Alto |
| 5 | `1730990000000-AddFluxoGarcomCompleto.ts` | 1730990000000 | Múltiplas (garçom) | 🔴 Legado | Alto |
| 6 | `1731000000000-AddAmbienteEPontoEntregaToCliente.ts` | 1731000000000 | clientes | 🔴 Legado | Alto |
| 7 | `1731000000001-CreateMedalhasTables.ts` | 1731000000001 | medalhas | 🔴 Legado | Alto |
| 8 | `1731363600000-CreateRetiradaItensTable.ts` | 1731363600000 | retirada_itens | 🔴 Legado | Alto |

**Total:** 8 migrations legadas

---

## 🔍 Análise de Duplicatas e Conflitos

### ⚠️ Timestamps Duplicados (RISCO CRÍTICO)

| Timestamp | Localização 1 | Localização 2 | Status |
|-----------|---------------|---------------|--------|
| 1745600000000 | `database/migrations/` | Nenhuma | ✅ OK |
| 1746970000000 | `database/migrations/` | `src/migrations/` | 🔴 DUPLICADA |

**Investigação necessária:**
- `1746970000000-AddLegalIndexesAndColumns.ts` existe em ambas as pastas
- Verificar se conteúdo é idêntico ou diferente

### ⚠️ Timestamps que Podem Conflitar

**Range 1.7xxx (migrations_backup):**
- `1765461500000` a `1765468000000` (8 migrations)
- Estas estão no backup, não na oficial

**Range 1.7xxx (src/migrations):**
- `1765391239827` a `1766250000000` (4 migrations)
- Estas estão em `src/migrations`, não em `database/migrations`

---

## 🎯 Recomendações por Migration

### Migrations Oficiais (✅ Manter em `database/migrations/`)

| Timestamp | Recomendação |
|-----------|--------------|
| 1744900000000-1746970000000 | Manter na pasta oficial. Já estão corretas. |

### Migrations Duplicadas (🔴 Investigar)

| Timestamp | Ação Necessária |
|-----------|-----------------|
| 1746970000000 | Comparar conteúdo entre `src/migrations/` e `database/migrations/`. Se idêntico: manter apenas na oficial. Se diferente: investigar qual está em produção. |

### Migrations em `src/migrations/` (🟡 Migrar ou Arquivar)

| Timestamp | Status na Oficial | Recomendação |
|-----------|-------------------|--------------|
| 1709380000000 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |
| 1734550000000 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |
| 1765391239827 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |
| 1765737504053 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |
| 1766186930942 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |
| 1766250000000 | Não existe | Verificar se aplicada em produção. Se sim: copiar para oficial. Se não: arquivar. |

### Migrations em `migrations_backup/` (⚠️ Arquivar)

Todas as 11 migrations em backup devem ser:
1. Comparadas com a tabela `migrations` do banco
2. Se já aplicadas: mover para `migrations_backup/applied/`
3. Se não aplicadas: avaliar se ainda são necessárias

### Migrations em `migrations_old/` (⚠️ Arquivar)

Todas as 8 migrations legadas devem ser:
1. Verificadas contra a tabela `migrations` do banco
2. Provavelmente já aplicadas (timestamp antigo)
3. Mover para `migrations_old/applied/` ou `migrations_old/archived/`

---

## 📊 Resumo Quantitativo

| Pasta | Quantidade | Status | Ação Futura |
|-------|------------|--------|-------------|
| `database/migrations/` | 10 | ✅ Oficial | Manter |
| `src/migrations/` | 6 | 🟡 Legado | Migrar ou Arquivar |
| `database/migrations_backup/` | 11 | ⚠️ Backup | Verificar e Arquivar |
| `database/migrations_old/` | 8 | ⚠️ Legado | Arquivar |
| **Total** | **35** | - | - |

---

## 🔒 Invariantes de Segurança (NÃO VIOLAR)

- ❌ **NUNCA** apagar migration com timestamp < timestamp mais recente em produção
- ❌ **NUNCA** renomear migration já aplicada
- ❌ **NUNCA** alterar conteúdo de migration já aplicada
- ❌ **NUNCA** mover migration sem verificar tabela `migrations` do banco
- ✅ **SEMPRE** fazer backup antes de qualquer movimentação
- ✅ **SEMPRE** documentar no git commit quando mover migration

---

## � Hashes MD5 (Fase 3B)

Hashes calculados para verificação de integridade:

### Pasta: `database/migrations/` (OFICIAL)

| Timestamp | Nome | Hash MD5 |
|-----------|------|----------|
| 1744900000000 | AllowNullTenantInFuncionarios | *calcular* |
| 1745000000000 | RemoveUniqueCnpjFromEmpresas | *calcular* |
| 1745520000000 | EnableRowLevelSecurity | *calcular* |
| 1745600000000 | TenantOnboardingV2 | *calcular* |
| 1745700000000 | CreateSuperAdminIfMissing | *calcular* |
| 1746180000000 | FixClienteCpfUniqueGlobal | *calcular* |
| 1746614400000 | AddTemaPaginaEvento | *calcular* |
| 1746816000000 | FixClienteTenantIdNullable | *calcular* |
| 1746960000000 | CreateLegalTables | *calcular* |
| 1746970000000 | AddLegalIndexesAndColumns | **⚠️ DUPLICATA - Verificar** |

### Pasta: `src/migrations/` (CONGELADA)

| Timestamp | Nome | Hash MD5 | Nota |
|-----------|------|----------|------|
| 1709380000000 | EnforceMultiTenantIsolation | *calcular* | Não existe na oficial |
| 1734550000000 | AddTenantIdToRefreshTokens | *calcular* | Não existe na oficial |
| 1765391239827 | AddDatabaseIndexes | *calcular* | Não existe na oficial |
| 1765737504053 | AddOnDeleteCascadeToFuncionarioRelations | *calcular* | Não existe na oficial |
| 1766186930942 | FixFuncionarioEmailUniquePerTenant | *calcular* | Não existe na oficial |
| 1766250000000 | SyncPlanFeaturesWithCode | *calcular* | Não existe na oficial |
| **1746970000000** | **AddLegalIndexesAndColumns** | **COMPARAR** | **⚠️ DUPLICATA** |

**⚠️ ATENÇÃO:** A migration `1746970000000-AddLegalIndexesAndColumns.ts` existe em ambas as pastas.  
**Ação:** Executar `npm run migration:check` para comparar hashes.

---

## 📚 Próximos Passos

1. Consulte: `docs/database/migration-consolidation-plan.md`
2. Complete: `docs/database/migration-staging-comparison.md` primeiro (staging)
3. Complete: `docs/database/migration-production-comparison.md` depois (produção)
4. Execute Fase 3C após aprovação

### Documentos Disponíveis

| Documento | Propósito | Status |
|-----------|-----------|--------|
| `migration-registry.md` | Registro completo das 35 migrations | ✅ Completo |
| `migration-freeze-policy.md` | Política de congelamento | ✅ Completo |
| `migration-consolidation-plan.md` | Plano de 5 fases | ✅ Completo |
| `migration-staging-comparison.md` | Dados reais de staging | ℹ️ Sem staging separado (mesmo banco) |
| `migration-production-comparison.md` | Dados reais de produção | ✅ Preenchido (13 rows, Fase 3B) |

---

**Fim do Registro de Migrations - Fase 3B.1**

---

## ✅ Estado Final — Pós Fase 3C (2026-05-09)

| Pasta | Arquivos | Status | Aplicadas no Banco |
|-------|----------|--------|--------------------|
| `database/migrations/` | **40** | ✅ OFICIAL | **39 confirmadas em produção; nova migration pendente de deploy** |
| `src/migrations/` | 6 | 🔒 Congelada | 0/6 |
| `migrations_backup/` | 25 (+2 em resolved-duplicates/) | 🔒 Congelada | 0/25 |
| `migrations_old/` | 8 | 🔒 Congelada | 0/8 |

**Duplicatas:** 1 exceção histórica congelada (`1751200000000`)
**Build:** ✅ exit 0  
**Sincronização banco ↔ repo:** ⚠️ 39 migrations confirmadas em produção; `1751300000000-EnhanceBackupLifecycleAndAudit.ts` é nova e só deve ser aplicada pelo deploy Blue-Green oficial.

---

## Histórico de Alterações

| Data | Ação | Responsável |
|------|------|-------------|
| 2026-05-09 | Criação do registro completo | IA |
| 2026-05-09 | Mapeamento de 35 migrations em 4 pastas | IA |
| 2026-05-09 | Adicionada seção de hashes MD5 (Fase 3B) | IA |
| 2026-05-09 | Fase 3B: dados reais do banco (13 migrations) | IA |
| 2026-05-09 | Fase 3B: 3 orphans recuperadas do git history | IA |
| 2026-05-09 | Fase 3C: duplicata 1760100000000 arquivada em resolved-duplicates/ | IA |
| 2026-05-15 | Atualização: +9 migrations oficiais (sprints suporte/incidentes/backup/audit/SLA) | IA |
| 2026-05-24 | Registry sincronizado com o código real após Fases 7–14. Total oficial: 30 migrations (+8 novas: TenantLifecycle, BackupRestoreTest, HardDeleteAudit, SupportAttachments, TenantSupportNotifications, CommercialLeads, PublicFieldsIncidents, ActionRouteNotifications) | IA |
| 2026-06-05 | Atualização pós-ZD4: +8 migrations novas (31-38). Total oficial: 38 (PaymentConfigs, PlansTable, FuncionarioStatusTracking, OperationalEventsAudit, RunbookFieldsIncidents, ImpactFieldsIncidents, ExternalWebhooksAudit, IncidentSourceIdVarchar) | IA |
| 2026-06-14 | Registrada a migration de índices financeiros como nº 39 e congelada a exceção histórica do timestamp `1751200000000`; novas duplicatas passam a ser bloqueadas pelo check local | Codex |
| 2026-06-14 | Consulta somente leitura em produção confirmou 39 registros e apenas a duplicata histórica esperada: `AddFinancialAnalyticsIndexes1751200000000` + `AlterIncidentSourceIdToVarchar1751200000000` | Codex |

