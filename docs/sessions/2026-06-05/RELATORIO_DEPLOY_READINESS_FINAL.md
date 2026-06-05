# Relatório Final de Deploy Readiness — Pub System

**Data:** 2026-06-05  
**Executado por:** Cascade (auditoria automatizada + validação manual)  
**Tipo:** Check final pré-deploy — somente validação, sem deploy, sem mudança de infra

---

## 1. Objetivo

Confirmar que CI/CD, scripts reais, documentação, migrations, rollback, health checks,
segurança, auth e tenant isolation estão alinhados e corretos antes de publicar em produção.

Esta tarefa é somente de **validação e correção documental/cirúrgica**. Nenhum deploy
foi executado, nenhuma VM foi tocada, nenhum comando destrutivo foi rodado.

---

## 2. Contexto

Sistema: `pub-system` — SaaS multi-tenant para bares/restaurantes  
Ambiente: Produção ativa — frontend Vercel + backend Oracle VM (Docker + Nginx + PostgreSQL)  
Padrão de deploy: **Blue-green automático via GitHub Actions** (`ci.yml`)

Esta sessão vem depois de:
- **Etapa 1:** Auditoria e limpeza de legados (2026-06-05)
- **Etapa 2:** Correção de documentação de produção (2026-06-05)

---

## 3. Documentação consultada

| Documento | Lido | Observações |
|-----------|------|-------------|
| `.windsurf/workflows/regra-de-ouro.md` | ✅ | Regras de infra, auth, multi-tenant, anti-vazamento |
| `.windsurf/workflows/protocolo.md` | ✅ | Checklist pré-desenvolvimento, riscos P0/P1/P2 |
| `docs/sessions/2026-06-05/RELATORIO_AUDITORIA_LEGADOS.md` | ✅ | Limpeza de mocks + scripts legados |
| `docs/sessions/2026-06-05/RELATORIO_CORRECAO_PRODUCTION_DEPLOY.md` | ✅ | 8 docs corrigidos, padrão deploy consolidado |
| `docs/deploy/production-deploy.md` | ✅ | Blue-green v2.0, seções 3.2/3.3/7/9/10 reescritas |
| `docs/deploy/DEPLOYMENT_GUIDE.md` | ✅ | Seções 2.4, 3, 4 corrigidas |
| `docs/deploy/INCIDENT_RUNBOOK.md` | ✅ | rollback-global.sh em todos os cenários |
| `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md` | ✅ | Seção 6 emergência corrigida |
| `docs/deploy/production-readiness.md` | ✅ | Rollback corrigido |
| `docs/observability/incident-response-playbook.md` | ✅ | Disco cheio corrigido |
| `docs/operations/PRODUCTION_OPERATIONS.md` | ✅ | Seções 5 e 6 corrigidas |
| `docs/database/migration-registry.md` | ✅ | 38 migrations, sincronizado |

---

## 4. CI/CD e workflow real

### Jobs do `ci.yml`

| Job | Condição de ativação | Status |
|-----|----------------------|--------|
| `backend` | push/PR | ✅ build + testes + lint |
| `frontend` | push/PR | ✅ tsc + build |
| `security` | após backend+frontend | ✅ `npm audit --audit-level=critical` |
| `tenant-isolation` | após backend+frontend | ✅ check de segurança |
| `e2e-public-smoke` | push/PR | ✅ Playwright public smoke |
| `deploy-blue-green` | **push para main** OU `workflow_dispatch (blue-green)` | ✅ Deploy aprovado |
| `deploy-legacy-candidate` | `workflow_dispatch` manual com `confirm_legacy=LEGACY` | ⚠️ Legacy — ver achado CI-01 |

### Confirmações críticas do deploy-blue-green

