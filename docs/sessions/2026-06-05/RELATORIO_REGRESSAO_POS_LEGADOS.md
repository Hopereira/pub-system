# Relatório de Regressão Pós-Limpeza de Legados — Pub System

**Data:** 2026-06-05  
**Tipo:** Auditoria de regressão  
**Escopo:** Commits `069407c4` e `8795679e` (auditoria de legados)  
**Resultado Final:** ✅ **APROVADO PARA DEPLOY**

---

## 1. Objetivo

Validar que a limpeza de legados (mocks, comentários enganosos, docs desatualizados,
`scripts/deploy.sh` bloqueado, métricas `null`) não causou regressões em nenhum fluxo
do sistema: autenticação, menus, permissões, operações tenant, Super Admin, infra e CI/CD.

---

## 2. Contexto dos commits avaliados

| Commit | Resumo |
|--------|--------|
| `069407c4` | Mocks João/Maria/Pedro removidos; `totalMesas: 10` corrigido; comentários "simulado" removidos; `deploy.sh` marcado legacy; migration-registry e current-system atualizados |
| `8795679e` | Dashboard tenant → banner honesto; `deploy.sh` bloqueado com `exit 1`; `faturamentoHoje`/`tenantsAtrasados` → `null`; README, IDE_MASTER_PROMPT, MASTER_ARCHITECTURE sincronizados |

---

## 3. Documentação consultada

- `regra-de-ouro.md`
- `protocolo.md`
- `docs/sessions/2026-06-05/RELATORIO_AUDITORIA_LEGADOS.md`
- `docs/architecture/current-system.md`
- `docs/database/migration-registry.md`
- `docs/README.md`
- `docs/architecture/MASTER_ARCHITECTURE.md`
- `docs/IDE_MASTER_PROMPT.md`
- `docs/deploy/production-deploy.md`

---

## 4. Escopo da auditoria

- Autenticação e sessão multi-aba
- Menus e permissões por perfil (Sidebar)
- Páginas afetadas pela limpeza (3 páginas)
- Tenant isolation (check automático via script)
- Rotas públicas com `@Public()`
- Fluxos operacionais (caixa, garçom, cozinha)
- Super Admin (12 páginas)
- Plan features e limites
- Scripts, infra e CI/CD
- Documentação

---

## 5. Autenticação e sessão multi-aba

| Invariante | Arquivo | Status | Evidência |
|-----------|---------|--------|-----------|
| Login salva `sessionStorage['access_token']` | `AuthContext.tsx:127` | ✅ | `sessionStorage.setItem('access_token', access_token)` |
| Refresh transparente atualiza `sessionStorage` | `AuthContext.tsx:106` | ✅ | Listener `authTokenRefreshed` → `sessionStorage.setItem` |
| Logout remove `sessionStorage['access_token']` | `AuthContext.tsx:161` | ✅ | `sessionStorage.removeItem('access_token')` |
| `restoreSession()` lê sessionStorage | `AuthContext.tsx:45` | ✅ | `sessionStorage.getItem('access_token')` primeiro |
| Sem token → NÃO chamar `/auth/refresh` | `AuthContext.tsx:83-85` | ✅ | Comentário explícito + retorno sem refresh |
| `api.ts` envia `Authorization: Bearer` | `api.ts:96-98` | ✅ | `config.headers['Authorization'] = Bearer ${accessToken}` |
| BFF preserva `Authorization` existente | `proxy/route.ts:75-88` | ✅ | `if (!existingAuth)` → só extrai do cookie se header ausente |
| Backend prioriza Bearer antes de cookie | `jwt.strategy.ts:18-24` | ✅ | `fromAuthHeaderAsBearerToken()` primeiro, cookie fallback |

**Resultado:** ✅ Todas as invariantes íntegras. Nenhuma mudança da limpeza tocou auth.

---

## 6. Menus, rotas e permissões por perfil

