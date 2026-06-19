leia ---
description: protocolo
---
leia
# PROTOCOLO PRÉ-DESENVOLVIMENTO — pub-system

## REGRA OPERACIONAL OBRIGATÓRIA

Toda tarefa deve seguir esta ordem, sem pular etapas:

1. **Primeiro audita**
   - Consulte documentação e código real.
   - Levante evidências do estado atual.
   - Identifique conflito entre regra, documentação e implementação.

2. **Depois decide**
   - Defina o comportamento correto antes de escrever código.
   - Decida se a fonte de verdade será documentação, código, regra de produto ou confirmação do usuário.
   - Se a decisão tiver risco ou ambiguidade, pare e pergunte.

3. **Depois mede impacto**
   - Mapeie backend, frontend, banco, infra, auth, permissões, tenant isolation, plano/features e deploy.
   - Classifique riscos P0/P1/P2 usando este protocolo.
   - Liste regressões prováveis e validações necessárias.

4. **Depois altera**
   - Implemente apenas o necessário.
   - Preserve padrões existentes.
   - Evite refatoração lateral e mudanças sem relação direta.

5. **Depois valida regressão**
   - Execute lint, build, testes ou validações manuais conforme o risco.
   - Valide fluxos adjacentes e permissões afetadas.
   - Registre o que foi validado e o que não foi possível validar.

6. **Depois deploy**
   - Deploy só depois de validação.
   - Siga as regras de infraestrutura, CI/CD, Docker, banco e rollback.
   - Confirme saúde pós-deploy e documente evidências.

Se qualquer etapa não puder ser executada, a limitação deve ser declarada antes de prosseguir.

---

✅ CHECKLIST OBRIGATÓRIO (ANTES DE ESCREVER QUALQUER LINHA DE CÓDIGO)

Toda vez que uma IA (ou você) receber uma tarefa de criação, refatoração ou fix de código no pub-system, DEVE executar este checklist na ordem:

---

## FASE 1 — VERIFICAÇÃO DOCUMENTAÇÃO (10 min)

- [ ] 1. Qual é o arquivo/módulo/funcionalidade?
  - ↓ Procure em `docs/`

- [ ] 2. Existe documentação específica?
  - `docs/architecture/current-system.md` ← SEMPRE ler
  - `docs/current/ARQUITETURA.md` ← Verificar
  - `docs/sessions/2026-04-XX/` ← Ver última sessão relevante
  - `README.md` ← Contexto geral

- [ ] 3. Qual foi a ÚLTIMA MUDANÇA neste arquivo?
  - ↓ `git log --oneline -- <arquivo>` (últimos 5 commits)
  - ↓ Leia o commit message + sessão docs correspondente

- [ ] 4. Existem BOAS PRÁTICAS documentadas para isto?
  - `docs/current/PERMISSOES.md` (se é auth/roles)
  - `docs/current/TROUBLESHOOTING.md` (se é fix)
  - `docs/infra/deploy-vm.md` (se é infra)
  - `docs/database/migrations.md` (se é banco)

- [ ] 5. ESTADO ATUAL CONFIRMADO?
  - ✅ Código compilando sem erros
  - ✅ Sistema rodando em produção (Oracle VM — api.pubsystem.com.br)
  - ✅ Última sessão: 2026-05-30 (ZD4 completo — operations, runbooks, incidents, webhooks, restore test)

---

## FASE 2 — ANÁLISE PONTA-A-PONTA (15 min)

Rastreie o código COMPLETO para a funcionalidade:

- [ ] **BACKEND:** Controller → Service → Repository → Query SQL
  - ↓ Arquivo: `backend/src/modulos/[módulo]/`
  - [ ] Validação de entrada (`@ValidatePipe` com DTO)
  - [ ] Autenticação (`@UseGuards`)
  - [ ] Autorização (`@Roles`)
  - [ ] `getTenantId()` — qual é o fallback?
  - [ ] Query raw SQL ou TypeORM?
  - [ ] `try/catch` com logging?
  - [ ] Transações?
  - [ ] Cache invalidation?