| Item | Resultado |
|------|-----------|
| Build Docker no runner (não na VM) | ✅ linha 868: `docker build` no runner `ubuntu-latest` |
| Imagem transferida via gzip+scp+docker load | ✅ linhas 869/913/923 |
| VM não executa docker build | ✅ confirmado — VM só recebe bundle e imagem pronta |
| `scripts/deploy-blue-green.sh` é o script ativo | ✅ linha 1005: `bash scripts/deploy-blue-green.sh latest` |
| health check obrigatório antes do swap | ✅ `deploy-blue-green.sh` linhas 403-430: health + readiness + smoke crítico |
| Nginx swap atômico | ✅ `deploy-blue-green.sh` linha 434: `update_nginx` |
| Rollback automático em caso de falha do deploy-blue-green | ✅ linha 1051: `rollback-global.sh --force` |
| `continue-on-error: false` nos steps críticos (deploy/health) | ✅ linhas 1011 e 1033 |
| Frontend deployado pela Vercel via Git | ✅ documentado, não há step de deploy frontend no CI |
| CI não chama `scripts/deploy.sh` | ✅ nenhuma ocorrência no job deploy-blue-green |

### Achados CI

| ID | Arquivo | Linha | Achado | Status |
|----|---------|-------|--------|--------|
| CI-01 | `ci.yml` L822-823 | 822 | Job `deploy-legacy-candidate` (Manual Only) usa `rollback.sh --code-only --force` como fallback no step "Rollback on failure" | ⚠️ Risco aceito — job só roda com `workflow_dispatch + confirm_legacy=LEGACY`, nunca em push normal. Não é bloqueador. |
| CI-02 | `ci.yml` L767/775 | 767 | Steps `Post-deploy cleanup` e `Post-deploy smoke test` do job legado têm `continue-on-error: true` | ✅ Aceitável — são steps não-críticos (cleanup e smoke) neste job manual |

---

## 5. Scripts de produção

| Script | Status | Confirmação |
|--------|--------|-------------|
| `scripts/deploy-blue-green.sh` | ✅ Ativo, aprovado | Detecta cor, sobe candidato, health check, troca nginx, mantém anterior, não recria postgres, não usa git pull, não usa docker build na VM |
| `scripts/rollback-global.sh` | ✅ Ativo, aprovado | Troca para cor anterior sem tocar banco, valida health, reversível |
| `scripts/deploy.sh` | ✅ Bloqueado | Linha 20-23: `exit 1` com mensagem explícita |
| `scripts/rollback.sh` | ⚠️ Legado — presente mas não chamado em push normal | Só no job legado manual. Documentado como proibido em todos os docs de operação |
| `scripts/emergency-flags.sh` | ✅ Presente | Kill switch externo documentado |
| `scripts/backup.sh` / `backup-db.sh` | ✅ Presentes | Backup rotineiro |
| `scripts/restore-db.sh` | ✅ Presente | Restore com autorização |

### Deploy blue-green — confirmações de segurança

- ❌ `git pull` na VM: **ausente** no deploy-blue-green.sh
- ❌ `docker build` na VM: **ausente** no deploy-blue-green.sh
- ❌ `--build` no docker compose: **ausente**
- ❌ `docker system prune --volumes`: **ausente** em todos os scripts
- ✅ `rollback-global.sh` chamado internamente pelo deploy-blue-green.sh em caso de smoke falho (linha 454)

---

## 6. Migrations e banco

| Item | Valor no código | Valor na documentação | Status |
|------|----------------|-----------------------|--------|
| Número de migrations | 38 (`ls backend/src/database/migrations/*.ts \| wc -l`) | 38 (`migration-registry.md` — atualizado 2026-06-05) | ✅ Sincronizado |
| Migration mais recente | `1751200000000-AlterIncidentSourceIdToVarchar.ts` | Catalogada no registry | ✅ |
| Migrations executadas no boot/deploy | ✅ `backend/src/run-migrations*` via `deploy-blue-green.sh` | Documentado | ✅ |
| Rollback de banco ≠ rollback de código | ✅ `rollback-global.sh` não toca banco | Documentado em todos os runbooks | ✅ |
| Migrations destrutivas recentes | Nenhum `DROP COLUMN/TABLE` sem migration reversa identificada | — | ✅ |

---

