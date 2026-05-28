# Fase ZD-GLOBAL — Relatório de Estado Atual do Deploy

**Data:** 28/05/2026  
**Sessão:** ZD-GLOBAL — Deploy Seguro Universal  
**Status:** 📝 Mapeamento Inicial

---

## 1. Resumo Executivo do Estado Atual

| Item | Estado Atual | Risco Identificado |
|------|--------------|-------------------|
| Como o deploy sobe o backend | Kill container antigo → start novo | **ALTO** — Sem container candidato |
| Backend antigo morto antes de validar novo | ✅ Sim — `docker kill` antes de health check | **CRÍTICO** — Downtime garantido se novo falhar |
| Container candidato existe | ❌ Não existe | **ALTO** — Sem blue-green |
| Imagem anterior preservada | ❌ Não — apenas `pub-backend:latest` | **MÉDIO** — Rollback depende de rebuild ou cache |
| Rollback automático mexe no banco | ⚠️ Sim — `rollback.sh` sem `--code-only` no CI | **CRÍTICO** — Pode restaurar banco automaticamente |
| Smoke pós-deploy é bloqueante | ❌ Não — `continue-on-error: true` | **ALTO** — Deploy continua mesmo com smoke falhando |
| Migrations reais testadas no CI | ⚠️ Parcial — `schema:sync` usado, não migrations reais | **MÉDIO** — Diferença entre CI e produção |
| Health readiness além de /health | ✅ Sim — `/health/ready` existe e é completo | ✅ OK |
| Testes sintéticos de jornadas críticas | ❌ Não existem | **ALTO** — Não detecta login quebrado |
| Cleanup pode apagar imagem necessária | ⚠️ Sim — `docker image prune -af` sem filtro | **MÉDIO** — Pode remover imagem de rollback |

---

## 2. Fluxo de Deploy Atual (CI/CD)

### 2.1 Pipeline Atual (`.github/workflows/ci.yml`)

```
1. Build Docker image no runner → pub-backend:latest
2. Criar git bundle
3. Enviar bundle + imagem para VM
4. Na VM:
   - docker kill pub-backend (❌ MATA ANTES DE VALIDAR)
   - docker rm pub-backend
   - docker run pub-backend:latest (❌ SOBE DIRETO NA PORTA 3000)
5. Health check (15 tentativas × 10s)
6. Se falhar:
   - ❌ Chama `rollback.sh --force` (SEM --code-only!)
   - ❌ Rollback pode restaurar o banco!
7. Cleanup:
   - docker image prune -af (❌ Pode apagar imagem útil)
```

### 2.2 Problemas Identificados

| Problema | Local | Impacto |
|----------|-------|---------|
| Kill antes de validar | `ci.yml:469-470` | Backend fica indisponível durante deploy |
| Sem porta alternativa para candidate | `ci.yml:472-487` | Não é possível testar antes de trocar tráfego |
| Rollback restaura banco | `ci.yml:585` | `bash scripts/rollback.sh --force` — sem `--code-only` |
| Smoke test não bloqueia | `ci.yml:569` | `continue-on-error: true` |
| Cleanup agressivo | `ci.yml:547` | `docker image prune -af` sem preservação |

---

## 3. Health Check Atual

### 3.1 Endpoints Existentes

| Endpoint | Status | O que verifica |
|----------|--------|---------------|
| `GET /health` | ✅ OK | Banco (ping básico) |
| `GET /health/live` | ✅ OK | Processo vivo (uptime) |
| `GET /health/ready` | ✅ OK | Banco, Redis, BullMQ, RLS, SMTP |
| `GET /health/metrics` | ✅ OK | Métricas detalhadas (requer auth) |

### 3.2 Verificações do `/health/ready`

- ✅ Database ping
- ✅ Redis (cache-manager)
- ✅ BullMQ (Redis queues)
- ✅ RLS status (tabelas protegidas)
- ✅ SMTP (se habilitado)

---

## 4. Rollback Atual

### 4.1 Script `scripts/rollback.sh`

| Modo | Implementado | Usado no CI |
|------|--------------|-------------|
| `--code-only` | ✅ Sim | ❌ Não — CI chama sem flag |
| `--db-only` | ✅ Sim | N/A |
| `full` (padrão) | ✅ Sim | ✅ Sim — restaura banco! |

### 4.2 Rollback no CI (Problema CRÍTICO)

```yaml
# ci.yml linha 585
"cd ~/pub-system && bash scripts/rollback.sh --force"
```

**Problema:** Não usa `--code-only`, então em modo `full` restaura o banco automaticamente!

---

## 5. Smoke Tests Atuais

### 5.1 Backend

| Script | Existe | Cobertura |
|--------|--------|-----------|
| `scripts/smoke-test.ts` | ✅ Sim | Básico — health, public pages |
| `scripts/smoke-critical.ts` | ❌ Não | Não existe — precisa criar |

### 5.2 Frontend