- [ ] **FRONTEND:** Page → Component → Hook → API call
  - ↓ Arquivo: `frontend/src/app/` ou `frontend/src/features/`
  - [ ] Rota protegida ou pública?
  - [ ] `AuthContext` ou cookie `authSession`?
  - [ ] Tenant context?
  - [ ] URL hardcoded ou `NEXT_PUBLIC_API_URL`?
  - [ ] Error handling?
  - [ ] Loading states?

- [ ] **BANCO:** Migrations → Schema → Indexes → Constraints
  - ↓ Arquivo: `backend/src/database/`
  - [ ] `tenant_id` nullable ou NOT NULL?
  - [ ] Foreign key para `tenants(id)`?
  - [ ] Índice em `(tenant_id, status)` ou similar?
  - [ ] Soft delete (`isActive`/`deletedAt`)?
  - [ ] Migration já foi executada em produção?

- [ ] **INFRA:** Docker → CI/CD → Secrets → Logs
  - ↓ Arquivo: `docker-compose.micro.yml` + `.github/workflows/`
  - [ ] Variáveis de ambiente documentadas?
  - [ ] Secrets expostos em logs?
  - [ ] Health checks?
  - [ ] Volumes persistentes?
  - [ ] `.env` existe em `~/pub-system/.env` na VM? (não está no git)
  - [ ] `gcs-credentials.json` é arquivo (não diretório)?
  - [ ] Disco da VM abaixo de 80%? (`df -h /`)
  - [ ] Build Docker acontece no CI runner, não na VM?
  - [ ] Rede `pub-network` com alias `postgres` para o container `pub-postgres`?

---

## FASE 3 — RISCOS CONHECIDOS (CHECKLIST SEGURANÇA)

Antes de tocar em código, verifique se a mudança afeta estas áreas de RISCO:

### 🔴 P0 — CRÍTICOS (se tocar, TESTE MUITO)

- [ ] **Autenticação / Sessão / Cookies** (`AuthContext.tsx`, `api.ts`, `login/route.ts`, `refresh/route.ts`)
  - ⚠️ **INVARIANTE OBRIGATÓRIA — NÃO REMOVER:** o `access_token` DEVE ser salvo no `sessionStorage['access_token']` após login, refresh e restore.
  - O `sessionStorage` é o único mecanismo de isolamento por aba no browser. Sem ele, múltiplas abas com usuários diferentes (admin, cozinheiro, caixa) ficam todas com o identidade do ÚLTIMO login.
  - O `refresh_token` httpOnly cookie é COMPARTILHADO entre abas do mesmo subdomínio — chamar `/auth/refresh` automaticamente no `restoreSession` retorna o JWT do último login, não o da aba.
  - Regra: `restoreSession()` → lê `sessionStorage['access_token']` → se ausente ou expirado → pede login explícito (NÃO chama `/auth/refresh` automaticamente).
  - Regra: interceptor 401 em `api.ts` → se `sessionStorage['access_token']` existe → redireciona para `/login` (NÃO faz refresh global).
  - O httpOnly cookie continua sendo a fonte para as chamadas de API (`withCredentials: true`). O `sessionStorage` é APENAS para identificar o usuário da aba no restore.
  - **Bug que JÁ aconteceu (2026-04-30):** remoção do sessionStorage em sprint de hardening quebrou multi-sessão. Corrigido no commit `9272727`.

- [ ] **Schedulers** (`QuaseProntoScheduler`, `MedalhaScheduler`)
  - SEMPRE validar `tenant_id` em WHERE

- [ ] **`getTenantId()`** em qualquer service
  - Verificar TODOS os fallbacks
  - Confirmar que não retorna null silenciosamente

- [ ] **WebSocket** (`pedidos.gateway.ts`, `base-tenant.gateway.ts`)
  - JWT verificado? Tenant correto?

- [ ] **Cache invalidation** (`cache-invalidation.service.ts`)
  - Usa `trackedKeys`? Ou `store.keys()`?
  - Filtra por `tenant_id`?