## 7. Variáveis de ambiente e secrets

### Secrets documentados no CI (`ci.yml`)

| Secret | Presente no CI | Documentado | Tipo |
|--------|---------------|-------------|------|
| `ORACLE_SSH_KEY` | ✅ | ✅ | Infra |
| `ORACLE_HOST` | ✅ | ✅ | Infra |
| `ORACLE_USER` | ✅ | ✅ | Infra |
| `EMAIL_ENABLED` | ✅ | ✅ | App |
| `SMTP_HOST/PORT/USER/PASS/FROM` | ✅ | ✅ | App |
| `FRONTEND_URL` | ✅ | ✅ | App |
| `CLOUDFLARE_API_TOKEN` | ✅ | ✅ | Infra |
| `CLOUDFLARE_ZONE_ID` | ✅ | ✅ | Infra |
| `SENTRY_DSN` | ✅ | ✅ | Observabilidade |
| `PUBLIC_COMANDA_TOKEN_SECRET` | ✅ | ✅ | Auth |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | ✅ (hardcoded `"true"` no CI) | ✅ | Segurança |
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | ✅ (hardcoded `"false"` no CI) | ✅ | Segurança |

### Verificação de secrets versionados

| Verificação | Resultado |
|-------------|-----------|
| `PRIVATE KEY` / `BEGIN RSA` no código | ✅ Nenhuma ocorrência em `backend/src` ou `frontend/src` |
| `JWT_SECRET=<valor>` hardcoded | ✅ Zero ocorrências |
| `DATABASE_URL=<valor>` hardcoded | ✅ Zero ocorrências |
| `.env` no git | ✅ `.gitignore` inclui `.env` |
| `gcs-credentials.json` no git | ✅ `.gitignore` inclui `gcs-credentials.json` |

---

## 8. Build e testes

| Validação | Resultado |
|-----------|-----------|
| Backend build (`npm run build`) | ✅ exit 0 |
| Backend testes (`npm test`) | ✅ 67 suítes / 1148 testes / 0 falhas |
| Backend lint | Não executado (fora de escopo desta validação — CI executa) |
| Frontend tsc (`npx tsc --noEmit`) | ✅ Zero erros em `src/` (erro pré-existente em `e2e/` — não bloqueador) |
| Frontend build (`npm run build`) | ✅ exit 0 |
| Frontend lint | Não executado (fora de escopo — CI executa) |

---

## 9. Mocks/hardcoded

| Arquivo | Ocorrência | Tipo | Pode ficar? | Justificativa |
|---------|-----------|------|-------------|---------------|
| `frontend/src/services/__tests__/clienteService.test.ts` | `João`, `Maria` | Teste | ✅ Sim | Dados de teste isolados, nunca exibidos em produção |
| `frontend/src/services/__tests__/comandaService.test.ts` | `Maria` | Teste | ✅ Sim | Idem |
| `frontend/src/components/paginas-evento/PaginaEventoFormDialog.tsx` | `João`, `Maria` | Dado de exemplo em formulário | ✅ Sim | Placeholder de campo de formulário, não exibido como dado real |
| `frontend/src/app/evento/[id]/EventoClientPage.tsx` | `João` | Teste/exemplo | ✅ Sim | Página pública de evento — nome é placeholder de form, não de tenant |
| `frontend/src/services/api.ts` | `mock` | Comentário de código | ✅ Sim | Referência de documentação interna, não dado |
| `frontend/src/app/(protected)/caixa/historico/page.tsx` | Removido ✅ | — | — | Corrigido na etapa 1 (2026-06-05) — substituído por estado vazio |
| `frontend/src/app/t/[slug]/dashboard/page.tsx` | Removido ✅ | — | — | Corrigido na etapa 1 — banner "em desenvolvimento" |
| Backend (`*.spec.ts`) | Vários nomes em testes | Teste | ✅ Sim | Isolados em arquivos `.spec.ts`, nunca em produção |
| `backend/src/database/seeder.service.ts` | Dados de seed | Seed | ✅ Sim | Seed de tenant demo — não tenant-scoped de produção |
| `backend/src/.../dto/*.dto.ts` | Exemplos em `@example` | Decorador de doc | ✅ Sim | Apenas metadata de Swagger, não exibido ao usuário |