| Script | Existe | Cobertura |
|--------|--------|-----------|
| `test:e2e:public-smoke` | ✅ Sim | Páginas públicas (sem auth) |
| `test:e2e:critical-authenticated` | ❌ Não | Não existe — precisa criar |

---

## 6. Feature Flags Atuais

### 6.1 Flags Existentes (de fases anteriores)

| Flag | Propósito | Status |
|------|-----------|--------|
| `RLS_ENABLED` | Row Level Security | ✅ Existe |
| `RLS_DRY_RUN` | RLS modo dry-run | ✅ Existe |
| `EMAIL_ENABLED` | SMTP | ✅ Existe |
| `SENTRY_ENABLED` | Observabilidade | ✅ Existe |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | Segurança webhook | ✅ Existe |
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | Hard delete tenant | ✅ Existe |
| `BACKUP_RESTORE_TEST_ENABLED` | Teste de backup | ✅ Existe |

### 6.2 Flags Ausentes (para mudanças P0/P1)

| Flag Necessária | Propósito | Status |
|-----------------|-----------|--------|
| `AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED` | Auto-ativação I2 | ❌ Não existe |
| `FUNCIONARIOS_WS_ENABLED` | WebSocket de funcionários | ❌ Não existe |
| `ONBOARDING_PREPARO_REQUIRED_ENABLED` | 1º ambiente = PREPARO | ❌ Não existe |
| `NEW_CHECKOUT_FLOW_ENABLED` | Novo fluxo de checkout | ❌ Não existe |
| `NEW_ORDER_FLOW_ENABLED` | Novo fluxo de pedido | ❌ Não existe |

---

## 7. Infraestrutura Docker Atual

### 7.1 Imagens Docker na VM

| Imagem | Tag | Propósito |
|--------|-----|-----------|
| pub-backend | `latest` | Única tag usada | ❌ Sem `previous`, `current`, `candidate` |

### 7.2 Container Pattern

| Pattern | Status | Problema |
|---------|--------|----------|
| Blue-Green | ❌ Não existe | Deploy direto na porta 3000 |
| Canary | ❌ Não existe | Sem porta alternativa |
| Candidate + Validado | ❌ Não existe | Kill antes de validar |

---

## 8. Riscos Priorizados

### 🔴 Risco CRÍTICO — P0

1. **Rollback restaura banco automaticamente**
   - Arquivo: `.github/workflows/ci.yml:585`
   - Ação: Adicionar `--code-only` ao rollback

2. **Backend antigo morto antes de validar novo**
   - Arquivo: `.github/workflows/ci.yml:469-470`
   - Ação: Implementar pattern de container candidato

### 🟠 Risco ALTO — P1

3. **Sem smoke crítico de jornadas**
   - Ação: Criar `scripts/smoke-critical.ts`

4. **Cleanup pode apagar imagem de rollback**
   - Arquivo: `.github/workflows/ci.yml:547`
   - Ação: Preservar `previous`, `current`, `candidate`

5. **Smoke test não bloqueia deploy**
   - Arquivo: `.github/workflows/ci.yml:569`
   - Ação: Remover `continue-on-error: true` para smoke crítico

### 🟡 Risco MÉDIO — P2

6. **Schema:sync vs migrations reais**
   - Arquivo: `.github/workflows/ci.yml:86`
   - Ação: Validar migrations reais no CI

7. **Sem feature flags para áreas P0/P1**
   - Ação: Documentar e implementar flags

---

## 9. Checklist de Implementação ZD-GLOBAL

### Entregáveis Obrigatórios

| # | Entregável | Status |
|---|-----------|--------|
| 1 | Relatório de estado atual | ✅ Em progresso |
| 2 | CI/CD com rollback --code-only | ⏳ Pendente |
| 3 | Pattern de container candidato | ⏳ Pendente |
| 4 | Preservação de imagens Docker | ⏳ Pendente |
| 5 | Smoke crítico universal | ⏳ Pendente |
| 6 | Feature flags documentadas | ⏳ Pendente |
| 7 | Expand-and-contract migrations | ⏳ Pendente |
| 8 | Runbook de incidente | ⏳ Pendente |
| 9 | Blue-green documentado | ⏳ Pendente |
| 10 | Smoke E2E autenticado | ⏳ Pendente |
| 11 | Relatório final | ⏳ Pendente |

---

## 10. Próximos Passos

1. ✅ Criar este relatório de estado atual
2. 🔄 Atualizar CI/CD para rollback `--code-only`
3. 🔄 Implementar pattern de container candidato
4. 🔄 Preservar imagens Docker
5. 🔄 Criar smoke crítico
6. 🔄 Documentar feature flags
7. 🔄 Documentar expand-and-contract
8. 🔄 Criar runbook de incidente
9. 🔄 Documentar blue-green
10. 🔄 Criar smoke E2E autenticado
11. 🔄 Entregar relatório final

---

**Data/Hora:** 28/05/2026 10:20 UTC-3  
**Responsável:** Cascade AI  
**Status:** Mapeamento concluído, implementação iniciada
