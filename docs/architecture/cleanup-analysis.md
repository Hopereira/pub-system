# Fase 12 — Análise de Limpeza do Repositório

**Data:** 2026-05-09  
**Auditor:** IA Sênior de Engenharia  
**Escopo:** Backend, Frontend, Docs, Scripts, Infra

---

## Legenda

| Status | Significado |
|--------|-------------|
| 🟢 REMOVER/ARQUIVAR AGORA | Seguro, confirmado como desnecessário |
| 🟡 ARQUIVAR DEPOIS | Investigar mais; mover para archive com cautela |
| 🔵 MANTER | Em uso ativo ou referenciado em produção |
| ⛔ NÃO TOCAR | Crítico para produção |

---

## 1. Raiz do Repositório

### 1.1 Arquivos de Teste Duplicados na Raiz

Estes arquivos existem **identicamente** (mesmos bytes) em `scripts/tests/`. As cópias na raiz são duplicatas.

| Arquivo Raiz | Cópia em | Status |
|---|---|---|
| `test-cache-validation.ps1` | `scripts/tests/test-cache-validation.ps1` | 🟢 REMOVER (duplicata) |
| `test-invalidacao-cache-demo.ps1` | `scripts/tests/test-invalidacao-cache-demo.ps1` | 🟢 REMOVER (duplicata) |
| `test-medalhas.ps1` | `scripts/tests/test-medalhas.ps1` | 🟢 REMOVER (duplicata) |
| `test-sprint-2-1.ps1` | `scripts/tests/test-sprint-2-1.ps1` | 🟢 REMOVER (duplicata) |
| `test-sprint-2-2-cache-invalidation.ps1` | `scripts/tests/test-sprint-2-2-cache-invalidation.ps1` | 🟢 REMOVER (duplicata) |
| `test-sprint-3-4-completo.ps1` | `scripts/tests/test-sprint-3-4-completo.ps1` | 🟢 REMOVER (duplicata) |
| `test_ambientes.json` | `scripts/tests/test_ambientes.json` | 🟢 REMOVER (duplicata) |
| `test_mesas.json` | `scripts/tests/test_mesas.json` | 🟢 REMOVER (duplicata) |
| `test_produtos.json` | `scripts/tests/test_produtos.json` | 🟢 REMOVER (duplicata) |
| `test_produtos_1.json` | `scripts/tests/test_produtos_1.json` | 🟢 REMOVER (duplicata) |
| `test_produtos_2.json` | `scripts/tests/test_produtos_2.json` | 🟢 REMOVER (duplicata) |
| `test_produtos_page2.json` | `scripts/tests/test_produtos_page2.json` | 🟢 REMOVER (duplicata) |
| `test_produtos_preco.json` | `scripts/tests/test_produtos_preco.json` | 🟢 REMOVER (duplicata) |

### 1.2 Artefatos CI na Raiz

| Arquivo | Motivo | Status |
|---|---|---|
| `repo.bundle` (~12 MB) | Artefato gerado pelo CI para deploy; gitignored (`*.bundle`); não deve estar no projeto | 🟢 DELETAR |

### 1.3 Scripts Operacionais na Raiz (candidatos a `archive/scripts/`)

Estes scripts NÃO são referenciados pelo README.md principal nem por CI/CD. São resquícios de desenvolvimento.

| Arquivo | Conteúdo | Status |
|---|---|---|
| `aplicar-expiracao-4h.ps1` | Script de migração de expiração | 🟢 ARQUIVAR em `archive/scripts/` |
| `executar-migration-avaliacao.ps1` | Script avulso de migration de avaliação | 🟢 ARQUIVAR em `archive/scripts/` |
| `executar-migration-tempo.ps1` | Script avulso de migration de tempo | 🟢 ARQUIVAR em `archive/scripts/` |
| `instalar-dependencias.ps1` | Setup helper antigo (README usa `docker compose up`) | 🟢 ARQUIVAR em `archive/scripts/` |
| `reset-sistema.ps1` | Reset de desenvolvimento | 🟢 ARQUIVAR em `archive/scripts/` |
| `docker-rebuild.ps1` | Helper de rebuild Docker | 🟢 ARQUIVAR em `archive/scripts/` |
| `docker-start.ps1` | Helper de start Docker | 🟢 ARQUIVAR em `archive/scripts/` |
| `setup.ps1` | Setup inicial (referenciado em docs antigos) | 🟡 ARQUIVAR com nota |
| `verify-setup.ps1` | Verificação de setup (referenciado em docs antigos) | 🟡 ARQUIVAR com nota |

### 1.4 Diretório `tests/perf/` na Raiz

O README cita `tests/` como "testes de carga" — é mantido mas pequeno. Verificar conteúdo.

---

## 2. Backend

### 2.1 `backend/src/migrations/` — Diretório Órfão

**Problema crítico:** O `data-source.ts` carrega migrations de `database/migrations/`. O diretório `src/migrations/` está em um caminho diferente e **NUNCA É CARREGADO** por nenhum script, comando TypeORM ou CI/CD.

Confirmação:
- `data-source.ts`: `migrations: [path.join(__dirname, 'migrations', ...)]` onde `__dirname` = `src/database`
- `typeorm:migration:run`: chama o runner seguro; `typeorm:migration:generate` e `typeorm:migration:show` são aliases explícitos do CLI
- `run-migrations.ts`: usa `path.join(__dirname, 'database', 'migrations')`