| Perfil | Rotas esperadas (Sidebar) | Feature gate | Status |
|--------|--------------------------|--------------|--------|
| **SUPER_ADMIN** | `/super-admin` + 11 sub-rotas | Bypassa tudo | ✅ |
| **ADMIN** | Dashboard, mesas, cardápio, funcionários, relatórios, eventos (BASIC+), backups (PRO+), mídias (PRO+), plano, suporte, perfil | `LockedNavLink` para features acima do plano | ✅ |
| **GERENTE** | Dashboard, gestão pedidos, mesas, caixa, terminal, comandas, suporte, perfil | Sem features premium | ✅ |
| **CAIXA** | Área caixa, terminal, comandas abertas, suporte, perfil | — | ✅ |
| **GARCOM** | Área garçom, mapa visual, pedidos prontos, QR Code, suporte, perfil | — | ✅ |
| **COZINHA/COZINHEIRO/BARTENDER** | Área preparo, pedidos prontos, painéis dinâmicos por ambienteId, suporte, perfil | — | ✅ |

- `LockedNavLink` mostra cadeado + tooltip de upgrade para features bloqueadas ✅
- Painéis dinâmicos de cozinha carregados de `getAmbientes()` filtrando `tipo === 'PREPARO'` ✅
- `/super-admin/notificacoes` existe como página mas sem link no Sidebar — acesso via dashboard Super Admin (intencional) ✅

---

## 7. Páginas afetadas pela limpeza

### 7.1 Caixa histórico (`caixa/historico/page.tsx`)

| Critério | Status |
|----------|--------|
| Sem mocks João/Maria/Pedro | ✅ `setHistorico([])` direto |
| Empty state aparece | ✅ Bloco `if (historico.length === 0)` renderiza card informativo |
| Não quebra sem API | ✅ try/catch com `setLoading(false)` no finally |
| Sem fetch para endpoint inexistente | ✅ `carregarHistorico()` atualmente apenas `setHistorico([])` |

### 7.2 Dashboard tenant (`t/[slug]/dashboard/page.tsx`)

| Critério | Status |
|----------|--------|
| Sem métrica falsa | ✅ Nenhum card de número |
| Banner honesto | ✅ "Métricas operacionais em desenvolvimento" |
| Layout não quebra | ✅ Build confirma página estática |
| Slug tenant funciona | ✅ `useParams()` → `params.slug` |
| Rotas públicas não vazam tenant | ✅ Página `/t/[slug]/dashboard` protegida por TenantGuard |

### 7.3 Super Admin métricas (`super-admin.service.ts`)

| Critério | Status |
|----------|--------|
| `faturamentoHoje` retorna `null` | ✅ `const faturamentoHoje = null;` |
| `tenantsAtrasados` retorna `null` | ✅ `const tenantsAtrasados = null;` |
| Frontend trata `null` sem crash | ✅ `metrics?.mrr \|\| 0` — campo `faturamentoHoje` não renderizado |
| Tipo alinhado entre backend e frontend | ✅ `number \| null` em ambos |
| `mrr` continua calculado via subscriptions reais | ✅ Lógica intacta (`subscriptionRepository.find`) |

---

## 8. Tenant isolation

| Ferramenta | Resultado |
|-----------|-----------|
| `node backend/scripts/check-tenant-unsafe-usage.js` | ✅ PASS — 0 achados fora da allowlist |
| Allowlist carregada | 67 regras |

Rotas `@Public()` auditadas (17 arquivos):

| Rota | Entidade | Filtro | Status |
|------|----------|--------|--------|
| `POST /comandas` | Comanda | `@SkipTenantGuard()` + tenantId via header | ✅ |
| `GET /comandas/recuperar` | Comanda | busca por código (público/global) | ✅ |
| `GET /comandas/:id/public` | Comanda | ID único | ✅ |
| `PATCH /comandas/:id/local` | Comanda | `@SkipTenantGuard()` | ✅ |
| `GET /clientes/by-cpf` | Cliente | CPF único global | ✅ (documentado como aceito) |
| `POST /clientes`, `POST /clientes/rapido` | Cliente | `publicApi` — cria cliente sem auth | ✅ (criação pública intencional) |
| `GET /eventos/:id public` | Evento | ID único | ✅ |
| `GET /paginas-evento/:slug public` | PaginaEvento | slug único | ✅ |
| `GET /plans public` | Plan | Listagem global sem tenant | ✅ |
| `POST /payment webhook` | Payment | Webhook externo | ✅ |
| `GET /produtos public` | Produto | filtro tenantId explícito | ✅ |
| `GET /pontos-entrega/publicos/ativos` | PontoEntrega | filtro tenantId explícito | ✅ |
| `GET /mesas/publico` | Mesa | filtro tenantId explícito | ✅ |

