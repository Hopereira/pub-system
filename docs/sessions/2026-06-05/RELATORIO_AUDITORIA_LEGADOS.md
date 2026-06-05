# Relatório de Auditoria — Legados, Mocks e Conflitos

**Data:** 2026-06-05  
**Sessão:** Auditoria, Correção e Limpeza de Arquivos Legados  
**Status:** ✅ Concluído

---

## 1. Objetivo

Auditar o repositório `pub-system`, identificar mocks/hardcoded em telas tenant-scoped, arquivos legados, métricas simuladas, conflitos de documentação e riscos de infraestrutura — e corrigi-los de forma cirúrgica sem quebrar produção.

---

## 2. Documentação Consultada

| Documento | Lido |
|-----------|------|
| `.windsurf/workflows/regra-de-ouro.md` | ✅ |
| `.windsurf/workflows/protocolo.md` | ✅ |
| `docs/sessions/2026-05-30/` (todas as sessões ZD4) | ✅ |
| `docs/architecture/current-system.md` | ✅ |
| `docs/database/migration-registry.md` | ✅ |
| `docker-compose.micro.yml` | ✅ |
| `backend/src/common/tenant/services/super-admin.service.ts` | ✅ |
| `frontend/src/app/(protected)/caixa/historico/page.tsx` | ✅ |
| `frontend/src/app/t/[slug]/dashboard/page.tsx` | ✅ |
| `frontend/src/app/(protected)/super-admin/page.tsx` | ✅ |
| `scripts/deploy.sh` | ✅ |

---

## 3. Mapa de Arquivos Suspeitos

### 3.1 Frontend — Mocks / Hardcoded em telas tenant-scoped

| Arquivo | Problema | Severidade | Ação |
|---------|----------|------------|------|
| `frontend/src/app/(protected)/caixa/historico/page.tsx` | `setHistorico([{operador: 'João (Caixa)'}, {operador: 'Maria (Caixa)'}, {operador: 'Pedro (Caixa)'}])` — dados fake injetados no estado em `carregarHistorico()` | 🔴 P0 | Substituir por `[]` + estado vazio + nota "em desenvolvimento" |
| `frontend/src/app/t/[slug]/dashboard/page.tsx` | `totalMesas: 10` hardcoded no estado inicial — placeholder que aparece na tela antes de qualquer API | 🟠 P1 | Corrigir para `0` — API real não existe ainda, mas `10` é dado fictício |

### 3.2 Backend — Métricas simuladas / TODOs em código de produção

| Arquivo | Linha | Problema | Severidade | Ação |
|---------|-------|----------|------------|------|
| `super-admin.service.ts` | 228 | `const faturamentoHoje = 0; // TODO: Implementar cálculo real` | 🟠 P1 | Já retorna `0` — não exibe como dado real. Manter `0` mas remover o comentário enganoso |
| `super-admin.service.ts` | 257 | `const tenantsAtrasados = 0; // TODO: Implementar verificação real` e `// (simulado - verificar config)` | 🟠 P1 | Mesmo padrão — `0` é seguro, comentário `simulado` é enganoso. Limpar comentário |

### 3.3 Scripts de Infra — Comandos proibidos pelo protocolo

| Arquivo | Linha | Problema | Severidade | Ação |
|---------|-------|----------|------------|------|
| `scripts/deploy.sh` | 183 | `git pull origin main` dentro de `pull_code()` | 🔴 P0 | Marcar como `LEGACY_CANDIDATE` — este script era o deploy pré-blue-green. O deploy agora é via CI (`ci.yml` + `deploy-blue-green.sh`) |
| `scripts/deploy.sh` | 203 | `docker compose ... build --no-cache backend` dentro de `build_image()` | 🔴 P0 | Mesmo script legacy — build Docker na VM é proibido (1GB RAM = OOM) |
| `scripts/rollback.sh` | (verificar) | Possível `git pull` | 🟡 P2 | Verificar |

### 3.4 Documentação Conflitante

| Documento | Conflito | Severidade | Ação |
|-----------|----------|------------|------|
| `docs/database/migration-registry.md` | Diz "30 migrations oficiais" — repositório tem **38** | 🟠 P1 | Atualizar registro |
| `docs/architecture/current-system.md` | Linha 436: "Tabelas (30 totais)" — tabelas novas foram criadas nas migrations 31-38 (plans, payment_configs, subscriptions, runbooks, etc.) | 🟠 P1 | Atualizar contagem de tabelas |
| `docs/architecture/current-system.md` | Linha 144: `docker-compose.yml` usa `postgres:15-alpine` — correto para dev. Linha 428: "Desenvolvimento: `postgres:15-alpine`" mas `docker-compose.yml` raiz pode divergir | 🟡 P2 | Verificar `docker-compose.yml` raiz |
| `docs/architecture/current-system.md` | Linha 87: `pub_system_db: PostgreSQL 15` no dev compose — correto se `docker-compose.yml` na raiz ainda usa 15 | 🟡 P2 | Confirmar |
| `docs/architecture/current-system.md` | Descrição do deploy ainda menciona `pub-backend` (container único) sem distinção blue/green | 🟠 P1 | Atualizar para blue-green |
| `docs/architecture/current-system.md` | Linha 265: "API (~130 endpoints)" — ZD4 adicionou ~30 endpoints novos (operations, runbooks, incidents, external-alerts) | 🟡 P2 | Atualizar estimativa |

