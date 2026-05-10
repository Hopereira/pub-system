# Log de Arquivos Removidos/Arquivados — Fase 12

**Data:** 2026-05-09  
**Fase:** 12 — Limpeza Real de Arquivos Mortos, Duplicados e Legados  
**Validação pós-limpeza:** ✅ tsc backend OK | ✅ tsc frontend OK | ✅ 382 testes OK

---

## 1. Duplicatas Deletadas da Raiz (13 arquivos)

Cópias exatas já existiam em `scripts/tests/`. As da raiz foram removidas.

| Arquivo | Motivo | Substituto |
|---|---|---|
| `test-cache-validation.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-cache-validation.ps1` |
| `test-invalidacao-cache-demo.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-invalidacao-cache-demo.ps1` |
| `test-medalhas.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-medalhas.ps1` |
| `test-sprint-2-1.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-sprint-2-1.ps1` |
| `test-sprint-2-2-cache-invalidation.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-sprint-2-2-cache-invalidation.ps1` |
| `test-sprint-3-4-completo.ps1` | Duplicata de `scripts/tests/` | `scripts/tests/test-sprint-3-4-completo.ps1` |
| `test_ambientes.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_ambientes.json` |
| `test_mesas.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_mesas.json` |
| `test_produtos.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_produtos.json` |
| `test_produtos_1.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_produtos_1.json` |
| `test_produtos_2.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_produtos_2.json` |
| `test_produtos_page2.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_produtos_page2.json` |
| `test_produtos_preco.json` | Duplicata de `scripts/tests/` | `scripts/tests/test_produtos_preco.json` |

---

## 2. Scripts Operacionais Arquivados (9 arquivos)

Movidos de `/` → `archive/scripts/`. Não referenciados pelo README.md ou CI/CD ativos.

| Arquivo | Motivo |
|---|---|
| `aplicar-expiracao-4h.ps1` | Script de sprint antigo, não referenciado |
| `executar-migration-avaliacao.ps1` | Script avulso de migration, superado |
| `executar-migration-tempo.ps1` | Script avulso de migration, superado |
| `instalar-dependencias.ps1` | Setup helper antigo (README usa `docker compose up`) |
| `reset-sistema.ps1` | Helper de reset de dev, não referenciado |
| `docker-rebuild.ps1` | Helper Docker antigo, não referenciado |
| `docker-start.ps1` | Helper Docker antigo, não referenciado |
| `setup.ps1` | Setup antigo, substituído por `docker compose up` |
| `verify-setup.ps1` | Verificação antiga, não referenciada no README atual |

---

## 3. Migrations Órfãs Arquivadas

### 3.1 `backend/src/migrations/` → `archive/migrations/src-migrations/` (6 arquivos)

**Motivo:** Este diretório NUNCA foi carregado pelo TypeORM. O `data-source.ts` carrega de
`src/database/migrations/`. Estes arquivos eram de uma estrutura anterior e nunca foram executados.

| Arquivo |
|---|
| `1709380000000-EnforceMultiTenantIsolation.ts` |
| `1734550000000-AddTenantIdToRefreshTokens.ts` |
| `1765391239827-AddDatabaseIndexes.ts` |
| `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts` |
| `1766186930942-FixFuncionarioEmailUniquePerTenant.ts` |
| `1766250000000-SyncPlanFeaturesWithCode.ts` |

### 3.2 `backend/src/database/migrations_backup/` → `archive/migrations/migrations_backup/` (25+ arquivos)

**Motivo:** Já era um diretório de backup nomeado como tal. Não carregado pelo TypeORM.

### 3.3 `backend/src/database/migrations_old/` → `archive/migrations/migrations_old/` (9 arquivos)

**Motivo:** Diretório de migrations antigas explicitamente chamado de `_old`. Não carregado pelo TypeORM.

---

## 4. Módulo Órfão Arquivado

### `backend/src/modulos/estabelecimento/` → `archive/backend/modulos/estabelecimento/`

| Arquivo | Motivo |
|---|---|
| `entities/layout-estabelecimento.entity.ts` | Entidade sem módulo, service ou controller. Não injetada em nenhum repositório. Tabela `layouts_estabelecimento` permanece no banco intacta. |

---

## 5. Documentação Reorganizada (sem deleção)

### 5.1 Movidos para `docs/archive/`
- `AUDIT_REPORT.md`
- `auditoria-producao-fase-0.md`
- `auditoria-roles-cozinha.md`
- `relatorios/` (22 arquivos históricos de sprint) → `docs/archive/relatorios/`

### 5.2 Movidos para subpastas corretas
| Arquivo | De | Para |
|---|---|---|
| `LGPD_COMPLIANCE_REPORT.md` | `docs/` | `docs/legal/` |
| `LGPD_CORRECAO_CIRURGICA.md` | `docs/` | `docs/legal/` |
| `enterprise.md` | `docs/` | `docs/architecture/` |
| `scalability.md` | `docs/` | `docs/architecture/` |
| `scale-plan.md` | `docs/` | `docs/architecture/` |
| `load-testing.md` | `docs/` | `docs/observability/` |
| `observability.md` | `docs/` | `docs/observability/` |
| `operations.md` | `docs/` | `docs/operations/` |
| `performance-monitoring.md` | `docs/` | `docs/operations/` |
| `performance.md` | `docs/` | `docs/operations/` |
| `production-db-checklist.md` | `docs/` | `docs/database/` |
| `production-readiness.md` | `docs/` | `docs/deploy/` |
| `security-hardening.md` | `docs/` | `docs/security/` |
| `tenant-onboarding-refactor.md` | `docs/` | `docs/onboarding/` |
| `2026-04-01/` | `docs/` | `docs/sessions/` |
| `2026-04-02/` | `docs/` | `docs/sessions/` |

---

## 6. Resumo Final

| Categoria | Qtd | Ação |
|---|---|---|
| Duplicatas removidas | 13 | Deletado (cópia em scripts/tests/) |
| Scripts operacionais raiz | 9 | Arquivado em archive/scripts/ |
| Migrations orphãs (src/migrations) | 6 | Arquivado |
| Migrations backup/old | ~37 | Arquivado |
| Módulo orphão | 1 entidade | Arquivado |
| Docs reorganizados | ~38 arquivos/dirs | Movido para subpastas corretas |
| **Total** | **~104** | — |

## 7. Impacto em Produção

- ✅ Zero migrations executadas
- ✅ Zero schema alterado  
- ✅ Zero código de produção removido
- ✅ TypeScript backend: sem erros
- ✅ TypeScript frontend: sem erros
- ✅ 382 testes passando (32 suites)
- ✅ data-source.ts carrega de `database/migrations/` — intacto
- ✅ TypeORM entity glob — `layouts_estabelecimento` não carregada (entidade removida, tabela DB intacta)