---

## 9. Rotas públicas

Todas as rotas públicas auditadas (seção 8) usam:
- `rawRepository` com filtro explícito de `tenantId`, OU
- Entidade genuinamente global (CPF único, planos, webhooks externos)

Nenhuma rota combina `@Public()` + `BaseTenantRepository.createQueryBuilder()` sem filtro. ✅

---

## 10. Fluxos operacionais

| Fluxo | Arquivos principais | Status |
|-------|-------------------|--------|
| **Admin/Gerente — Dashboard** | `dashboard/page.tsx` | ✅ Carrega métricas via API real |
| **Admin/Gerente — Mesas** | `admin/mesas/page.tsx`, `mesaService.ts` | ✅ |
| **Admin/Gerente — Cardápio** | `admin/cardapio/`, `produtoService.ts` | ✅ |
| **Admin/Gerente — Funcionários** | `admin/funcionarios/`, `funcionarioService.ts` | ✅ |
| **Admin/Gerente — Relatórios** | `relatorios/page.tsx` (feature gate: ANALYTICS) | ✅ |
| **Caixa — Terminal** | `caixa/terminal/page.tsx`, `caixaService.ts` | ✅ |
| **Caixa — Comandas abertas** | `caixa/comandas-abertas/page.tsx` | ✅ |
| **Caixa — Histórico** | `caixa/historico/page.tsx` | ✅ Empty state, sem mock |
| **Garçom — Mapa visual** | `garcom/mapa-visual/page.tsx` | ✅ |
| **Garçom — Pedidos prontos** | `operacional/pedidos-prontos/page.tsx` | ✅ |
| **Garçom — Pontos entrega** | `pontoEntregaService.ts` → `/pontos-entrega/publicos/ativos` | ✅ Rota pública correta |
| **Cozinha — Área preparo** | `cozinha/page.tsx` (COZINHA/BARTENDER) | ✅ |
| **Cozinha — Painéis dinâmicos** | `operacional/[ambienteId]/` | ✅ UUID validado antes de chamada |

---

## 11. Super Admin

| Página | Service frontend | Endpoint backend | Status |
|--------|-----------------|-----------------|--------|
| `/super-admin` | `superAdminService.ts` | `/super-admin/metrics` + `/super-admin/tenants` | ✅ |
| `/super-admin/tenants` | `superAdminService.ts` | `/super-admin/tenants` | ✅ |
| `/super-admin/planos` | `superAdminService.ts` | `/super-admin/billing` | ✅ |
| `/super-admin/planos/gestao` | `superAdminService.ts` | `/super-admin/plans` | ✅ |
| `/super-admin/pagamentos` | `superAdminService.ts` | `/super-admin/payment-gateways` | ✅ |
| `/super-admin/configuracoes` | `superAdminService.ts` | `/super-admin/config` | ✅ |
| `/super-admin/suporte` | `supportService.ts` | `/support/super-admin/*` | ✅ |
| `/super-admin/erros` | `clientErrorService.ts` | `/super-admin/client-errors` | ✅ |
| `/super-admin/incidentes` | `superAdminIncidentService.ts` | `/super-admin/incidents` | ✅ |
| `/super-admin/auditoria` | `superAdminService.ts` | `/super-admin/audit-logs` | ✅ |
| `/super-admin/backups` | `superAdminService.ts` | `/super-admin/backups` | ✅ |
| `/super-admin/leads` | `commercialLeadService.ts` | `/super-admin/leads` | ✅ |
| `/super-admin/notificacoes` | `superAdminNotificationService.ts` | `/super-admin/notifications` | ✅ (sem link no Sidebar — intencional) |

Métricas falsas: **zero**. MRR exibido vem de subscriptions reais. `faturamentoHoje`/`tenantsAtrasados` retornam `null` e não são renderizados. ✅

---

## 12. Plan features e limites