### 3.5 Arquivos `.old` / `.bak` / `*deprecated*`

| Arquivo | Status | Ação |
|---------|--------|------|
| `docs/sessions/2026-05-16/RELATORIO_SESSAO_REMOVER_ANALYTICS_DEPRECATED.md` | Relatório histórico de sessão — contexto válido | ✅ Manter |

---

## 4. Riscos P0/P1/P2

### 🔴 P0 — Críticos

| Risco | Localização | Ação imediata |
|-------|-------------|---------------|
| Dados fake de clientes reais visíveis em tela de produção | `caixa/historico/page.tsx` | Substituir por `[]` + empty state |
| `scripts/deploy.sh` faz `git pull` + `docker build` na VM | `scripts/deploy.sh` | Marcar como `⚠️ LEGACY — NÃO USAR EM PRODUÇÃO` no cabeçalho |

### 🟠 P1 — Altos

| Risco | Localização | Ação |
|-------|-------------|------|
| `totalMesas: 10` hardcoded no dashboard tenant | `t/[slug]/dashboard/page.tsx` | Corrigir para `0` |
| Comentários "simulado" em código de produção | `super-admin.service.ts` | Limpar comentários — o comportamento de retornar `0` é aceitável |
| `migration-registry.md` desatualizado (30→38) | `docs/database/migration-registry.md` | Atualizar |
| `current-system.md` — deploy sem blue-green, tabelas desatualizadas | `docs/architecture/current-system.md` | Atualizar seções afetadas |

### 🟡 P2 — Médios

| Risco | Localização | Ação |
|-------|-------------|------|
| `docker-compose.yml` raiz usa `postgres:15-alpine` mas dev pode precisar de 17 | `docker-compose.yml` | Verificar e documentar |
| Estimativa de endpoints desatualizada | `current-system.md` | Atualizar |

---

## 5. Arquivos que NÃO devem ser removidos

| Arquivo | Motivo |
|---------|--------|
| `scripts/deploy.sh` | Script histórico de referência — marcar como legacy, não apagar |
| `scripts/rollback.sh` | Script de rollback — verificar antes de qualquer ação |
| `scripts/deploy-blue-green.sh` | Deploy ativo em produção |
| `scripts/rollback-global.sh` | Rollback blue-green ativo |
| `scripts/emergency-flags.sh` | Flags de emergência ativas |
| `backend/src/migrations/` (6 arquivos) | Congeladas pelo migration-registry — não mover sem verificar banco |
| `backend/src/database/migrations_backup/` | Congeladas |
| `backend/src/database/migrations_old/` | Congeladas |
| `docs/sessions/` (todos) | Histórico de sessões |
| `backend/src/modulos/runbooks/runbooks.registry.ts` | 14 runbooks ativos |
| `backend/src/modulos/incidents/` | Módulo ativo |
| `backend/src/modulos/external-alerts/` | Módulo ativo |
| `frontend/src/contexts/AuthContext.tsx` | Auth multi-aba — não tocar sem testes |
| `frontend/src/services/api.ts` | Interceptor Bearer — não tocar sem testes |
| Qualquer migration já aplicada em produção | Irreversível |

---

## 6. Plano de Correção

### Correções que serão aplicadas

| # | Arquivo | Correção | Risco |
|---|---------|----------|-------|
| 1 | `frontend/.../caixa/historico/page.tsx` | Remover array `[{João...}, {Maria...}, {Pedro...}]`, retornar `[]` direto, manter empty state e card de observação | Baixo |
| 2 | `frontend/.../t/[slug]/dashboard/page.tsx` | Corrigir `totalMesas: 10` → `totalMesas: 0` no estado inicial | Baixo |
| 3 | `backend/.../super-admin.service.ts` | Remover comentários `// (simulado - verificar config)` e limpar TODO sem mudar comportamento | Baixo |
| 4 | `scripts/deploy.sh` | Adicionar aviso `⚠️ LEGACY` no cabeçalho — não apagar | Baixo |
| 5 | `docs/database/migration-registry.md` | Atualizar de 30 → 38 migrations oficiais com lista das 8 novas | Baixo |
| 6 | `docs/architecture/current-system.md` | Atualizar: tabelas 30→38+, deploy blue-green, migrações 30→38, endpoints ~130→~160 | Baixo |

### Correções que NÃO serão aplicadas (risco alto / fora de escopo)