- [ ] **Migrations de banco**
  - Nunca drope coluna sem backup
  - Sempre crie migration reversa

- [ ] **🚨 ANTI-VAZAMENTO (obrigatório em TODO código novo ou editado)**
  - Página frontend exibe dados de entidade tenant-scoped? → **ZERO dados hardcoded** (usar `[]` ou skeleton)
  - Rota `@Public()` acessa repositório? → **Apenas `rawRepository` com `WHERE tenantId` explícito** (ou global justificado)
  - Rota autenticada busca lista? → **`BaseTenantRepository`** (filtro automático), nunca `rawRepository`
  - Tabela `plans` no banco bate com `PLAN_FEATURES` hardcoded? → Verificar com `SELECT code, features FROM plans ORDER BY code`
  - `buscarClientes()` no frontend usa `api` (autenticada)? → **Nunca `publicApi`** para rotas de busca tenant-scoped

### 🟠 P1 — ALTOS (se tocar, REVIEW EXTRA)

- [ ] Authentication (login, JWT, refresh token) — ver P0 acima sobre sessionStorage
- [ ] Authorization (`@Roles`)
- [ ] Multi-tenant data isolation (`WHERE tenant_id`)
- [ ] API endpoints públicos
- [ ] CI/CD pipeline
- [ ] **Plan Features & Limits** (`PlanFeaturesService`, `FeatureGuard`)
  - Backend: `@RequireFeature(Feature.X)` nos controllers protegidos
  - Backend: `requireLimitForTenant()` nos `create()` de services com limite
  - Frontend: `<FeatureGate feature={Feature.X}>` nas páginas protegidas
  - Limites vêm do banco (`plans` table), editáveis pelo SUPER_ADMIN
  - Fallback para `PLAN_LIMITS` hardcoded se banco indisponível

### 🟡 P2 — MÉDIOS (mudança normal, mas watch)

- [ ] Cache (in-memory, não Redis ainda)
- [ ] Performance queries (N+1?)
- [ ] Logs (não expõe dados sensíveis?)
- [ ] Error handling
- [ ] Documentation

---

## FASE 4 — ESTADO ATUAL VS DOCUMENTAÇÃO

Antes de refatorar, confirme se a documentação está correta vs código real:

**Status da documentação (atualizado 2026-05-31):**

