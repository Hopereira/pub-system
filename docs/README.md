# Documentação Pub System

**Última atualização:** 2026-06-14
**Sistema:** SaaS multi-tenant — bares, pubs e restaurantes  
**Ambiente produção:** Oracle VM + Docker + PostgreSQL 17 + Vercel

> Leia este arquivo antes de qualquer tarefa de desenvolvimento ou operação em produção.

---

## Fontes Oficiais Atuais

| Tema | Documento | Status |
|------|-----------|--------|
| Visão geral do projeto | [`../README.md`](../README.md) | ✅ Oficial |
| Arquitetura mestre (módulos, fluxos, decisões) | [`architecture/MASTER_ARCHITECTURE.md`](architecture/MASTER_ARCHITECTURE.md) | ✅ Oficial |
| Arquitetura resumida operacional | [`current/ARQUITETURA.md`](current/ARQUITETURA.md) | ✅ Oficial |
| Stack frontend real | [`architecture/frontend-stack.md`](architecture/frontend-stack.md) | ✅ Oficial |
| Permissões e roles | [`current/PERMISSOES.md`](current/PERMISSOES.md) | ✅ Oficial |
| Variáveis de ambiente | [`current/ENV_VARS.md`](current/ENV_VARS.md) | ✅ Oficial |
| Segurança | [`current/SEGURANCA.md`](current/SEGURANCA.md) | ✅ Oficial |
| Troubleshooting | [`current/TROUBLESHOOTING.md`](current/TROUBLESHOOTING.md) | ✅ Oficial |
| Setup local | [`current/SETUP_LOCAL.md`](current/SETUP_LOCAL.md) | ✅ Oficial |
| API — referência parcial de endpoints (até Fase 6) | [`current/API.md`](current/API.md) | ⚠️ Parcialmente desatualizado — fonte real: `backend/src/**/*.controller.ts` |
| Regras de negócio | [`current/REGRAS_NEGOCIO.md`](current/REGRAS_NEGOCIO.md) | ✅ Oficial |
| Operação em produção (runbook) | [`operations/PRODUCTION_OPERATIONS.md`](operations/PRODUCTION_OPERATIONS.md) | ✅ Oficial |
| Manutenção e limpeza da VM Oracle | [`operations/oracle-vm-maintenance.md`](operations/oracle-vm-maintenance.md) | ✅ Oficial |
| Deploy na Oracle VM | [`infra/deploy-vm.md`](infra/deploy-vm.md) | ✅ Oficial |
| Registro de migrations | [`database/migration-registry.md`](database/migration-registry.md) | ✅ Oficial |
| Schema do banco | [`database/schema.md`](database/schema.md) | ✅ Oficial |
| Mudanças seguras (guia) | [`architecture/SAFE_CHANGE_GUIDE.md`](architecture/SAFE_CHANGE_GUIDE.md) | ✅ Oficial |
| Índice da documentação (este arquivo) | [`README.md`](README.md) | ✅ Oficial |

---

## Documentos por Tema

### Infraestrutura e Deploy

| Documento | Descrição |
|-----------|-----------|
| [`infra/deploy-vm.md`](infra/deploy-vm.md) | Deploy completo na Oracle VM |
| [`infra/cloudflare.md`](infra/cloudflare.md) | Configuração DNS Cloudflare |
| [`infra/banco-de-dados.md`](infra/banco-de-dados.md) | PostgreSQL 17 na VM |
| [`infra/backup-e-restore.md`](infra/backup-e-restore.md) | Backup com `BACKUP_DIR=/backups` |
| [`infra/arquitetura-atual.md`](infra/arquitetura-atual.md) | Diagrama infra atual |
| [`deploy/DEPLOYMENT_GUIDE.md`](deploy/DEPLOYMENT_GUIDE.md) | Guia CI/CD completo |

### Banco de Dados e Migrations

| Documento | Descrição |
|-----------|-----------|
| [`database/migration-registry.md`](database/migration-registry.md) | **40 migrations oficiais** em `backend/src/database/migrations/` |
| [`database/migration-freeze-policy.md`](database/migration-freeze-policy.md) | Política de congelamento de migrations |
| [`database/schema.md`](database/schema.md) | Schema completo com todas as tabelas |
| [`database/production-db-checklist.md`](database/production-db-checklist.md) | Checklist pré/pós-deploy |
| [`database/orphan-tenant-audit.md`](database/orphan-tenant-audit.md) | Auditoria de tenants órfãos e dados residuais |

### Segurança e Multi-tenancy

| Documento | Descrição |
|-----------|-----------|
| [`current/SEGURANCA.md`](current/SEGURANCA.md) | JWT, RLS, rate limiting, guards |
| [`current/PERMISSOES.md`](current/PERMISSOES.md) | Roles: SUPER_ADMIN, ADMIN, GERENTE, CAIXA, GARCOM, COZINHEIRO |
| [`security/tenant-rls-strategy.md`](security/tenant-rls-strategy.md) | Estratégia de Row Level Security por tenant |
| [`security/password-reset-rate-limit.md`](security/password-reset-rate-limit.md) | Rate limit e cooldown de password reset |
| [`security/`](security/) | RLS, hardening, auditoria de acesso |
| [`auth/`](auth/) | Sessão 8h operacional, password reset |

### Observabilidade

| Documento | Descrição |
|-----------|-----------|
| [`observability/`](observability/) | Sentry backend + frontend, health checks, alertas |

### Super Admin