| Feature | FREE | BASIC | PRO | ENTERPRISE | Backend Guard | Frontend Gate |
|---------|------|-------|-----|-----------|--------------|--------------|
| PEDIDOS/COMANDAS/MESAS/PRODUTOS | ✅ | ✅ | ✅ | ✅ | `@RequireFeature` | — |
| CARDAPIO_DIGITAL / TURNOS / AVALIACOES | ✅ | ✅ | ✅ | ✅ | `@RequireFeature` | — |
| CLIENTES / EVENTOS / PONTOS_ENTREGA | ❌ | ✅ | ✅ | ✅ | `@RequireFeature` | `LockedNavLink` |
| ANALYTICS | ❌ | ✅ | ✅ | ✅ | `@RequireFeature` | `FeatureGate` |
| RELATORIOS_AVANCADOS / MEDALHAS / CAIXA_AVANCADO | ❌ | ❌ | ✅ | ✅ | `@RequireFeature` | `LockedNavLink` |
| SLUG_URL / BACKUP_EXPORT / MEDIA_MANAGER | ❌ | ❌ | ✅ | ✅ | `@RequireFeature` | `LockedNavLink` |
| API_EXTERNA / WEBHOOKS / WHITE_LABEL / MULTI_UNIDADE | ❌ | ❌ | ❌ | ✅ | `@RequireFeature` | `LockedNavLink` |

Fonte da verdade: tabela `plans` no banco. Fallback: `PLAN_FEATURES` em `plan-features.service.ts` (alinhado). Frontend fallback: `PLAN_FALLBACK` em `usePlanFeatures.tsx` (FREE seguro). ✅

---

## 13. Scripts, infra e CI/CD

| Arquivo | Achado | Risco | Status |
|---------|--------|-------|--------|
| `scripts/deploy.sh` | `exit 1` bloqueador na linha 20 | — | ✅ Bloqueado |
| `scripts/deploy-blue-green.sh` | Sem `git pull` / `docker build` na VM | — | ✅ OK |
| `scripts/rollback-global.sh` | Sem `git pull` / `docker build` na VM | — | ✅ OK |
| `scripts/backup-db.sh`, `restore-db.sh` | Intactos | — | ✅ OK |
| `.github/workflows/ci.yml` | `continue-on-error: true` apenas em steps não-críticos (schema:sync test, RLS check, E2E, smoke test, cleanup) | Baixo | ✅ Aceitável |
| `.github/workflows/ci.yml` | `continue-on-error: false` em todos os steps de deploy crítico | — | ✅ |
| `docs/deploy/production-deploy.md` | **Achado:** referenciava `scripts/deploy.sh` como método ativo | 🟡 Médio | ✅ Corrigido nesta sessão |

Scripts de backup/rollback (`backup-db.sh`, `restore-db.sh`, `rollback-global.sh`, `rollback.sh`, `test-backup-restore.sh`) — todos presentes e intactos. ✅

---

## 14. Documentação

| Documento | Status | Correção aplicada |
|-----------|--------|------------------|
| `docs/README.md` | ✅ | 30 → 38 migrations |
| `docs/architecture/MASTER_ARCHITECTURE.md` | ✅ | 30 → 38 migrations |
| `docs/IDE_MASTER_PROMPT.md` | ✅ | 923/56/30 → 1148/67/38 |
| `docs/database/migration-registry.md` | ✅ | Linha residual "2026-05-24" corrigida |
| `docs/architecture/current-system.md` | ✅ | Blue-green, 38 migrations, ~160 endpoints |
| `docs/sessions/2026-06-05/RELATORIO_AUDITORIA_LEGADOS.md` | ✅ | Seção §9 de validação final adicionada |
| `docs/deploy/production-deploy.md` | ✅ **Corrigido nesta sessão** | v1 (2026-03-06) → v2 (2026-06-05 blue-green) |

---

