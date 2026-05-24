# Convenção de Sessões — Pub System

**Última atualização:** 2026-05-24

---

## Estrutura de Pastas

Cada sessão de trabalho gera uma pasta com data e pelo menos um relatório:

```
docs/
├── sessions/
│   ├── CONVENCAO.md                        ← este arquivo
│   ├── 2026-04-04/
│   │   ├── RELATORIO_SESSAO.md             ← relatório principal
│   │   └── DOCKER_REDE_DIAGNOSTICO.md      ← doc técnico específico (opcional)
│   └── YYYY-MM-DD/
│       └── RELATORIO_SESSAO.md
├── 2026-04-01/
│   └── RELATORIO_SUPER_ADMIN_LOGIN.md      ← sessões antigas (pré-convenção)
└── 2026-04-02/
    └── RELATORIO_SESSAO.md
```

> Sessões anteriores a 2026-04-04 ficam em `docs/YYYY-MM-DD/` (formato antigo).  
> A partir de 2026-04-04 usar `docs/sessions/YYYY-MM-DD/`.

---

## Template de Relatório

```markdown
# Relatório de Sessão — YYYY-MM-DD

**Data:** DD de Mês de YYYY
**Status final:** ✅ / ❌ / 🔄

## 1. Situação Inicial
O que estava quebrado / o que foi pedido.

## 2. Documentação Consultada
| Documento | Informação relevante |

## 3. Diagnóstico
Root cause com evidências (logs, código antes/depois).

## 4. Correções Aplicadas
Por arquivo: o que mudou e por quê.

## 5. Testes Realizados
| Teste | Resultado |

## 6. Commits da Sessão
| Hash | Mensagem |

## 7. Estado Final
O que está funcionando.

## 8. Risco Residual / Próximas Ações
O que ainda está pendente.
```

---

## Sessões Registradas