| Documento | Status |
|-----------|--------|
| `README.md` | ✅ Atualizado (2026-04-16) |
| `docs/architecture/current-system.md` | ✅ Atualizado (2026-04-16) |
| `docs/architecture/infrastructure.md` | ✅ Atualizado (2026-04-16) |
| `docs/current/ARQUITETURA.md` | ✅ Atualizado (2026-04-16) |
| `docs/sessions/2026-04-16/` | ✅ Auditoria completa + sessão deploy infra |
| `docs/sessions/2026-05-21/` | ✅ Landing/login fix, lifecycle unificação, insertBefore fix, demo login fix |
| `docs/sessions/2026-05-22/` | ✅ insertBefore (commit) + checkout automático 8h gracioso |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD3.md` | ✅ Blue-green automático via CI |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_1_OPERATIONS_READONLY.md` | ✅ Painel operations readonly |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_2_EVENTOS_OPERACIONAIS.md` | ✅ Audit events operacionais |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_3_ALERTAS_EXTERNOS.md` | ✅ Alerting BullMQ |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_4_RUNBOOKS_INCIDENTES.md` | ✅ 14 runbooks acoplados |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_5_INCIDENT_IMPACT_ACK.md` | ✅ ImpactScope x13 + ACK |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_6_WEBHOOKS_EXTERNOS.md` | ✅ GitHub/Sentry/Uptime/Synthetic |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_7_OPERATIONS_HEALTH.md` | ✅ Volume fix + TTL fix + allowlist |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_8_RESTORE_TEST_PRODUCAO.md` | ✅ PostgreSQL 18 fix + validação produção |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_9_UX_COCKPIT_INCIDENTES.md` | ✅ Abas Ativos/Fechados/Todos + highlight |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_FINAL_VALIDACAO_PRODUCAO.md` | ✅ Checklist completo + restore PASSED |
| `docs/operations/ZD4-FINAL-validacao-producao.md` | ✅ Checklist operacional |
| `docs/operations/incident-impact-scope.md` | ✅ 13 escopos de impacto |
| `docs/operations/external-alerting.md` | ✅ Configuração dos 4 providers |
| `docs/operations/external-webhooks.md` | ✅ Referência de endpoints e formatos |
| `docs/operations/operations-events.md` | ✅ Audit events operacionais |
| `docs/operations/runbooks-catalog.md` | ✅ Catálogo 14 runbooks |
| `regra-de-ouro.md` | ✅ Atualizado com regras 6-13 (2026-04-16) |

**Padrões atuais confirmados:**

| Padrão | Resposta correta |
|--------|-----------------|
| `tenant_id` fonte | Ordem: `TenantContextService` → `request.tenant.id` → `request.user.tenantId` → `x-tenant-id` header |
| Cache | `keyv` in-memory com `trackedKeys` Set estático (Redis em backlog) |
| Banco | TypeORM + raw SQL em lugares específicos |
| Logs | Winston (não `console.log`) |
| Frontend HTTP | `axios` com interceptor JWT via `api.ts` |
| Frontend URL base | `NEXT_PUBLIC_API_URL` (env var) |
| Deploy | Blue-green automático: `pub-backend-blue` (3001) ↔ `pub-backend-green` (3002) |
| Backup restore | `psql -d URL -c 'CREATE/DROP DATABASE'` (PostgreSQL 18 compat) |
| Incidents API | `statusIn` (comma-separated) para filtro multi-status |
| Runbooks | 14 definições em `runbooks.registry.ts` — auto-attached a incidentes |

---

## FASE 5 — TESTES E VALIDAÇÃO PRÉ-DEPLOY

Antes de abrir PR, execute:

```bash
# Backend
cd backend
npm run lint            # ESLint sem erros
npm run build           # Compila (tsc)
npm test                # Testes passam (ou skip com --passWithNoTests)
npm run typeorm:migration:run  # Migrations rodam sem erro

# Frontend
cd frontend
npm run lint            # ESLint sem erros
npm run build           # Next.js build sem erro

# Verificações manuais
docker compose up -d
curl http://localhost:3000/health
# Frontend: http://localhost:3001
```

---

## 📌 TEMPLATE — O QUE PEDIR À IA

Quando mandar uma IA fazer algo no pub-system, use este template:

```markdown
# Task: [Nome da tarefa]

## 📋 Contexto
- Sistema: pub-system (SaaS multi-tenant)
- Arquivo(s) afetado(s): backend/src/modulos/[módulo]/xxx.service.ts
- Razão: [brief description]
- Status produção: ✅ LIVE em Oracle VM (api.pubsystem.com.br)

## ⚠️ Restrições (OBRIGATÓRIO VERIFICAR)
- [ ] Validar tenant_id em todas as queries
- [ ] Usar getTenantId() do contexto (ordem de precedência)
- [ ] Adicionar @ValidatePipe em DTOs
- [ ] Cache invalidation precisa atualizar trackedKeys
- [ ] Logs estruturados com Winston, não console.log

## 📚 Antes de Começar
1. Leia: docs/architecture/current-system.md (seção [X])
2. Leia: docs/sessions/2026-04-16/ (auditoria completa)
3. Verifique: git log --oneline -- [arquivo] (últimas mudanças)
4. Checklist: [indique riscos P0/P1/P2 relevantes]

## 🎯 O Que Fazer
[Descrição clara da tarefa]