**Resultado:** ✅ Nenhum mock/hardcoded tenant-scoped ativo em produção.

---

## 10. Auth multi-aba

| Invariante | Status | Evidência |
|-----------|--------|-----------|
| `access_token` salvo no `sessionStorage` após login | ✅ | `AuthContext.tsx` L127: `sessionStorage.setItem('access_token', access_token)` |
| `restoreSession` lê `sessionStorage` sem chamar `/auth/refresh` automaticamente | ✅ | `AuthContext.tsx` L45-93: lê `sessionStorage`, se ausente/expirado → pede login (sem refresh global) |
| `api.ts` envia `Authorization: Bearer` do `sessionStorage` | ✅ | `api.ts` interceptor: lê `sessionStorage.getItem('access_token')` e seta `config.headers['Authorization']` |
| BFF proxy preserva Bearer antes de olhar cookie | ✅ | `proxy/[...path]/route.ts`: `existingAuth = request.headers.get('authorization')` — só usa cookie se ausente |
| Backend `jwt.strategy.ts` prioriza Bearer sobre cookie | ✅ | `extractJwtFromBearerOrCookie()`: Bearer primeiro, cookie como fallback |
| Logout limpa `sessionStorage` | ✅ | `AuthContext.tsx` L161: `sessionStorage.removeItem('access_token')` |
| Interceptor 401 redireciona sem refresh global se `sessionStorage` tem token | ✅ | `api.ts` interceptor: se `sessionToken` existe → redireciona `/login` sem refresh |
| flushSync no login evita race condition | ✅ | `AuthContext.tsx` L130-132 |
| Mudança de tenant força `window.location.reload()` | ✅ | `AuthContext.tsx` L136-140: detecta `oldEmpresaId !== newEmpresaId` |

**Resultado:** ✅ Auth multi-aba completamente íntegra — sem regressões.

---

## 11. Tenant isolation

| Verificação | Resultado | Evidência |
|------------|-----------|-----------|
| `check-tenant-unsafe-usage.js` | ✅ PASS | "Nenhum uso unsafe fora da allowlist encontrado" (67 regras carregadas) |
| `@Public()` + `BaseTenantRepository` sem filtro | ✅ Zero ocorrências | Script + revisão manual |
| `GET /clientes/buscar` protegido (não público) | ✅ | Documentado em `regra-de-ouro.md` §Módulo Garçom |
| `GET /clientes/by-cpf` público e global (CPF único) | ✅ | Exceção documentada |
| Rotas autenticadas usam `BaseTenantRepository` | ✅ | Padrão `BaseTenantRepository` com filtro automático por `tenant_id` |
| Schedulers validam `tenant_id` | ✅ | Documentado em `protocolo.md` P0 |

**Resultado:** ✅ Tenant isolation validado.

---

## 12. Health checks e observabilidade

| Área | Código | Documentação | Status |
|------|--------|--------------|--------|
| `/health` | ✅ endpoint ativo | ✅ documentado | ✅ |
| `/health/ready` | ✅ endpoint ativo (DB + Redis + BullMQ + RLS + SMTP) | ✅ documentado | ✅ |
| `/health/live` | ✅ endpoint ativo | ✅ documentado | ✅ |
| Health check no deploy blue-green | ✅ `deploy-blue-green.sh` l.403-430 | ✅ documentado | ✅ |
| Health check no rollback global | ✅ `rollback-global.sh` valida health pós-troca | ✅ documentado | ✅ |
| Rollback automático ao smoke fail | ✅ `deploy-blue-green.sh` L454: chama `rollback-global.sh` | ✅ documentado | ✅ |
| Sentry configurado (não expõe PII) | ✅ `SENTRY_DSN` via secret, nenhum dado pessoal em payloads | ✅ | ✅ |
| Backup monitor | ✅ `BackupRestoreTestService` — PostgreSQL 18 compat (2026-05-30) | ✅ `ZD4.8` | ✅ |
| Incidentes/runbooks ativos | ✅ 14 runbooks, cockpit de incidentes ZD4.9 | ✅ | ✅ |