| Arquivo | Status |
|---|---|
| `1709380000000-EnforceMultiTenantIsolation.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |
| `1734550000000-AddTenantIdToRefreshTokens.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |
| `1765391239827-AddDatabaseIndexes.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |
| `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |
| `1766186930942-FixFuncionarioEmailUniquePerTenant.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |
| `1766250000000-SyncPlanFeaturesWithCode.ts` | 🟢 ARQUIVAR em `archive/migrations/src-migrations/` |

### 2.2 `backend/src/database/migrations_backup/` — Backup Já Existente

Já é uma pasta de backup, não está no caminho do TypeORM. 25+ arquivos que representam migrations antigas superadas pelas atuais.

| Diretório | Status |
|---|---|
| `database/migrations_backup/` | 🟢 MOVER para `archive/migrations/migrations_backup/` |
| `database/migrations_old/` | 🟢 MOVER para `archive/migrations/migrations_old/` |

### 2.3 `backend/src/modulos/estabelecimento/` — Módulo Órfão

**Problema:** Contém apenas `entities/layout-estabelecimento.entity.ts`. Não tem module, service, controller ou repositório injetado. Não é importado em nenhum outro módulo.

- TypeORM carrega a entidade via glob `**/*.entity.{ts,js}` — ao mover, a tabela `layouts_estabelecimento` permanece no banco (sem migração)
- Nenhum serviço usa o `LayoutEstabelecimento` entity
- O `mapa.dto.ts` define um `LayoutEstabelecimentoDto` próprio (classe separada, não importa o entity)

| Arquivo | Status |
|---|---|
| `modulos/estabelecimento/entities/layout-estabelecimento.entity.ts` | 🟢 ARQUIVAR em `archive/backend/modulos/estabelecimento/` |

---

## 3. Documentação

### 3.1 Arquivos Soltos na Raiz de `docs/`

| Arquivo | Destino Correto | Status |
|---|---|---|
| `docs/AUDIT_REPORT.md` | `docs/archive/` | 🟢 MOVER |
| `docs/LGPD_COMPLIANCE_REPORT.md` | `docs/legal/` | 🟢 MOVER |
| `docs/LGPD_CORRECAO_CIRURGICA.md` | `docs/legal/` | 🟢 MOVER |
| `docs/enterprise.md` | `docs/architecture/` | 🟢 MOVER |
| `docs/load-testing.md` | `docs/observability/` | 🟢 MOVER |
| `docs/observability.md` | `docs/observability/` | 🟢 MOVER |
| `docs/operations.md` | `docs/operations/` (criar) | 🟢 MOVER |
| `docs/performance-monitoring.md` | `docs/operations/` | 🟢 MOVER |
| `docs/performance.md` | `docs/operations/` | 🟢 MOVER |
| `docs/production-db-checklist.md` | `docs/database/` | 🟢 MOVER |
| `docs/production-readiness.md` | `docs/deploy/` | 🟢 MOVER |
| `docs/scalability.md` | `docs/architecture/` | 🟢 MOVER |
| `docs/scale-plan.md` | `docs/architecture/` | 🟢 MOVER |
| `docs/security-hardening.md` | `docs/security/` | 🟢 MOVER |
| `docs/tenant-onboarding-refactor.md` | `docs/onboarding/` | 🟢 MOVER |
| `docs/auditoria-producao-fase-0.md` | `docs/archive/` | 🟢 MOVER |
| `docs/auditoria-roles-cozinha.md` | `docs/archive/` | 🟢 MOVER |
| `docs/2026-04-01/` | `docs/sessions/` | 🟢 MOVER |
| `docs/2026-04-02/` | `docs/sessions/` | 🟢 MOVER |

### 3.2 `docs/relatorios/` — 22 Relatórios Históricos

Relatórios gerados durante o desenvolvimento (auditorias, refatorações, sessões de trabalho). Não são documentação operacional.

| Diretório | Status |
|---|---|
| `docs/relatorios/` (22 arquivos) | 🟢 MOVER inteiro para `docs/archive/relatorios/` |

---

## 4. O que NÃO Foi Tocado (⛔ Protegido)

| Item | Motivo |
|---|---|
| `backend/src/database/migrations/` (15 arquivos) | Migrations oficiais ativas |
| `backend/src/auth/` | Auth crítico para produção |
| `backend/src/common/tenant/` | RLS, middleware, guards |
| `backend/src/common/monitoring/` | Observabilidade |
| `backend/src/health/` | Health checks |
| `backend/src/jobs/` | Jobs de backup |
| `backend/src/modulos/legal/` | LGPD |
| `nginx/` | Nginx atual |
| `docker-compose.micro.yml` | Docker produção |
| `frontend/src/middleware.ts` | Auth middleware Next.js |
| `.github/workflows/ci.yml` | CI/CD |
| `scripts/backup.sh`, `restore-db.sh`, `rollback.sh` | Scripts operacionais críticos |

---

## 5. Resumo de Impacto

| Categoria | Arquivos/Dirs | Ação |
|---|---|---|
| Duplicatas raiz (test scripts + JSONs) | 13 | Deletar |
| Artefato CI (repo.bundle) | 1 | Deletar |
| Scripts operacionais raiz | 9 | Arquivar |
| Migrations orphãs (src/migrations) | 6 | Arquivar |
| Migrations backup (migrations_backup + old) | 2 dirs (37 arquivos) | Arquivar |
| Módulo estabelecimento (orphan entity) | 1 entidade | Arquivar |
| Docs soltos em docs/ | 19 arquivos/dirs | Mover para subpastas corretas |
| docs/relatorios/ | 22 arquivos | Mover para docs/archive/ |

**Total: ~108 arquivos reorganizados, zero migrations executadas, zero schema alterado.**