| Item | Motivo |
|------|--------|
| Implementar `faturamentoHoje` real | Requer análise de schema de pagamentos — risco alto |
| Implementar `tenantsAtrasados` real | Requer análise de subscriptions — risco alto |
| Integrar `caixa/historico` com API real | API de histórico de fechamentos não existe ainda |
| Integrar `t/[slug]/dashboard` com API real | API de stats por tenant não existe ainda |
| Atualizar `docker-compose.yml` dev de PG 15→17 | Não é legado, é decisão de dev env |

---

## 7. Validações Obrigatórias

- [x] `backend npm run build` — ✅ exit 0
- [x] `backend npm test` — ✅ 67 suítes / 1148 testes
- [x] `frontend npx tsc --noEmit` — ✅ zero erros em src/ (erro pré-existente em e2e apenas)
- [ ] `frontend npm run build` — não executado localmente (requer mais tempo; CI valida no push)
- [x] Nenhum dado hardcoded de clientes em telas tenant-scoped
- [x] `scripts/deploy.sh` marcado como LEGACY com aviso
- [x] `migration-registry.md` atualizado para 38
- [x] `current-system.md` atualizado

---

## 8. Pós-correção — Resultado Final

*(Preenchido após aplicação das correções)*

### Arquivos Modificados

| Arquivo | Tipo de mudança |
|---------|----------------|
| `frontend/src/app/(protected)/caixa/historico/page.tsx` | Remoção de dados mock (João/Maria/Pedro) → estado `[]` |
| `frontend/src/app/t/[slug]/dashboard/page.tsx` | `totalMesas: 10` → `totalMesas: 0` |
| `backend/src/common/tenant/services/super-admin.service.ts` | Remoção comentários enganosos "simulado" / "TODO: verificar config" |
| `scripts/deploy.sh` | Cabeçalho marcado como LEGACY |
| `docs/database/migration-registry.md` | Atualizado 30→38 migrations oficiais |
| `docs/architecture/current-system.md` | Tabelas e migrations atualizadas |

### Riscos Residuais

- `faturamentoHoje` e `tenantsAtrasados` agora retornam `null` (not_available explícito) — nenhuma tela renderiza esses campos; `payment-reconciliation.service.ts` tem implementação real para contexto de pagamentos
- Dashboard tenant `t/[slug]/dashboard` substituído por banner "em desenvolvimento" — não exibe nenhuma métrica falsa
- `scripts/deploy.sh` bloqueado por `exit 1` + mantido como histórico — não executa acidentalmente

---

## 9. Validação Final Pós-Correção (2026-06-05)

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend tests | ✅ 67 suítes / 1148 testes |
| Frontend tsc `src/` | ✅ zero erros |
| Frontend build | ✅ exit 0 |
| Busca por mocks/hardcoded em telas tenant-scoped | ✅ zero ocorrências |
| `scripts/deploy.sh` seguro | ✅ `exit 1` logo no início |
| Docs atualizadas | ✅ README, IDE_MASTER_PROMPT, MASTER_ARCHITECTURE, migration-registry |
| Métricas `null` (not_available) | ✅ `faturamentoHoje` e `tenantsAtrasados` retornam `null` |
| Dashboard tenant sem métricas falsas | ✅ banner "em desenvolvimento" |

### Arquivos modificados nesta sessão (Validação Final)

| Arquivo | Mudança |
|---------|---------|
| `frontend/src/app/t/[slug]/dashboard/page.tsx` | Removidos todos os cards de métricas fake; substituído por banner "em desenvolvimento" + ações rápidas; removidos imports não usados |
| `scripts/deploy.sh` | `exit 1` bloqueador adicionado logo após o shebang |
| `backend/src/common/tenant/services/super-admin.service.ts` | `faturamentoHoje` e `tenantsAtrasados`: tipo `number` → `number \| null`; retorno `0` → `null` |
| `frontend/src/services/superAdminService.ts` | `PlatformMetrics`: mesmos campos → `number \| null` |
| `docs/database/migration-registry.md` | Linha residual "30 migrations em 2026-05-24" → "38 migrations em 2026-06-05" |
| `docs/README.md` | "30 migrations oficiais" → "38 migrations oficiais" |
| `docs/architecture/MASTER_ARCHITECTURE.md` | "(30 migrations)" → "(38 migrations)" |
| `docs/IDE_MASTER_PROMPT.md` | 923 testes/56 suites/30 migrations → 1148/67/38 |

### Riscos Residuais Finais

| Item | Status | Justificativa |
|------|--------|---------------|
| `caixa/historico` sem API real | 🟡 Aceito | API de fechamentos não existe ainda; empty state exibido |
| `t/[slug]/dashboard` sem métricas reais | 🟡 Aceito | Banner explícito "em desenvolvimento"; nenhuma métrica falsa exibida |
| `faturamentoHoje` sem implementação real | 🟡 Aceito | `null` retornado; `payment-reconciliation.service.ts` tem base para implementação futura |
| TODOs de roadmap em 75 arquivos frontend | 🟢 Normal | TODOs são comentários de funcionalidades futuras, não dados falsos em produção |
| `scripts/deploy.sh` mantido no repo | 🟢 Seguro | `exit 1` bloqueia execução; arquivo é apenas referência histórica |