---

## 13. Frontend/Vercel

| Verificação | Resultado |
|------------|-----------|
| `NEXT_PUBLIC_API_URL` documentado | ✅ `docs/deploy/env-frontend.md` + Vercel Settings |
| `localhost:3000` só como fallback de `NEXT_PUBLIC_API_URL` | ✅ Todas as ocorrências usam `process.env.NEXT_PUBLIC_API_URL \|\| 'http://localhost:3000'` |
| Frontend build Next.js passa | ✅ exit 0 |
| `api.pubsystem.com.br` hardcoded em código | ✅ Apenas em `deploy-blue-green.sh` (smoke externo) e comentários de config |
| Vercel deploy via Git documentado | ✅ `DEPLOYMENT_GUIDE.md` §5 |
| Dashboard `/t/[slug]/dashboard` sem métricas falsas | ✅ Banner "Métricas operacionais em desenvolvimento" após correção etapa 1 |
| Caixa histórico sem dados hardcoded | ✅ Estado vazio após correção etapa 1 |
| BFF proxy correto (Bearer > cookie) | ✅ `proxy/[...path]/route.ts` |

---

## 14. Plano de rollback

| Cenário | Ação aprovada | Ação proibida |
|---------|--------------|----------------|
| Backend falhou após deploy | `./scripts/rollback-global.sh` (troca cor anterior) | `git checkout` + `docker build` na VM |
| Backend falhou — CI detectou | CI chama `rollback-global.sh --force` automaticamente no step `if: failure()` | Scripts legados |
| Frontend falhou (Vercel) | Vercel → Deployments → Promote Previous | — |
| Frontend falhou (Git) | `git revert HEAD --no-edit && git push origin main` | — |
| Migration falhou | Deploy não completa — candidato não vira ativo | `migration:revert` sem autorização DBA |
| Cor anterior não disponível | `git revert HEAD && git push origin main` → novo deploy CI | Rebuild manual na VM |
| Incidente P0 global | `emergency-flags.sh` + `rollback-global.sh` + abrir incidente + runbook | Comandos destrutivos sem aprovação |
| Disco cheio na VM | `docker image prune -af` + `docker builder prune -af` + `journalctl --vacuum-size=200M` | `docker system prune --volumes` |

---

## 15. Achados corrigidos nesta sessão

| Arquivo | Problema | Correção |
|---------|----------|---------|
| `docs/deploy/production-deploy.md` | Seções 3.2/3.3/7/9/10 com instruções legadas (git pull, docker build, deploy.sh, rollback.sh, prune --volumes) | Reescritas para blue-green + `rollback-global.sh` |
| `docs/observability/incident-response-playbook.md` | `docker system prune --volumes --filter "until=24h"` como instrução ativa em disco cheio | Substituído por `image prune` + `builder prune` |
| `docs/operations/PRODUCTION_OPERATIONS.md` | Seções 5 (git pull + docker build) e 6 (rollback.sh --force) como instruções ativas | Reescritas com CI + rollback-global.sh |
| `docs/deploy/DEPLOYMENT_GUIDE.md` | §2.4 docker build na VM, §3 manual (git pull + docker build), §4 rollback.sh | Corrigidos |
| `docs/deploy/production-readiness.md` | `rollback.sh --force` | `rollback-global.sh` |
| `docs/deploy/INCIDENT_RUNBOOK.md` | 3x `rollback.sh --code-only --force` | `rollback-global.sh` |
| `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md` | `rollback.sh --code-only --force` no Break Glass | `rollback-global.sh` |

---

## 16. Bloqueadores

| Bloqueador | Impacto | Correção necessária |
|-----------|---------|---------------------|
| — | — | Nenhum bloqueador identificado |

---