| Documento | Descrição |
|-----------|-----------|
| [`super-admin/`](super-admin/) | Painel Super Admin: auditoria, backup, incidentes, suporte, pagamentos |
| [`audits/super-admin-saas-operational-control-audit-2026-06-14.md`](audits/super-admin-saas-operational-control-audit-2026-06-14.md) | Auditoria factual do controle operacional SaaS, código versus produção |
| [`incidents.md`](incidents.md) | Documentação do módulo de incidentes |

### Funcionalidades Específicas Recentes

| Documento | Descrição |
|-----------|----------|
| [`operations/public-status-page.md`](operations/public-status-page.md) | Página pública de status e endpoint `GET /public/status` |
| [`operations/support-attachments.md`](operations/support-attachments.md) | Upload de anexos em tickets de suporte |
| [`operations/super-admin-automatic-alerts.md`](operations/super-admin-automatic-alerts.md) | Alertas automáticos e `action_route` para navegação |
| [`operations/observability-routing.md`](operations/observability-routing.md) | Regras de roteamento de erros, notificações, incidentes e auditoria |
| [`super-admin/dangerous-actions-hardening.md`](super-admin/dangerous-actions-hardening.md) | Ações destrutivas com múltiplas camadas de proteção |
| [`auth/employee-session-8h-policy.md`](auth/employee-session-8h-policy.md) | Política de turno, checkout automático e revalidação |
| [`business/go-to-market-checklist.md`](business/go-to-market-checklist.md) | Checklist comercial e técnico para piloto |
| [`testing/e2e-personas.md`](testing/e2e-personas.md) | Testes Playwright por persona e public-smoke |

---

## Sessões de Trabalho

| Documento | Descrição |
|-----------|-----------|
| [`sessions/CONVENCAO.md`](sessions/CONVENCAO.md) | Convenção e histórico completo de sessões |
| [`sessions/2026-05-15/RELATORIO_SESSAO.md`](sessions/2026-05-15/RELATORIO_SESSAO.md) | Sessão 2026-05-15 — fix incidents/backup/audit |
| [`sessions/2026-05-16/RELATORIO_SESSAO_HARD_DELETE_FK_ORDER.md`](sessions/2026-05-16/RELATORIO_SESSAO_HARD_DELETE_FK_ORDER.md) | Sessão 2026-05-16 — fix hard delete FK order |
| [`sessions/2026-05-24/RELATORIO_SESSAO_DOCS_E_CI.md`](sessions/2026-05-24/RELATORIO_SESSAO_DOCS_E_CI.md) | Reorganização docs, fix vuln, fix CI uuid-ossp |
| [`sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md`](sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md) | Sessão mais recente — F1/F2/F3: auditoria + limpeza + hardening da VM Oracle |

---

## Documentos Históricos

Documentos antigos foram movidos para [`archive/`](archive/).  
**Não usar como referência atual sem validar no código.**

---

## Estado Atual do Sistema (2026-05-24)

| Item | Valor |
|------|-------|
| Backend | NestJS 11 (@nestjs/common@11.1.x) |
| Frontend | Next.js **16.2.6**, React 19.1.0 |
| Banco | PostgreSQL **17** (Docker na Oracle VM) |
| Testes | **951 testes** — todos passando |
| Migrations oficiais | **31** em `backend/src/database/migrations/` |
| Módulos backend | **27** em `backend/src/modulos/` |
| Deploy | Push `main` → CI GitHub Actions → Oracle VM |

---

## Regras Críticas (Não Violar)

| Regra | Motivo |
|-------|--------|
| Nunca apagar migrations já executadas | Banco em produção sincronizado com elas |
| Nunca usar `docker system prune --volumes` | Remove `infra_postgres_data` — perda total de dados |
| Nunca buildar Docker diretamente na VM Oracle | VM tem apenas 1 vCPU/1GB RAM — build feito no CI |
| Nunca remover `sessionStorage['access_token']` | Isolamento por aba depende disso |
| Não alterar `docs/legal/**` sem revisão jurídica | Compliance LGPD |
| CI usa Node 22 / Docker usa Node 20 | Divergência conhecida — não bloqueia produção, revisar futuramente |
| `BACKUP_DIR=/backups` deve estar no `.env` | Sem isso o backup retorna erro 400 |
| Volume `-v ~/pub-system/backups:/backups` no `docker run` | `/opt` é read-only na VM Oracle |
| `Bearer Token` tem prioridade sobre cookie | Cookie é fallback/refresh, não substituto |

---

## Leitura Obrigatória Antes de Desenvolver

1. [`../README.md`](../README.md) — visão geral
2. [`architecture/MASTER_ARCHITECTURE.md`](architecture/MASTER_ARCHITECTURE.md) — módulos e fluxos
3. [`current/SEGURANCA.md`](current/SEGURANCA.md) — guards e isolamento
4. [`architecture/SAFE_CHANGE_GUIDE.md`](architecture/SAFE_CHANGE_GUIDE.md) — checklist pré-dev
5. [`sessions/CONVENCAO.md`](sessions/CONVENCAO.md) — histórico de sessões

## Leitura Obrigatória Para Operação em Produção

1. [`operations/PRODUCTION_OPERATIONS.md`](operations/PRODUCTION_OPERATIONS.md) — runbook
2. [`operations/oracle-vm-maintenance.md`](operations/oracle-vm-maintenance.md) — manutenção e limpeza da VM
3. [`infra/deploy-vm.md`](infra/deploy-vm.md) — deploy manual
4. [`database/production-db-checklist.md`](database/production-db-checklist.md) — banco