## ✅ Critério de Aceitação
- [ ] Compila sem erro
- [ ] Testes passam (ou indicar skip)
- [ ] Documentação atualizada se necessário
- [ ] Sem warnings de lintingo banco de dado 
- [ ] Código revisado contra checklist de riscos
```

---

## 🔗 ESTRUTURA RÁPIDA — Onde Procurar Info

```
pub-system/
├── docs/
│   ├── architecture/
│   │   └── current-system.md   ← SEMPRE ler 1º
│   ├── current/
│   │   ├── ARQUITETURA.md      ← Verificar 2º
│   │   ├── PERMISSOES.md       ← Se auth
│   │   └── TROUBLESHOOTING.md  ← Se fix
│   ├── sessions/
│   │   └── 2026-04-16/         ← Última sessão (auditoria)
│   └── database/
│       └── migrations.md       ← Se banco
├── backend/
│   ├── src/
│   │   ├── modulos/            ← [módulo aqui]
│   │   └── database/
│   │       └── migrations/     ← Schema changes
│   └── package.json            ← Dependências reais
├── frontend/
│   └── src/app/                ← [feature aqui]
└── .github/workflows/
    └── ci.yml                  ← Deploy pipeline
```

---

## 🚨 RED FLAGS — PARE E PERGUNTE

Se você ver QUALQUER UM destes padrões, PARE e confirme com o time:

🛑 **"Vou adicionar nova dependência"**
→ Verificar: `package.json` real vs documentado

🛑 **"Vou mudar a query do `getTenantId()`"**
→ Verificar: TODOS os lugares onde é usado (service + gateway + scheduler)

🛑 **"Vou deletar migration ou tabela"**
→ Verificar: há dados em produção? Backups?

🛑 **"Vou remover/adicionar campo no schema"**
→ Verificar: migration foi criada? Irá reverter OK?

🛑 **"Vou mudar variável de ambiente"**
→ Verificar: documentado em `ENV_VARS.md`? Secrets no `.env` da VM?
→ O `.env` da VM NÃO está no git — qualquer recriação do servidor perde o arquivo
→ Backup: `docker inspect pub-backend --format '{{range .Config.Env}}{{println .}}{{end}}'`

🛑 **"Vou mexer em WebSocket ou Cache"**
→ Verificar: testes de multi-tenant funcionam?

🛑 **"Código tem query SQL raw"**
→ Verificar: por que não usar TypeORM? Segurança?

🛑 **"Vou fazer deploy / mexer no CI"**
→ NUNCA fazer `docker build` na VM Oracle (1GB RAM = OOM kill)
→ NUNCA usar `docker system prune --volumes` em produção
→ NUNCA usar `git pull` no servidor (sem credenciais GitHub)
→ SEMPRE usar `ServerAliveInterval=30` em SSH para operações longas
→ Verificar disco antes: `df -h /` — manter abaixo de 80%

🛑 **"Backend não conecta no banco" / `EHOSTUNREACH`"**
→ Verificar alias da rede: `docker inspect pub-postgres` tem alias `postgres`?
→ Se não: `docker network connect --alias postgres pub-network pub-postgres`
→ Se rede corrompida: recriar com `docker network rm pub-network && docker network create pub-network`

🛑 **"Vou fazer upgrade para vX.Y / versão maior existe"**
→ SEMPRE verificar antes: `npm view <pacote> versions --json | ConvertFrom-Json | Select-Object -Last 10`
→ Nunca assumir que major version existe sem confirmar no npm
→ Nunca gerar prompt de upgrade sem verificar disponibilidade real

---

## 📋 CHECKLIST FINAL (PÓS-CÓDIGO)

Antes de commitar:

- [ ] Documentação atualizada (`docs/sessions/YYYY-MM-DD/RELATORIO_SESSAO.md`)
- [ ] Código sem `console.log` (usar Winston)
- [ ] Sem hardcoded URLs ou secrets
- [ ] Tenant isolation verificada (`WHERE tenant_id = :tenantId`)
- [ ] Testes passam ou skip justificado
- [ ] Linting sem warnings
- [ ] Sem comentários `TODO` ou `FIXME`
- [ ] Error messages claras (não expõe stack trace)
- [ ] Cache invalidation atualizada se necessário
- [ ] Git commit message descreve PORQUÊ (não só O QUÊ)
- [ ] Pronto para revisar em PR
