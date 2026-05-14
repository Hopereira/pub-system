# Auditoria Super Admin 24/7 — pub-system

**Data:** 2026-06-09  
**Auditor:** Cascade (IA) — leitura e mapeamento estático, zero alterações funcionais  
**Escopo:** Frontend + Backend + Banco de Dados + Serviços auxiliares  
**Status:** ✅ Auditoria concluída

---

## Índice

1. [Sumário Executivo](#1-sumário-executivo)
2. [Mapa de Rotas — Backend](#2-mapa-de-rotas--backend)
3. [Mapa de Rotas — Frontend](#3-mapa-de-rotas--frontend)
4. [Componentes e Serviços Frontend](#4-componentes-e-serviços-frontend)
5. [Serviços Backend](#5-serviços-backend)
6. [Entidades e Banco de Dados](#6-entidades-e-banco-de-dados)
7. [Planos, Features e Limites](#7-planos-features-e-limites)
8. [Pagamentos e Gateways](#8-pagamentos-e-gateways)
9. [Sistema de Backup](#9-sistema-de-backup)
10. [Observabilidade e Monitoramento](#10-observabilidade-e-monitoramento)
11. [Suporte e Tickets](#11-suporte-e-tickets)
12. [Segurança e Permissões](#12-segurança-e-permissões)
13. [Pontos Fortes](#13-pontos-fortes)
14. [Riscos e Gaps Identificados](#14-riscos-e-gaps-identificados)
15. [Validação — TypeScript](#15-validação--typescript)
16. [Próximos Passos Recomendados](#16-próximos-passos-recomendados)

---

## 1. Sumário Executivo

O sistema `pub-system` é uma plataforma SaaS multi-tenant para gestão de bares e restaurantes. O módulo Super Admin oferece controle centralizado da plataforma, cobrindo ciclo de vida de tenants, planos, pagamentos, backup e observabilidade.

### Estado geral

| Área | Status | Observação |
|------|--------|------------|
| Gestão de Tenants | ✅ Funcional | CRUD completo, suspend/reactivate, hard delete |
| Planos / Features | ✅ Funcional | Hardcoded + banco (dual mode) |
| Pagamentos | ⚠️ Parcial | Infra pronta; MRR e delinquência simulados |
| Backup | ⚠️ Parcial | Leitura do FS apenas; sem restore, sem alertas em tempo real |
| Observabilidade | ⚠️ Parcial | Sentry + AlertService prontos; SENTRY_DSN e ALERT_WEBHOOK_URL opcionais |
| Suporte / Tickets | ❌ Ausente | Não implementado |
| Audit Log | ✅ Funcional | BullMQ async, com fallback direto |

---

## 2. Mapa de Rotas — Backend

**Arquivo:** `backend/src/common/tenant/controllers/super-admin.controller.ts`  
**Guarda:** `JwtAuthGuard` + `RolesGuard` com role `SUPER_ADMIN` em todos os endpoints (exceto onde indicado)

| Método | Rota | Serviço | Impacto |
|--------|------|---------|---------|
| `GET` | `/super-admin/metrics` | `getPlatformMetrics()` | Leitura — métricas globais (tenants, pedidos, MRR) |
| `GET` | `/super-admin/tenants` | `listTenants()` | Leitura — lista resumida de todos os tenants |
| `POST` | `/super-admin/tenants` | `TenantProvisioningService.provision()` | **Escrita** — cria tenant completo (empresa, ambientes, mesas, admin) |
| `GET` | `/super-admin/tenants/:id` | `getTenantDetails()` | Leitura — detalhes + stats do tenant |
| `PUT` | `/super-admin/tenants/:id` | `updateTenant()` | **Escrita** — altera nome/cnpj/config do tenant |
| `POST` | `/super-admin/tenants/:id/suspend` | `suspendTenant()` | **Crítico** — bloqueia acesso imediatamente |
| `POST` | `/super-admin/tenants/:id/reactivate` | `reactivateTenant()` | Escrita — restaura acesso |
| `PATCH` | `/super-admin/tenants/:id/plan` | `changeTenantPlan()` | **Crítico** — altera plano sem cobrança |
| `POST` | `/super-admin/tenants/:id/reset-admin-password` | `resetAdminPassword()` | **Crítico** — troca senha do admin do tenant |
| `GET` | `/super-admin/tenants/:id/funcionarios` | `listTenantEmployees()` | Leitura — funcionários do tenant |
| `DELETE` | `/super-admin/tenants/:id` | `softDeleteTenant()` | Escrita — soft delete (status INATIVO) |
| `DELETE` | `/super-admin/tenants/:id/hard` | `hardDeleteTenant()` | **⚠️ Irreversível** — apaga todos os dados + DNS |
| `GET` | `/super-admin/tenants/:id/health` | `getTenantHealth()` | Leitura — score de saúde + alertas |
| `GET` | `/super-admin/tenants/:id/empresa` | `getEmpresaByTenantId()` | Leitura — dados da empresa vinculada |
| `PATCH` | `/super-admin/tenants/:id/empresa` | `updateEmpresaByTenantId()` | Escrita — atualiza dados da empresa |
| `GET` | `/super-admin/backups/status` | `getBackupStatus()` | Leitura — status do último backup (filesystem) |
| `GET` | `/super-admin/dashboard/summary` | `getDashboardSummary()` | Leitura — agregado do dashboard |
| `GET` | `/super-admin/slugs/:slug/available` | verificação de slug | Leitura — verifica disponibilidade de slug |
| `POST` | `/super-admin/tenants/:id/resend-welcome-email` | `EmailService` | Escrita — reenvio de e-mail de onboarding |
| `POST` | `/super-admin/tenants/:id/generate-password-link` | `PasswordResetService` | Escrita — gera link de definição de senha |
| `GET` | `/payments/admin/configs` | `PaymentService.getAllConfigs()` | Leitura — configurações dos gateways |
| `PUT` | `/payments/admin/configs/:gateway` | `PaymentService.updateConfig()` | **Crítico** — altera credenciais de gateway de pagamento |

---

## 3. Mapa de Rotas — Frontend

| Rota (App Router) | Arquivo | Função |
|-------------------|---------|--------|
| `/super-admin` | `super-admin/page.tsx` | Dashboard principal — métricas, lista de tenants, criação, ações rápidas, backup |
| `/super-admin/planos` | `super-admin/planos/page.tsx` | Visão de MRR, distribuição de tenants por plano, taxa de conversão |
| `/super-admin/planos/gestao` | `super-admin/planos/gestao/page.tsx` | CRUD de planos — preços, features, limites, criar/editar/desativar |
| `/super-admin/pagamentos` | `super-admin/pagamentos/page.tsx` | Configuração de gateways (MP, PagSeguro, PicPay) — sandbox/produção |
| `/super-admin/configuracoes` | `super-admin/configuracoes/page.tsx` | Perfil e senha do Super Admin |

### Proteção de rotas

Todas as páginas verificam `user.cargo !== 'SUPER_ADMIN'` e redirecionam para `/dashboard` se não for Super Admin. Verificação é client-side via `useAuth()` + `useEffect` — **não há middleware de rota do Next.js** para essa proteção.

---

## 4. Componentes e Serviços Frontend

### Componentes Super Admin

| Componente | Arquivo | Descrição |
|------------|---------|-----------|
| `TenantDetailsModal` | `components/super-admin/TenantDetailsModal.tsx` | Modal de 6 abas: Info, Saúde, Ações, Empresa, Funcionários, Resetar Senha |

**Abas do `TenantDetailsModal`:**
- **Info** — stats do tenant, admin, edição de nome/CNPJ, soft delete e hard delete
- **Saúde** — health score (0-100), métricas de completude, alertas com severidade
- **Ações** — suspend/reactivate, alterar plano, zona de perigo (delete)
- **Empresa** — edição de dados da empresa com busca de CEP via ViaCEP
- **Funcionários** — listagem com cargo e status
- **Resetar Senha** — nova senha manual ou geração automática

### Serviço Frontend

**Arquivo:** `frontend/src/services/superAdminService.ts`

| Método | Endpoint chamado | Tipo retorno |
|--------|-----------------|--------------|
| `getMetrics()` | `GET /super-admin/metrics` | `PlatformMetrics` |
| `listTenants()` | `GET /super-admin/tenants` | `TenantSummary[]` |
| `getTenantDetails(id)` | `GET /super-admin/tenants/:id` | `TenantDetails` |
| `createTenant(data)` | `POST /super-admin/tenants` | `ProvisioningResult` |
| `suspendTenant(id, motivo)` | `POST /super-admin/tenants/:id/suspend` | — |
| `reactivateTenant(id)` | `POST /super-admin/tenants/:id/reactivate` | — |
| `changePlan(id, plano)` | `PATCH /super-admin/tenants/:id/plan` | — |
| `checkSlugAvailability(slug)` | `GET /super-admin/slugs/:slug/available` | `SlugAvailability` |
| `updateTenant(id, data)` | `PUT /super-admin/tenants/:id` | — |
| `resetAdminPassword(id, senha)` | `POST /super-admin/tenants/:id/reset-admin-password` | `{ success, email }` |
| `listTenantFuncionarios(id)` | `GET /super-admin/tenants/:id/funcionarios` | `TenantFuncionario[]` |
| `deleteTenant(id)` | `DELETE /super-admin/tenants/:id` | `{ success, message }` |
| `hardDeleteTenant(id)` | `DELETE /super-admin/tenants/:id/hard` | `{ success, message, deletedData }` |
| `getEmpresaByTenant(id)` | `GET /super-admin/tenants/:id/empresa` | `TenantEmpresa` |
| `updateEmpresaByTenant(id, data)` | `PATCH /super-admin/tenants/:id/empresa` | `TenantEmpresa` |
| `getTenantHealth(id)` | `GET /super-admin/tenants/:id/health` | `TenantHealth` |
| `getBackupStatus()` | `GET /super-admin/backups/status` | `BackupStatus` |
| `getDashboardSummary()` | `GET /super-admin/dashboard/summary` | `DashboardSummary` |

### Outros serviços usados nas páginas SA

- `paymentService` — `getAllConfigs()`, `updateConfig()` — usado em `/super-admin/pagamentos`
- `planService` — `getAll()`, `getAllFeatures()`, `create()`, `update()`, `delete()` — usado em `/super-admin/planos/gestao`

---

## 5. Serviços Backend

### SuperAdminService

**Arquivo:** `backend/src/common/tenant/services/super-admin.service.ts` (1048 linhas)

**Dependências injetadas:** `tenantRepository`, `empresaRepository`, `funcionarioRepository`, `pedidoRepository`, `comandaRepository`, `mesaRepository`, `produtoRepository`, `dataSource`, `TenantProvisioningService`, `CloudflareDnsService`

**Métodos principais:**

| Método | Comportamento | Risco |
|--------|---------------|-------|
| `getPlatformMetrics()` | Queries COUNT, SUM, data última 24h/7d | MRR e tenantsAtrasados são hardcoded `0` (TODO) |
| `listTenants()` | Join complexo com stats por tenant | N+1 queries por tenant (sem DataLoader) |
| `getTenantDetails(id)` | Stats + admin do tenant | — |
| `suspendTenant(id, motivo)` | Status → SUSPENSO | Bloqueio imediato sem aviso ao tenant |
| `reactivateTenant(id)` | Status → ATIVO | — |
| `changeTenantPlan(id, plano)` | Altera `tenant.plano` | Sem cobrança, sem validação de pagamento |
| `updateTenant(id, data)` | Atualiza nome/cnpj/config | — |
| `resetAdminPassword(id, senha)` | Bcrypt hash + save | Senha recebida em plain text via body |
| `listTenantEmployees(id)` | Lista funcionários do tenant | — |
| `softDeleteTenant(id)` | Status → INATIVO | — |
| `hardDeleteTenant(id)` | Delete cascata: empresa, mesas, pedidos, comandas, ambientes, produtos, funcionários, DNS | **Irreversível, sem soft safety** |
| `getTenantHealth(id)` | Score 0-100 por presença de dados + alertas codificados | Alertas de pagamento e DNS são genéricos |
| `getBackupStatus()` | Lê filesystem (BACKUP_DIR) | Sem restore, sem integridade |
| `getDashboardSummary()` | Agrega métricas + backup + trial expirando | Loop N+1 para calcular tenants com alertas |

### TenantProvisioningService

**Arquivo:** `backend/src/common/tenant/services/tenant-provisioning.service.ts`

- Cria tenant + empresa + ambiente padrão + mesas + admin dentro de uma transação
- Envia e-mail de boas-vindas pós-commit (com fallback `EMAIL_ENABLED=false`)
- Cria token de setup de senha via `PasswordResetService`
- Atualiza `onboardingStep` do tenant

### PlanFeaturesService

**Arquivo:** `backend/src/common/tenant/services/plan-features.service.ts` (404 linhas)

- Modo **hardcoded** (`PLAN_FEATURES` + `PLAN_LIMITS` em memória)
- Modo **banco** (`getFeaturesFromDb`, `getLimitsFromDb`) — lê da tabela `plans`
- Os módulos do sistema usam `requireFeature()` / `requireLimit()` / `requireLimitForTenant()`
- Fallback automático para hardcoded se o plano não existir no banco

---

## 6. Entidades e Banco de Dados

### Tabela `tenants`

**Arquivo:** `backend/src/common/tenant/entities/tenant.entity.ts`

| Campo | Tipo | Nullable | Observação |
|-------|------|----------|------------|
| `id` | UUID PK | — | — |
| `nome` | varchar(255) | — | — |
| `slug` | varchar(100) | — | Unique, indexed |
| `cnpj` | varchar(18) | ✅ | — |
| `status` | enum | — | ATIVO/INATIVO/SUSPENSO/TRIAL |
| `plano` | enum | — | FREE/BASIC/PRO/ENTERPRISE |
| `config` | jsonb | ✅ | Contém paymentGateways por tenant (legado) |
| `onboarding_step` | varchar(30) | ✅ | — |
| `email_status` | varchar(30) | ✅ | Default PENDING |
| `email_sent_at` | timestamp | ✅ | — |
| `created_at` | timestamp | — | — |
| `updated_at` | timestamp | — | — |

**Nota:** Campo `config.paymentGateways` contém credenciais de gateways **por tenant** em JSONB — risco de exposição caso o campo seja retornado sem filtro.

**Índices:** `idx_tenants_slug` (unique), `idx_tenants_status`

### Tabela `plans`

**Arquivo:** `backend/src/modulos/plan/entities/plan.entity.ts`

| Campo | Tipo | Observação |
|-------|------|------------|
| `id` | UUID | — |
| `code` | varchar(50) | Unique (FREE, BASIC, PRO, ENTERPRISE) |
| `name` | varchar(100) | Nome de exibição |
| `description` | text | — |
| `priceMonthly` | decimal(10,2) | — |
| `priceYearly` | decimal(10,2) | — |
| `features` | jsonb (string[]) | Lista de feature keys |
| `limits` | jsonb (PlanLimits) | maxMesas, maxFuncionarios, etc. |
| `isActive` | boolean | — |
| `isPopular` | boolean | Destaque na landing |
| `sortOrder` | integer | Ordem de exibição |
| `metadata` | jsonb | Extras (cor, ícone) |

### Tabela `payment_configs`

**Arquivo:** `backend/src/modulos/payment/entities/payment-config.entity.ts`

- Gateway: MERCADO_PAGO, PAGSEGURO, PICPAY
- Campos: `publicKey`, `accessToken`, `secretKey`, `webhookSecret`, `sandbox`, `enabled`
- **Risco:** Credenciais de gateway armazenadas sem criptografia no banco (plain JSONB)

### Tabela `subscriptions`

**Arquivo:** `backend/src/modulos/payment/entities/subscription.entity.ts`

- Campos: `tenantId`, `plano`, `status` (PENDING/ACTIVE/CANCELLED), `billingCycle`, `gateway`, `price`, `externalSubscriptionId`, `cancelledAt`, `cancellationReason`

### Tabela `payment_transactions`

**Arquivo:** `backend/src/modulos/payment/entities/payment-transaction.entity.ts`

- Campos: `tenantId`, `gateway`, `type` (UPGRADE), `status` (PENDING/APPROVED/REJECTED/REFUNDED/CANCELLED), `amount`, `externalPaymentId`, `gatewayResponse` (jsonb)

### Tabela `audit_logs`

**Arquivo:** `backend/src/modulos/audit/entities/audit-log.entity.ts`

- Campos: `tenantId`, `funcionarioEmail`, `action` (enum AuditAction), `entityName`, `entityId`, `oldData`, `newData`, `ipAddress`, `userAgent`, `endpoint`, `method`, `description`
- Processamento: BullMQ async, fallback síncrono

### Outras entidades com `tenant_id`

| Entidade | Tabela | tenant_id obrigatório |
|----------|--------|-----------------------|
| `Funcionario` | `funcionarios` | ✅ |
| `Empresa` | `empresas` | Vinculado por `slug` |
| `Mesa` | `mesas` | ✅ |
| `Ambiente` | `ambientes` | ✅ |
| `Produto` | `produtos` | ✅ |
| `Pedido` | `pedidos` | ✅ |
| `Comanda` | `comandas` | ✅ |
| `AuditLog` | `audit_logs` | ✅ |
| `Subscription` | `subscriptions` | ✅ |
| `PaymentTransaction` | `payment_transactions` | ✅ |

---

## 7. Planos, Features e Limites

### Features por plano (hardcoded em `plan-features.service.ts`)

| Feature | FREE | BASIC | PRO | ENTERPRISE |
|---------|------|-------|-----|------------|
| pedidos, comandas, mesas, produtos, funcionarios | ✅ | ✅ | ✅ | ✅ |
| cardapio_digital | ✅ | ✅ | ✅ | ✅ |
| turnos | ✅ | ✅ | ✅ | ✅ |
| avaliacoes | ✅ | ✅ | ✅ | ✅ |
| clientes, eventos, pontos_entrega | ❌ | ✅ | ✅ | ✅ |
| analytics | ❌ | ✅ | ✅ | ✅ |
| relatorios_avancados, medalhas, caixa_avancado | ❌ | ❌ | ✅ | ✅ |
| slug_url, backup_export, media_manager | ❌ | ❌ | ✅ | ✅ |
| api_externa, webhooks, white_label, multi_unidade, suporte_prioritario | ❌ | ❌ | ❌ | ✅ |

### Limites por plano (hardcoded)

| Limite | FREE | BASIC | PRO | ENTERPRISE |
|--------|------|-------|-----|------------|
| maxMesas | 5 | 20 | ∞ | ∞ |
| maxFuncionarios | 2 | 10 | ∞ | ∞ |
| maxProdutos | 30 | 100 | ∞ | ∞ |
| maxAmbientes | 1 | 3 | ∞ | ∞ |
| maxEventos | 0 | 5 | 20 | ∞ |
| storageGB | 1 | 5 | 20 | 100 |

### Preços (hardcoded em `payment.service.ts` — `PLAN_PRICES`)

| Plano | Mensal | Anual |
|-------|--------|-------|
| FREE | R$ 0 | R$ 0 |
| BASIC | R$ 99 | R$ 990 |
| PRO | R$ 199 | R$ 1.990 |
| ENTERPRISE | R$ 499 | R$ 4.990 |

**Risco de inconsistência:** Preços existem em dois lugares — `PLAN_PRICES` no `payment.service.ts` e na tabela `plans`. Não há sincronização automática.

### Mecanismo de gating

1. Backend: `PlanFeaturesService.requireFeature()` / `requireLimit()` / `requireLimitForTenant()` lança `ForbiddenException` com código `PLAN_LIMIT_REACHED`
2. Banco (modo dual): `getFeaturesFromDb()` lê tabela `plans`, com fallback para hardcoded
3. Frontend: `planService` com endpoints `/plans/features` e `/plans/my` (não auditados nesta sessão — uso indireto via hooks)
4. Fail-open em `requireLimitForTenant()`: se tenant não for encontrado, **não bloqueia** (comentado no código)

---

## 8. Pagamentos e Gateways

### Arquitetura

**Arquivos:**
- `backend/src/modulos/payment/payment.controller.ts`
- `backend/src/modulos/payment/payment.service.ts`
- `backend/src/modulos/payment/gateways/` — MercadoPago, PagSeguro, PicPay

### Gateways implementados

| Gateway | Suporte Checkout | Suporte Assinatura | Sandbox | Webhook |
|---------|-----------------|-------------------|---------|---------|
| Mercado Pago | ✅ | ✅ | ✅ | ✅ |
| PagSeguro | ✅ | ✅ | ✅ | ✅ |
| PicPay | ✅ | ✅ | ✅ | ✅ |

### Fluxo de pagamento

1. Tenant admin acessa `/dashboard/configuracoes/plano` → seleciona plano + gateway
2. `POST /payments/checkout` cria transação PENDING + chama gateway
3. Gateway retorna URL de checkout → usuário paga
4. Webhook `POST /payments/webhooks/:gateway` (endpoint **público**) recebe confirmação
5. `processWebhook()` valida assinatura, atualiza transação, e se aprovado, chama `activatePlan()` → altera `tenant.plano`

### Gaps identificados

- **MRR calculado como 0:** `getPlatformMetrics()` tem `mrr: 0 // TODO` — o campo `mrr` exibido no dashboard é simulado
- **`tenantsAtrasados` = 0:** Também hardcoded como TODO
- **`pagamentoEmDia`** no `TenantSummary` sempre retorna `true` (hardcoded no `listTenants`)
- **Credenciais sem criptografia:** `accessToken`, `secretKey` armazenados em plain text na tabela `payment_configs`
- **Webhook sem rate limiting específico:** Endpoint público `POST /payments/webhooks/:gateway` — qualquer requisição pode tentar processar webhook
- **Sem verificação de assinatura obrigatória:** A validação do webhook signature é condicional (`if (signature && !gatewayInstance.validateWebhookSignature(...))`) — se não há assinatura, passa direto

---

## 9. Sistema de Backup

### Implementação atual

**Arquivos:**
- `backend/src/jobs/backup-check.job.ts` — job cron (diário 8h) + verificação manual
- `backend/src/common/tenant/services/super-admin.service.ts` — método `getBackupStatus()`

### Como funciona

- Lê diretório `BACKUP_DIR` (env var, default: `../../../backups`)
- Filtra arquivos `.sql` ou `.sql.gz`
- Ordena por data de modificação
- Compara idade do backup mais recente com `BACKUP_MAX_AGE_HOURS` (default: 24h)
- Status: `ok` / `warning` / `unavailable`

### Job cron

- Roda diariamente às 8h via `@nestjs/schedule`
- Loga crítico se backup > `maxAgeHours`
- Loga estatísticas (count, tamanho total)

### Gaps críticos

| Gap | Severidade | Descrição |
|-----|-----------|-----------|
| Sem backup automatizado | 🔴 Crítico | O sistema apenas **verifica** se arquivos existem; não cria backups |
| Sem restore | 🔴 Crítico | Nenhum endpoint ou script de restore |
| Sem verificação de integridade | 🟡 Alto | Não verifica se o `.sql` é válido/legível |
| Sem alertas proativos | 🟡 Alto | O job loga crítico mas não envia notificação (sem email/slack) |
| Dependência de path absoluto | 🟡 Médio | BACKUP_DIR pode não existir em produção sem configuração explícita |
| Status "warning" não é "critical" | 🟡 Médio | Backup velho retorna `warning`, não `critical` — pode passar despercebido |
| Sem histórico de backups no banco | ⚪ Baixo | Sem tabela de registro; dados apenas via filesystem |

---

## 10. Observabilidade e Monitoramento

### Sentry

**Arquivo:** `backend/src/common/monitoring/sentry.module.ts`

- Inicializado somente se `SENTRY_DSN` estiver definido
- `tracesSampleRate` configurável via `SENTRY_TRACES_SAMPLE_RATE` (default 0.1)
- Filtra automaticamente: `UnauthorizedException`, `ForbiddenException`, `BadRequestException`, `NotFoundException`, `ThrottlerException`
- Captura `tenantId` como tag
- **Status em produção:** Desconhecido — depende de `SENTRY_DSN` estar configurado

### AlertService

**Arquivo:** `backend/src/common/monitoring/alert.service.ts`

| Regra | Evento | Threshold | Janela | Severidade |
|-------|--------|-----------|--------|------------|
| `high_error_rate` | HTTP 500 | 5 | 60s | critical |
| `queue_failures` | BullMQ fail | 3 | 300s | error |
| `rls_risk_detected` | RLS_RISK | 1 | 60s | warning |
| `websocket_auth_failure` | WS auth fail | 10 | 60s | warning |
| `db_errors` | DB error | 3 | 60s | critical |
| `auth_failures` | Auth fail | 20 | 300s | warning |
| `rate_limit_exceeded` | Rate limit | 50 | 60s | warning |

- Envio via `ALERT_WEBHOOK_URL` (suporta Slack e Discord)
- Cooldown por regra para evitar spam
- **Status em produção:** Depende de `ALERT_WEBHOOK_URL` estar configurado

### Gaps

- **Sem dashboard de observabilidade** integrado ao Super Admin
- **Sem contador de erros visível no SA UI** — apenas logs no servidor
- **Sentry e AlertService não conectados ao UI:** Super Admin não vê alertas em tempo real
- **Sem correlação de request** (request-id header) implementada visualmente no SA

---

## 11. Suporte e Tickets

### Status

**❌ Sistema de suporte inexistente.**

Não existe nenhuma implementação de:
- Módulo de tickets/chamados
- Fila de atendimento
- Chat entre tenant e Super Admin
- SLA ou prioridade de atendimento
- Sistema de notificações de suporte

### Referência ao suporte

A feature `suporte_prioritario` existe na lista de `ALL_FEATURES` e está disponível para plano ENTERPRISE. Porém é apenas um "label" sem funcionalidade associada — o campo de atendimento 24/7 descrito na UI de planos não possui backend.

---

## 12. Segurança e Permissões

### Autenticação e autorização

- **JWT:** Todos os endpoints Super Admin exigem `JwtAuthGuard`
- **Role:** `RolesGuard` com `Roles('SUPER_ADMIN')` em todos os endpoints SA
- **Frontend:** Verificação client-side via `useAuth()` — redirecionamento para `/dashboard` se não for SUPER_ADMIN

### Gaps de segurança

| Gap | Severidade | Descrição |
|-----|-----------|-----------|
| Proteção client-side apenas no frontend | 🟡 Médio | Sem middleware de rota Next.js para `/super-admin/*`; depende apenas do `useEffect` |
| Reset de senha em plain text no body | 🟡 Médio | `resetAdminPassword` recebe `{ novaSenha }` em plain text via HTTP body |
| `config.paymentGateways` no tenant | 🟡 Médio | Credenciais de gateway legadas em JSONB sem filtragem garantida em todos os endpoints |
| Credenciais de gateway sem criptografia | 🟡 Médio | `payment_configs.accessToken` e `secretKey` em plain text no banco |
| Hard delete sem log de auditoria obrigatório | 🔴 Alto | `hardDeleteTenant()` não registra AuditLog antes da deleção |
| Fail-open em verificação de limite | 🟡 Médio | Se tenant não for encontrado, `requireLimitForTenant()` **não bloqueia** |
| Webhook sem assinatura obrigatória | 🟡 Médio | Validação condicional — sem assinatura, qualquer payload é aceito |
| Reenvio de e-mail — fallback inseguro | 🟡 Médio | Botão "Reenviar e-mail" na aba Ações usa `fetch` direto com `document.cookie` como Authorization header |

### Permissões por módulo (resumo)

| Operação | Guarda | Quem pode |
|----------|--------|-----------|
| Todos os endpoints `/super-admin/*` | JWT + SUPER_ADMIN | Apenas Super Admin |
| `/payments/admin/configs` | JWT + SUPER_ADMIN | Apenas Super Admin |
| `/payments/checkout`, `/payments/subscription` | JWT + ADMIN | Admin do tenant |
| `/payments/webhooks/:gateway` | Público | Qualquer origem (sem auth) |

---

## 13. Pontos Fortes

1. **Ciclo de vida de tenants completo** — criar, suspender, reativar, soft delete, hard delete — tudo implementado e funcional
2. **Tenant Health Score** — diagnóstico automatizado com alertas por severidade (critical/warning/info) muito útil para operação 24/7
3. **PlanFeaturesService com dual mode** — features e limites editáveis no banco com fallback hardcoded garante resiliência
4. **Provisioning transacional** — criação de tenant em transação com rollback garante consistência
5. **Audit Log com BullMQ** — escrita assíncrona com fallback síncrono; sem impacto na performance
6. **AlertService com threshold rules** — detecção de anomalias (HTTP 500, RLS_RISK, DB errors) com cooldown anti-spam
7. **Sentry integrado com feature flag** — ativado apenas com `SENTRY_DSN`, sem impacto em desenvolvimento
8. **Gestão de planos editável pelo SA** — preços, features e limites configuráveis via UI sem deploy
9. **Backup check job diário** — verificação automática às 8h com logging de criticidade
10. **Suporte a 3 gateways de pagamento** — infra completa com webhook processing e ativação automática de plano

---

## 14. Riscos e Gaps Identificados

### Críticos 🔴

| ID | Área | Risco | Impacto |
|----|------|-------|---------|
| R01 | Pagamentos | MRR = 0 hardcoded; `pagamentoEmDia` sempre true | Dashboard financeiro completamente simulado |
| R02 | Backup | Sem criação automática de backup; apenas verificação | Risco de perda de dados sem aviso suficiente |
| R03 | Backup | Sem procedimento de restore | Recuperação impossível via plataforma |
| R04 | Segurança | Hard delete sem audit log obrigatório | Ação irreversível sem rastreabilidade |
| R05 | Suporte | Módulo de suporte/tickets inexistente | Feature `suporte_prioritario` é apenas um label |

### Altos 🟡

| ID | Área | Risco | Impacto |
|----|------|-------|---------|
| R06 | Performance | N+1 queries em `listTenants()` e `getDashboardSummary()` | Degradação com muitos tenants |
| R07 | Segurança | Credenciais de gateway em plain text no banco | Exposição em case de dump de banco |
| R08 | Segurança | Proteção de rotas SA apenas client-side no frontend | Acesso direto via URL sem validação de middleware |
| R09 | Consistência | Preços duplicados em `PLAN_PRICES` e tabela `plans` | Discrepância entre cobrança real e UI |
| R10 | Observabilidade | Sentry/AlertService sem visibilidade no SA UI | Super Admin não vê alertas sem acesso aos logs |
| R11 | Webhook | Validação de assinatura condicional | Webhooks falsos podem ativar planos |
| R12 | Tenant config | `config.paymentGateways` com credenciais legadas em JSONB | Exposição potencial via endpoints que retornam `config` |

### Médios ⚪

| ID | Área | Risco | Impacto |
|----|------|-------|---------|
| R13 | UX | Reenvio de e-mail usa `document.cookie` diretamente | Hack de implementação; pode quebrar |
| R14 | Segurança | Reset de senha em plain text no body | Senha visível em logs de acesso |
| R15 | Backup | Sem histórico de backups no banco | Sem auditoria de quando backups foram criados |
| R16 | Backup | Status warning não gera alerta proativo | Backup velho pode passar despercebido |
| R17 | Planos | Fail-open em `requireLimitForTenant()` | Tenants sem registro podem burlar limites |

---

## 15. Validação — TypeScript

### Backend

```
npx tsc --noEmit
Exit code: 0 — ZERO erros
```

### Frontend

```
npx tsc --noEmit
Exit code: 0 — ZERO erros
```

Ambos os projetos compilam sem erros de TypeScript na data desta auditoria (2026-06-09).

---

## 16. Próximos Passos Recomendados

> Esta seção é apenas de recomendações. **Nenhuma implementação foi feita durante esta auditoria.**

### Prioridade Alta

1. **[R01] Implementar cálculo real de MRR** — buscar soma de `subscriptions.price` com status ACTIVE e vincular ao dashboard
2. **[R04] Adicionar audit log antes do hard delete** — registrar `AuditAction.DELETE` com snapshot dos dados antes da remoção
3. **[R07] Criptografar credenciais de gateway** — usar `@nestjs/config` + variáveis de ambiente ou solução de secrets (Vault, AWS Secrets Manager)
4. **[R11] Tornar validação de webhook obrigatória** — rejeitar webhooks sem assinatura válida
5. **[R08] Adicionar middleware de rota Next.js** para `/super-admin/*` verificando role no token JWT

### Prioridade Média

6. **[R06] Otimizar queries N+1** — usar `Promise.all()` com batch ou DataLoader em `listTenants()`
7. **[R05] Criar módulo de suporte/tickets** — tabela `support_tickets` com tenantId, status, prioridade, mensagens
8. **[R10] Painel de alertas no SA UI** — exibir snapshot dos contadores do `AlertService.getCounterSnapshot()`
9. **[R02] Script de backup automatizado** — cron job que executa `pg_dump` e salva no BACKUP_DIR
10. **[R03] Endpoint de restore** — `POST /super-admin/backups/:filename/restore` com confirmação

### Prioridade Baixa

11. **[R13] Corrigir reenvio de e-mail** — usar método correto do `superAdminService` ao invés de `fetch` com `document.cookie`
12. **[R09] Sincronizar `PLAN_PRICES` com tabela `plans`** — remover hardcode ou criar migration que use a tabela como source of truth
13. **[R15] Tabela de histórico de backups** — registrar cada backup verificado com timestamp e status

---

*Documento gerado por auditoria estática — nenhum código foi alterado durante este processo.*
