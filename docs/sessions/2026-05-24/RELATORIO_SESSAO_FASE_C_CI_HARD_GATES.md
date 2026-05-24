# Relatório — Fase C: CI/CD Hard Gates

**Data:** 2026-05-24  
**Fase:** C — CI/CD Hard Gates com diagnóstico de dependências

---

## Diagnóstico de peer dependencies

| Projeto | Comando | Resultado | Causa | Ação |
|---------|---------|-----------|-------|------|
| backend | `npm install --package-lock-only` | ✅ PASS (exit 0) | Sem conflitos | `--legacy-peer-deps` removido |
| frontend | `npm install --package-lock-only` | ✅ PASS (exit 0) | `EBADENGINE` warning apenas (Node 20.17 vs 20.19+) — não é conflito real | `--legacy-peer-deps` removido |

**Por que `--legacy-peer-deps` existia:**  
Resíduo histórico do upgrade NestJS v10 → v11 + atualização do `@nestjs/swagger`. Ambos foram
alinhados em fases anteriores. A flag nunca mais foi necessária mas continuou nos arquivos por inércia.

**Único warning real encontrado (frontend):**
```
EBADENGINE: eslint-visitor-keys@5.0.1 requires node '^20.19.0 || ^22.13.0 || >=24'
current: node v20.17.0
```
Não é conflito de peer deps, é apenas aviso de engine. Não afeta a build. O CI usa Node 22
(`NODE_VERSION: 22`), o que satisfaz o requisito.

---

## npm audit

| Projeto | `npm audit --audit-level=critical` | Resultado |
|---------|-----------------------------------|-----------|
| backend | executado localmente | ✅ **0 vulnerabilidades** |
| frontend | executado localmente | ✅ **0 vulnerabilidades** |

**Decisão:** Tornar bloqueante imediatamente (Opção A — resultado ideal).

---

## Mudanças no CI (`.github/workflows/ci.yml`)

| Mudança | Antes | Depois |
|---------|-------|--------|
| `npm ci --legacy-peer-deps` (backend job) | presente | `npm ci` |
| `npm ci --legacy-peer-deps` (tenant-isolation job) | presente | `npm ci` |
| `npm ci --legacy-peer-deps` (frontend job) | presente | `npm ci` |
| `npm ci --legacy-peer-deps` (e2e-public-smoke job) | presente | `npm ci` |
| `npm ci --legacy-peer-deps` (post-deploy smoke) | presente | `npm ci` |
| `Run public smoke tests` — `continue-on-error: true` | tolerava falha | **removido** — bloqueante |
| `Backend audit` — `npm audit ... \|\| true` | silenciava falha | **removido** — bloqueante |
| `Frontend audit` — `npm audit ... \|\| true` | silenciava falha | **removido** — bloqueante |
| Job `security` — sem `npm install` | audit falharia silenciosamente | `npm ci` antes de cada audit |

---

## Mudanças nos Dockerfiles

| Arquivo | Antes | Depois |
|---------|-------|--------|
| `backend/Dockerfile` | `RUN npm install --legacy-peer-deps` | `RUN npm install` |
| `backend/Dockerfile.micro` | `RUN npm install --legacy-peer-deps --production=false` | `RUN npm install --production=false` |
| `backend/Dockerfile.prod` (stage 1) | `RUN npm ci --legacy-peer-deps` | `RUN npm ci` |
| `backend/Dockerfile.prod` (stage 2) | `RUN npm ci --only=production --legacy-peer-deps` | `RUN npm ci --only=production` |

---

## Gates bloqueantes (estado pós-Fase C)

| Check | Bloqueante? | Observação |
|-------|------------|-----------|
| Backend tsc | ✅ Sim | nunca teve tolerância |
| Backend build | ✅ Sim | nunca teve tolerância |
| Backend unit + E2E tests | ✅ Sim | nunca teve tolerância |
| Tenant isolation (unit) | ✅ Sim | nunca teve tolerância |
| Frontend build | ✅ Sim | nunca teve tolerância |
| Public smoke test | ✅ **Agora bloqueante** | era `continue-on-error: true` |
| npm audit crítico (backend) | ✅ **Agora bloqueante** | era `|| true` |
| npm audit crítico (frontend) | ✅ **Agora bloqueante** | era `|| true` |

---

## Gates informativos (continue-on-error mantido intencionalmente)

| Job | Step | Justificativa |
|-----|------|--------------|
| `tenant-isolation` | Preparar banco para E2E | Rebuild pode falhar por timing — não é crítico para gate |
| `tenant-isolation` | `rls:readiness check` | Informativo de estado de RLS |
| `tenant-isolation` | Auth + permissions E2E | Requer credenciais/seed complexo — experimental |
| `deploy-staging` | Post-deploy smoke test | Diagnóstico pós-deploy; rollback gerenciado por `if: failure()` |

---

## O que não foi alterado

- Fluxo de login, auth, refresh token
- Multi-aba e sessionStorage
- Banco de dados e migrations
- Frontend funcional
- WebSocket
- Pagamentos
- Deploy na VM Oracle (apenas o step de install foi simplificado)

---

## Validações

| Teste | Resultado |
|-------|-----------|
| `npx tsc --noEmit` (backend) | ✅ PASS |
| `npx jest --no-coverage` (backend) | ✅ 927/927 PASS |
| `npm audit --audit-level=critical` (backend) | ✅ 0 vulnerabilidades |
| `npm audit --audit-level=critical` (frontend) | ✅ 0 vulnerabilidades |
| `npm install --package-lock-only` sem `--legacy-peer-deps` (backend) | ✅ PASS |
| `npm install --package-lock-only` sem `--legacy-peer-deps` (frontend) | ✅ PASS |

---

## Riscos residuais

- **EBADENGINE (frontend local):** `eslint-visitor-keys@5.0.1` requer Node 20.19+. A máquina
  local tem 20.17.0. O CI usa Node 22, que satisfaz o requisito. Sem impacto.
- **Post-deploy smoke:** continua como informativo — se falhar não reverte deploy (reverte apenas
  o health check). Virar bloqueante requer que o smoke test seja mais confiável.
- **Tenant isolation E2E com credenciais:** ainda `continue-on-error: true` — virar bloqueante
  requer seed isolado no CI.

---

## Documentação criada/atualizada

| Arquivo | Ação |
|---------|------|
| `docs/operations/ci-cd-hard-gates.md` | Criado |
| `docs/operations/production-hardening-checklist.md` | Atualizado — seção CI/CD |
| `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_C_CI_HARD_GATES.md` | Criado (este arquivo) |

---

## Próxima fase

**Fase E — Auditoria multi-tenant e allowlist de uso unsafe:**
- Mapear uso de `query()` raw e `createQueryBuilder()` sem filtro de tenant
- Auditar endpoints que podem vazar dados cross-tenant
- Verificar se `TenantGuard` está presente em todos os controllers críticos
- Documentar allowlist de usos unsafe aprovados vs pendentes de correção