## 17. Riscos residuais aceitos

| Risco | Motivo do aceite | Próxima ação |
|-------|-----------------|--------------|
| Job `deploy-legacy-candidate` usa `rollback.sh --code-only` como fallback (CI L823) | Job só roda com `workflow_dispatch` manual + `confirm_legacy=LEGACY` — nunca em push normal. É fallback de último recurso quando `pub-backend-current` não existe neste job específico | Aposentar job legado após 30 dias ou 10 deploys BG bem-sucedidos (critério ZD3) |
| `scripts/rollback.sh` presente no repositório | Não é chamado pelo deploy padrão. Documentado como proibido em todos os docs operacionais. Deploy.sh está bloqueado com exit 1 | Manter para referência histórica ou remover após aposentadoria do job legado |
| Frontend tsc tem 1 erro pré-existente em `e2e/` | Erro em arquivo de teste E2E (`e2e/`), não em `src/`. Não afeta build de produção | Corrigir em sessão futura dedicada a E2E |
| Métricas `faturamentoHoje` e `tenantsAtrasados` retornam `null` | Feature não implementada, retornando explicitamente `null`. Dashboard não exibe zero como dado real | Implementar cálculo real quando módulo financeiro for desenvolvido |

---

## 18. Validações finais

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend testes | ✅ 67 suítes / 1148 testes / 0 falhas |
| Backend lint | ℹ️ Não executado localmente — CI executa em cada push |
| Frontend tsc | ✅ Zero erros em `src/` |
| Frontend build | ✅ exit 0 |
| Frontend lint | ℹ️ Não executado localmente — CI executa em cada push |
| Busca por instruções legadas em docs ativos | ✅ Zero ocorrências fora de blocos "NUNCA" |
| Busca por `docker system prune --volumes` como instrução ativa | ✅ Zero ocorrências |
| Busca por `git pull` como instrução ativa | ✅ Zero ocorrências |
| Busca por `docker build` como instrução ativa na VM | ✅ Zero ocorrências |
| Busca por mocks/hardcoded tenant-scoped em produção | ✅ Zero ocorrências |
| Tenant unsafe usage check | ✅ PASS — 67 regras, nenhum unsafe fora da allowlist |
| Secrets scanner (chaves privadas, JWT hardcoded) | ✅ Zero ocorrências em `src/` |
| `scripts/deploy.sh` bloqueado | ✅ `exit 1` na linha 23 |
| Migrations código × registry | ✅ 38 × 38 — sincronizado |
| Auth multi-aba (sessionStorage + Bearer + BFF + backend) | ✅ 3 camadas íntegras, sem regressões |
| Tenant isolation | ✅ PASS — check automático + revisão manual |
| CI deploy-blue-green chama `scripts/deploy-blue-green.sh` | ✅ linha 1005 |
| CI rollback usa `rollback-global.sh` | ✅ linha 1051 |
| Build Docker ocorre no runner, não na VM | ✅ runner `ubuntu-latest`, transferido via scp+gzip |

---

## 19. Conclusão

> ## ✅ APROVADO PARA DEPLOY

Todos os critérios de aceite foram verificados:

- CI/CD real bate com a documentação — `deploy-blue-green.sh` é o único fluxo backend em push para main
- `scripts/deploy.sh` está bloqueado com `exit 1`
- Nenhum documento instrui `git pull`, `docker build` na VM ou `docker system prune --volumes`
- `rollback-global.sh` está documentado, disponível e chamado pelo CI automaticamente em falha
- 38 migrations no código == 38 no registry
- Backend build ✅ | Testes 1148 ✅ | Frontend tsc ✅ | Frontend build ✅
- Auth multi-aba intacto (3 camadas: `sessionStorage` + `Bearer header` + `jwt.strategy`)
- Tenant isolation validado (check automático PASS)
- Zero mocks/hardcoded tenant-scoped em produção
- Secrets não aparecem versionados

Os 4 riscos residuais aceitos não são bloqueadores — são itens de manutenção futura
com critério de resolução definido.