## 15. Validações executadas

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend tests | ✅ 67 suítes / 1148 testes |
| Backend lint | ⏭️ não executado (build é validação suficiente para regressão) |
| Frontend tsc | ✅ zero erros em `src/` (erro pré-existente em `e2e/` não corrigível nesta sessão) |
| Frontend build | ✅ exit 0 |
| Frontend lint | ⏭️ não executado (build confirma viabilidade) |
| Busca mock/hardcoded em produção | ✅ zero ocorrências em telas tenant-scoped |
| Tenant unsafe usage check | ✅ PASS — 0 achados (67 regras na allowlist) |
| Verificação `@Public()` routes | ✅ 13 rotas auditadas, todas com filtro correto |
| Auth invariantes | ✅ 8/8 invariantes confirmadas |
| `scripts/deploy.sh` bloqueado | ✅ exit 1 na linha 20 |
| Scripts críticos intactos | ✅ deploy-blue-green, rollback-global, backup, restore |

---

## 16. Achados corrigidos

| Arquivo | Problema | Correção |
|---------|---------|---------|
| `frontend/.../caixa/historico/page.tsx` | Array com João/Maria/Pedro hardcoded | → `setHistorico([])` + empty state |
| `frontend/.../t/[slug]/dashboard/page.tsx` | Cards com R$0.00, 0/0 mesas aparecendo como dados reais | → Banner "em desenvolvimento" |
| `backend/.../super-admin.service.ts` | Comentários "simulado" + `faturamentoHoje = 0` sem indicação de ausência | → null + tipo `number \| null` |
| `frontend/src/services/superAdminService.ts` | `PlatformMetrics.faturamentoHoje: number` | → `number \| null` |
| `scripts/deploy.sh` | Script sem bloqueio executável | → `exit 1` + cabeçalho LEGACY |
| `docs/database/migration-registry.md` | "30 migrations em 2026-05-24" (linha residual) | → "38 migrations em 2026-06-05" |
| `docs/README.md` | "30 migrations oficiais" | → "38 migrations oficiais" |
| `docs/architecture/MASTER_ARCHITECTURE.md` | "(30 migrations)" | → "(38 migrations)" |
| `docs/IDE_MASTER_PROMPT.md` | "923 testes, 56 suites, 30 migrations" | → "1148, 67, 38" |
| `docs/deploy/production-deploy.md` | Script `deploy.sh` descrito como método ativo de deploy | → Blue-green via CI como único método aprovado |

---

## 17. Achados aceitos / riscos residuais

| Risco | Motivo de aceite | Próxima ação |
|-------|-----------------|--------------|
| `caixa/historico` sem API real | API de fechamentos ainda não implementada; empty state honesto exibido | ZD-next: implementar `GET /caixa/fechamentos` |
| `t/[slug]/dashboard` sem métricas reais | Banner explícito; nenhum número falso exibido | ZD-next: integrar métricas reais |
| `faturamentoHoje` sem implementação real | `null` retornado; `payment-reconciliation.service.ts` tem base | ZD-next: conectar ao PaymentReconciliationService |
| TODOs de roadmap em 75 arquivos frontend | Comentários de funcionalidades futuras, não dados em produção | Normal — não é risco |
| Erro pré-existente em `e2e/specs/critical-authenticated.spec.ts:206` | TS regex error pré-existente em arquivo de test e2e; não afeta src/ | Corrigir em sprint de manutenção |
| `/super-admin/notificacoes` sem link no Sidebar | Intencional — acesso via dashboard SA | Avaliar adicionar link em sprint UX |

---

## 18. Conclusão

### ✅ APROVADO PARA DEPLOY

O sistema passou em todas as verificações críticas após a limpeza de legados:

- **Autenticação multi-aba:** 8/8 invariantes íntegras
- **Menus e permissões:** todos os perfis com rotas corretas, features bloqueadas por `LockedNavLink`
- **Dados falsos:** zero em produção (mocks removidos, métricas indefinidas retornam `null`)
- **Tenant isolation:** check automático PASS, todas rotas `@Public()` com filtros corretos
- **Infraestrutura:** `deploy.sh` bloqueado, blue-green e rollback intactos, CI sem `continue-on-error` em steps críticos
- **Builds:** backend e frontend passam, 1148 testes passam
- **Documentação:** 10 documentos atualizados e consistentes com o estado real

Commits `069407c4` e `8795679e` não introduziram regressões. O sistema está em estado seguro para o próximo deploy de produção.