| Data | Arquivo | Resumo |
|------|---------|--------|
| 2026-04-01 | `docs/sessions/2026-04-01/RELATORIO_SUPER_ADMIN_LOGIN.md` | Fix login SUPER_ADMIN (tenantId null, bypass TenantGuard) |
| 2026-04-02 | `docs/sessions/2026-04-02/RELATORIO_SESSAO.md` | Fix login hop@hop.com (UUID errado), Fix Super Admin logout automático |
| 2026-04-04 | `docs/sessions/2026-04-04/RELATORIO_SESSAO.md` | Fix 502 Bad Gateway — rede Docker e volume postgres |
| 2026-04-05 | `docs/sessions/2026-04-05/RELATORIO_SESSAO.md` | Bug1: POST /pontos-entrega 500 (empresa_id NOT NULL); Bug2: POST /produtos timeout GCS; Bug3: cache invalidation glob; Bug4: preços de planos hardcoded |
| 2026-04-07 | `docs/sessions/2026-04-07/RELATORIO_SESSAO.md` | Fix MRR hardcoded no backend (super-admin.service.ts); Fix CVE-2025-66478/55183/55184 next 16.1.7→16.2.2 |
| 2026-04-08 | `docs/sessions/2026-04-08/RELATORIO.md` | Fix cache invalidatePattern (keyv sem suporte a keys()); Fix CozinhaPageClient não recarregava pedidos ao trocar de aba de ambiente |
| 2026-04-11 | `docs/sessions/2026-04-11/RELATORIO_SESSAO.md` | Fix redirecionamento pós-login por cargo (COZINHEIRO/BARTENDER→operacional); Fix POST /comandas 400 em evento sem PaginaEvento (fallback tenantId via eventoId) |
| 2026-04-19 | `docs/sessions/2026-04-19/RELATORIO_SESSAO.md` | Fix feature gating frontend/backend (tenantId inconsistente em PlanFeaturesController); Migrar features para DB; Fix tenant-provisioning respeitar limites; Fix cache invalidation (trackKey faltante em 4 services) |
| 2026-04-24 | `docs/security-hardening.md` | Sprint 1 Security Hardening: JWT verify() no TenantInterceptor; access_token httpOnly cookie; remoção sessionStorage; middleware JWT real (jose); /health/metrics protegido; ignoreBuildErrors removido |
| 2026-04-24 | `docs/performance.md` | Sprint 2 Performance: Remoção de eager:true (21 JOINs implícitos eliminados em 10 entidades); explicit relations em CaixaService; cache in-memory FeatureGuard (TTL 5min); 7 índices adicionados (caixa, pedido); audit REQUEST scope (todos justificados para multi-tenancy) |
| 2026-04-24 | `docs/scalability.md` | Sprint 3 Escalabilidade: BullMQ para audit logs (async com sync fallback); LoggerService com tenantId estruturado + JSON em prod; TenantLoggingInterceptor enriquecido; Redis e rate limit por tenant já implementados anteriormente |
| 2026-04-24 | `docs/enterprise.md` | Sprint 4 Enterprise: RLS (Row Level Security) com migration + subscriber + middleware feature-flagged; Sentry error tracking com tenant context; CI/CD com job dedicado tenant-isolation; testes E2E reais de isolamento multi-tenant; health check Redis; métricas com feature flags |
| 2026-04-24 | `docs/production-readiness.md` | Sprint 5 Production Readiness: RLS DRY-RUN mode + risk logging; RequestId global middleware; event catalog observabilidade; Sentry enhanced (requestId, role, 409); health checks BullMQ+RLS; Socket.IO Redis adapter multi-node; load tests k6/queue/WS; rls:readiness script; CI gates; docs observability/load-testing/db-checklist |
| 2026-04-24 | `docs/operations.md` | Sprint 6 Operations Hardening: AlertService com threshold rules (500s, queue, RLS, WS, DB, auth, rate-limit) + webhook Slack/Discord; SlowQueryLogger TypeORM (auto-log >200ms + sugestão de índice); GET /internal/status dashboard operacional (DB pool, RLS, tenants, WS metrics, slow queries, alertas, features); WebSocket metrics (connections, auth failures, events); smoke tests pós-deploy (login + endpoints + WS); incident playbook (8 cenários P0-P3); docs operations/performance-monitoring/scale-plan/incidents; CI smoke test pós-deploy |
| 2026-04-24 | `docs/tenant-onboarding-refactor.md` | Sprint 7 Tenant Onboarding Refactor: Wizard multi-step /primeiro-acesso (Empresa→Endereço→Plano→Pagamento→Confirmação); EmailService global com Nodemailer + fallback SKIPPED; PasswordResetService + controller /senha (validar-token, definir, recuperar); PasswordReset entity + migration (nullable, retrocompatível); tenant-provisioning aceita campos V2 (razaoSocial, endereço detalhado) + envia welcome email pós-commit; Super Admin: reenviar email + gerar link senha; /definir-senha frontend com validação de token; env vars EMAIL_ENABLED, SMTP_*, TENANT_ONBOARDING_V2_ENABLED; 17 novos testes (344 total) |
| 2026-04-29 | `docs/sessions/2026-04-29/RELATORIO_SESSAO.md` | Email welcome + DNS Cloudflare: injeção de SMTP_*/EMAIL_ENABLED/FRONTEND_URL via GitHub Secrets no .env da VM (CI); fix bug DNS órfão ao deletar tenant (SuperAdminService não chamava deleteSubdomain); injeção de CLOUDFLARE_API_TOKEN/ZONE_ID via GitHub Secrets no CI; documentação ENV_VARS.md e cloudflare.md atualizadas |
| 2026-05-15 | `docs/sessions/2026-05-15/RELATORIO_SESSAO.md` | Fix produção: incidents HTTP 500 (skip/take→offset/limit no TypeORM com leftJoinAndSelect); backup EACCES (BACKUP_DIR sem fallback + validação NOT_CONFIGURED/NOT_FOUND/NOT_WRITABLE + volume ~/pub-system/backups:/backups); audit_logs column "actorId" inexistente (name: 'actor_id' no @Column). TSC 0 erros | 675/675 testes. CI fix: ~/pub-system/backups (VM Oracle /opt é read-only). Commits: c221d73, 2f8436e |
| 2026-05-15 | `docs/sessions/2026-05-15/RELATORIO_AUDITORIA_DOCS.md` | Auditoria e atualização da documentação oficial: conflitos corrigidos (Next.js 16.2.4→16.2.6, 15/13 migrations→22, 382 testes/32 suites→675/45, PostgreSQL 15→17, NestJS v10/v11→v11, 20 módulos→27); docs/README.md (índice central) criado; PRODUCTION_OPERATIONS.md corrigido (BACKUP_DIR + volume correto). Sem alterações de código. |
| 2026-05-15 | `docs/sessions/2026-05-15/RELATORIO_SESSAO_BACKUP_GLOBAL_PG_DUMP.md` | Fix backup global Super Admin: spawn pg_dump ENOENT — causa raiz: postgresql-client ausente na imagem Alpine. Correção: Dockerfile.micro + Dockerfile.prod adicionam postgresql-client. Melhorias: assertPgDumpAvailable() (PG_DUMP_NOT_FOUND), safeUnlink() (cleanup arquivos parciais), validação tamanho final (BACKUP_EMPTY_FILE). TSC 0 erros | 678/678 testes (45 suites, +3 novos). |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_MENU_MOBILE.md` | Auditoria menu mobile: causa raiz confirmada — MobileMenu.tsx com 0 links roles SUPER_ADMIN, roleLinks=[]. Causas secundárias: COZINHA ausente no useEffect, insertIndexOp frágil (busca 'Pedidos' maiúsculo), URL GARCOM inconsistente, 6 links ADMIN ausentes, FEATURE_PLAN_INFO incompleto, TabBar sem case SUPER_ADMIN. Sem alteração de código nesta sessão. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_CORRECAO_MENU_MOBILE.md` | Fix menu mobile: MobileMenu.tsx — 11 links SUPER_ADMIN adicionados, COZINHA corrigido no useEffect, insertIndexOp corrigido (href exato + fallback), URL GARCOM corrigida (/garcom/mapa-visual), 6 links ADMIN adicionados (suporte/perfil/plano/slug/backup/mídias), FEATURE_PLAN_INFO completo, estado vazio diagnóstico. TabBar.tsx — case SUPER_ADMIN (superAdminTabs /super-admin/*) e case COZINHA adicionados. TSC 0 erros | build 76/76 páginas. Commit: 8fdb592 |
| 2026-05-16 | (banco + frontend) | Fix login funcionários pub-demo: root cause duplo — (1) senhas dos funcionários GARCOM/COZINHEIRO/CAIXA/GERENTE no banco não eram '123456' (hashes incompatíveis, bcrypt.compare=false) → todas as senhas resetadas para '123456' via SQL direto na VM + status INATIVO→ATIVO em todos os 7 funcionários; (2) `t/[slug]/login/page.tsx` redirecionava todos os cargos para `/dashboard` causando flicker no RoleGuard (que só permite ADMIN/GERENTE/CAIXA) — corrigido para redirect por cargo imediato (GARCOM→/garcom, COZINHEIRO→/cozinha, CAIXA→/caixa). Logs 401 no api.ts melhorados com URL+responseData. Commit: 63ed6b1 |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_UX_MOBILE_FAB_COMANDA.md` | UX mobile: FAB de nova comanda em `/caixa` e `/mesas` para ADMIN/GERENTE — botão flutuante fixo (bottom-right), sheet lateral com formulário de criação, WebSocket notifica após criação. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_UX_MOBILE_MODAL_PAGAMENTO.md` | UX mobile: Modal de pagamento otimizado para mobile — bottom sheet, teclado numérico, scroll interno, breakpoints responsivos. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_RELATORIOS_ADMIN.md` | Auditoria read-only da tela `/dashboard/relatorios`: 9 endpoints backend, 1 usado efetivamente, lacunas P0/P1/P2 identificadas (garçons vazio, pedidosPorHora/Semana não renderizados, botão exportar decorativo, filtro hardcoded). Sem alterações de código. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_RELATORIOS_ADMIN_FRONTEND.md` | Melhorias frontend relatórios (zero backend): renderizar pedidosPorHora e pedidosPorDiaSemana; filtro de período (Hoje/7d/30d/Mês); estado vazio garçons/ambientes/produtos; botão Exportar com toast; subtítulo MetricCard corrigido. TSC 0 erros \| build OK. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_RELATORIOS_ADMIN_PENDENCIAS.md` | Correções backend relatórios: implementar `getGarcomPerformance()` com QueryBuilder+innerJoin (pedido.entreguePor); confirmar PedidoAnalyticsController responde em prod (registrado antes de AnalyticsModule); AnalyticsController deprecated delega para PedidoAnalyticsService; exportação CSV real (BOM, escapeCsv, download). 9 novos testes. 690/690 testes total. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_REMOVER_ANALYTICS_DEPRECATED.md` | Remoção de rotas deprecated do AnalyticsController após confirmação de delegação. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_MIDIAS_PRODUTOS.md` | Auditoria de mídias/imagens de produtos — GCS bucket, paths, upload, deleção. |
| 2026-05-16 | `docs/sessions/2026-05-16/RELATORIO_SESSAO_HARD_DELETE_FK_ORDER.md` | Fix hard delete tenant: `500 Internal Server Error` por FK violations em cadeia. Corrigidos: nome da tabela `item_pedido`→`itens_pedido`; coluna `ambiente_id`→`"ambienteId"` (camelCase em `produtos`); coluna `comanda_id`→usar `tenant_id` em `avaliacoes`; ordem completa de deleção respeitando todas as FKs. Commits: 291ae31, e3e2273, 38e5b66, e04e6e1. |
| 2026-05-24 | `docs/sessions/2026-05-24/RELATORIO_SESSAO_DOCS_E_CI.md` | Reorganização e validação final da documentação (Tasks 3–5): migration-registry 30 entries, schema.md seção 2.4 completa, acessos.md sanitizado (IP/SSH/email→placeholders), API.md aviso fonte real, 8 docs históricos arquivados, 3 links adicionados ao README. Fix deps: 3 vuln moderadas (uuid override + brace-expansion). Fix CI: `uuid-ossp` extension antes de schema:sync (causa raiz exit code 2 em tenant-isolation), `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true` (5 warnings Node 20). Commits: 1d8b7fa, 7c5efb9, 44063d1. |
