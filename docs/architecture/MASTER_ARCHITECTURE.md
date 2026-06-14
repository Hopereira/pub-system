# Arquitetura Mestre — Pub System

**Última atualização:** 2026-05-15  
**Versão:** Sistema em produção, 923 testes passando

---

## 1. Visão Geral

O Pub System é uma plataforma SaaS multi-tenant. Uma única instância de backend e banco de dados serve múltiplos estabelecimentos (tenants), com isolamento completo de dados garantido por `tenant_id` em todas as tabelas operacionais.

### Modelo de Isolamento

```
tenant_id (UUID)
  ├── empresas          ← Dados do estabelecimento
  ├── funcionarios      ← Usuários e roles
  ├── ambientes         ← Cozinha, Bar, Salão...
  ├── produtos          ← Cardápio
  ├── mesas             ← Layout físico
  ├── clientes          ← Cadastro de clientes
  ├── comandas          ← Consumo ativo
  ├── pedidos           ← Itens por comanda
  └── ...               ← Todos os 20+ módulos
```

---

## 2. Stack de Infraestrutura

### Produção

```
Usuário
  └─ Cloudflare (DNS + DDoS + SSL)
       ├─ pubsystem.com.br ──→ Vercel (Next.js 16.2.6 — SSR/CSR)
       └─ api.pubsystem.com.br ──→ Nginx (VM Oracle)
                                       └─ Docker Network: pub-network
                                            ├─ pub-backend (NestJS 11, porta 3000)
                                            ├─ pub-postgres (PostgreSQL 17, porta 5432)
                                            └─ pub-redis (Redis 7, porta 6379)
```

### Desenvolvimento Local

```
docker compose up -d
  ├─ backend    → localhost:3000 (NestJS + hot reload)
  ├─ db         → localhost:5432 (PostgreSQL)
  ├─ redis      → localhost:6379
  ├─ pgadmin    → localhost:8080
  └─ frontend   → localhost:3001 (Next.js dev server)
```

---

## 3. Backend — NestJS 11

### 3.1 Módulos de Domínio (`src/modulos/`)

| Módulo | Responsabilidade |
|--------|-----------------|
| `ambiente` | Ambientes de preparo (Cozinha, Bar) e atendimento (Salão) |
| `analytics` | Métricas de vendas, produtos populares, horários de pico |
| `audit` | Log de ações de super admin (actor_id, request_id snake_case) |
| `avaliacao` | Avaliações de clientes por comanda |
| `backup-monitor` | Monitoramento de backups — status, validação, `BACKUP_DIR` |
| `caixa` | Abertura/fechamento de caixa, sangrias, movimentações |
| `client-errors` | Relatórios de erros de clientes (4xx/5xx) |
| `cliente` | Cadastro de clientes com busca por CPF |
| `comanda` | Ciclo de vida da comanda (ABERTA → FECHADA → PAGA) |
| `empresa` | Dados do estabelecimento, endereço, logo |
| `evento` | Agenda de eventos com valor de entrada |
| `funcionario` | Gestão de usuários e roles por tenant |
| `incidents` | Gestão de incidentes de plataforma (paginação com `.offset().limit()`) |
| `legal` | LGPD — aceite de termos, portabilidade, exclusão |
| `medalha` | Sistema de gamificação para garçons |
| `mesa` | Layout de mesas com status e mapa visual |
| `pagina-evento` | Landing pages públicas com slug customizável |
| `payment` | Integrações, gateways, reconciliação de pagamento |
| `pedido` | Itens de pedido + **WebSocket gateway** |
| `plan` | Planos SaaS (FREE, BASIC, PRO, ENTERPRISE) com feature gating |
| `ponto-entrega` | Pontos de retirada de pedidos |
| `produto` | Cardápio com imagens (Google Cloud Storage) |
| `support` | Tickets de suporte com SLA por plano (cron a cada 15min) |
| `tenant-settings` | Configurações por tenant |
| `tenant-timeline` | Timeline de eventos/ações por tenant |
| `turno` | Check-in/check-out de funcionários (sessão máx 8h para operacional) |

### 3.2 Módulos Comuns (`src/common/`)

| Caminho | Responsabilidade |
|---------|-----------------|
| `common/tenant/` | `TenantGuard`, `SuperAdminService`, RLS middleware, provisioning |
| `common/auth/` | Guards JWT, decorators `@Public`, `@SkipTenantGuard` |
| `common/monitoring/` | `AlertService`, Sentry, `ObservabilityEvent`, requestId |
| `common/email/` | `EmailService` (Nodemailer, fallback `EMAIL_ENABLED=false`) |
| `common/interceptors/` | `TenantLoggingInterceptor`, logging estruturado |
| `common/filters/` | `HttpExceptionFilter` global |
| `common/guards/` | Guards de roles e tenant |
| `common/adapters/` | `RedisIoAdapter` (Socket.IO multi-node) |

### 3.3 Autenticação e Autorização

```
POST /auth/login
  └─ Valida email + senha do Funcionario
  └─ Retorna access_token (JWT, 4h) + refresh_token (30d)
  └─ JWT payload: { sub, email, cargo, tenantId }

Guards aplicados em ordem:
  1. JwtAuthGuard    ← valida o token
  2. TenantGuard     ← extrai e valida tenantId
  3. RolesGuard      ← verifica cargo do funcionário

Roles:
  SUPER_ADMIN → bypass de TenantGuard, acesso global
  ADMIN       → full access dentro do tenant
  GERENTE     → gestão operacional
  CAIXA       → terminal de caixa
  GARCOM      → pedidos e comandas
  COZINHEIRO  → preparo e status
```

### 3.4 Multi-Tenancy e RLS

```
Camadas de isolamento:
  1. TenantGuard           → bloqueia acesso sem tenantId válido
  2. BaseTenantRepository  → WHERE tenant_id = :tenantId em todas as queries
  3. TenantRlsMiddleware   → SET app.current_tenant_id no PostgreSQL (RLS)

Modos RLS (TENANT_SECURITY_MODE):
  legacy  → sem RLS (padrão atual)
  hybrid  → SET context + warnings sem bloquear
  strict  → RLS ativo + bloqueio por policy
```

### 3.5 WebSocket (Pedidos em Tempo Real)

```
PedidosGateway (Socket.IO)
  ├─ novo_pedido                    → broadcast global
  ├─ novo_pedido_ambiente:{id}      → apenas o ambiente correto
  ├─ status_atualizado              → broadcast global
  ├─ status_atualizado_ambiente:{id}→ apenas o ambiente correto
  └─ comanda_atualizada             → cliente via QR Code

Multi-node: SOCKET_IO_REDIS_ENABLED=true → RedisIoAdapter

WebSocket público de comanda:
  └─ join_comanda {comandaId, token}  → token HMAC-SHA256 via PUBLIC_COMANDA_TOKEN_SECRET
  └─ PedidosGateway valida token antes de adicionar à room public_comanda_{tenantId}_{comandaId}
```

### 3.6 Migrations

**Localização oficial:** `backend/src/database/migrations/` (39 migrations; existe uma exceção histórica congelada de timestamp duplicado, documentada no registry)
**Comando:** `npm run typeorm:migration:run`  
**DataSource:** `backend/src/database/data-source.ts`

**Migrations oficiais (ordem cronológica):**

| Timestamp | Migration |
|-----------|----------|
| 1707660000000 | AddMissingCargoEnumValues |
| 1709766000000 | MultiTenantFKsAndConstraints |
| 1743868800000 | MakeEmpresaIdNullableInPontosEntrega |
| 1744900000000 | AllowNullTenantInFuncionarios |
| 1745000000000 | RemoveUniqueCnpjFromEmpresas |
| 1745520000000 | EnableRowLevelSecurity |
| 1745600000000 | TenantOnboardingV2 |
| 1745700000000 | CreateSuperAdminIfMissing |
| 1746180000000 | FixClienteCpfUniqueGlobal |
| 1746614400000 | AddTemaPaginaEvento |
| 1746816000000 | FixClienteTenantIdNullable |
| 1746960000000 | CreateLegalTables |
| 1746970000000 | AddLegalIndexesAndColumns |
| 1747400000000 | CreateSupportTables |
| 1747500000000 | CreateClientErrorReports |
| 1747600000000 | CreateTenantTimelineEvents |
| 1747700000000 | AddRequestIdSeveritySourceToAuditLogs |
| 1747800000000 | CreateIncidentsTables |
| 1747900000000 | CreateBackupMonitorTables |
| 1748000000000 | NormalizeCozinhaToCozinheiro |
| 1748200000000 | AuditLogSuperAdminFields |
| 1748300000000 | AddSlaFieldsToSupportTickets |
| 1748400000000 | TenantLifecycleFields |
| 1748500000000 | BackupRestoreTestFields |
| 1748600000000 | HardDeleteAuditActions |
| 1748700000000 | CreateSupportAttachments |
| 1748800000000 | CreateTenantSupportNotifications |
| 1748900000000 | CreateCommercialLeads |
| 1748950000000 | AddPublicFieldsToIncidents |
| 1749000000000 | AddActionRouteToNotifications |

```
Nunca alterar ou remover migrations já executadas em produção.
Para toda mudança de schema: criar nova migration.
```

---

## 4. Frontend — Next.js 16.2.6

### 4.1 Estrutura de Rotas

```
src/app/
├── page.tsx                    # Login (raiz)
├── (auth)/login/               # Login com banner SESSION_EXPIRED_OPERATIONAL
├── (protected)/
│   ├── layout.tsx              # Middleware de auth + layout
│   ├── dashboard/              # Dashboard principal do tenant
│   │   ├── page.tsx            # Cards de navegação
│   │   ├── operacional/        # Gestão de pedidos e caixa
│   │   │   ├── [ambienteId]/   # Painel de preparo por ambiente
│   │   │   ├── caixa/          # Terminal de caixa
│   │   │   ├── mesas/          # Mapa de mesas
│   │   │   └── gestaopedidos/  # Visão unificada por role
│   │   ├── suporte/            # Suporte por tenant (com SLA)
│   │   └── admin/              # Configurações do tenant
│   ├── super-admin/            # Painel do Super Admin
│   │   ├── tenants/            # Gestão de tenants
│   │   ├── planos/             # Planos + gestao/
│   │   ├── pagamentos/         # Reconciliação de pagamentos
│   │   ├── suporte/            # Tickets + filtros SLA
│   │   ├── incidentes/         # Gestão de incidentes
│   │   ├── backups/            # Status de backups
│   │   ├── auditoria/          # Logs de auditoria
│   │   ├── erros/              # Client error reports
│   │   ├── notificacoes/       # Notificações internas (SLA breach)
│   │   └── configuracoes/      # Configurações da plataforma
│   ├── garcom/                 # Interface do garçom
│   └── caixa/                  # Terminal de caixa dedicado
├── (cliente)/                  # Comanda QR, cardápio, portal do cliente
├── (legal)/                    # Termos, privacidade, cookies, SLA, LGPD
├── evento/[slug]/              # Landing page de evento
└── api/                        # BFF routes (Next.js API routes)
    └── auth/                   # Proxy de autenticação (evita 504 Cloudflare)
```

### 4.2 Serviços e Comunicação

```
src/services/
  api.ts                          ← Axios instance (JWT, refresh, SESSION_EXPIRED_OPERATIONAL)
  authService.ts                  ← Login via BFF /api/auth/login, logout, refresh
  superAdminService.ts            ← Gestão de tenants, planos, saúde
  superAdminAuditService.ts       ← Logs de auditoria
  superAdminBackupService.ts      ← Status e criação de backups
  superAdminClientErrorService.ts ← Relatórios de erros
  superAdminIncidentService.ts    ← Gestão de incidentes
  superAdminNotificationService.ts← Notificações internas (SLA)
  superAdminPaymentService.ts     ← Reconciliação de pagamentos
  superAdminSupportService.ts     ← Tickets de suporte
  supportService.ts               ← Suporte pelo tenant (com SLA tier/status)
  planService.ts                  ← Planos e feature gating
  tenantTimelineService.ts        ← Timeline de eventos do tenant
  pedidoService.ts                ← Pedidos + validação UUID
  comandaService.ts               ← Ciclo de vida da comanda
  paymentService.ts               ← Gateway de pagamento
  ...                             ← 1 service por módulo de domínio
```

### 4.3 Hooks Críticos

| Hook | Responsabilidade |
|------|-----------------|
| `useAmbienteNotification` | WebSocket por ambiente + notificação sonora |
| `useComandaSubscription` | Atualizações de comanda em tempo real |
| `useAdminComandaSubscription` | Visão admin de todas as comandas |
| `useGarcomNotification` | Notificações do garçom |
| `useTurno` | Check-in/check-out de turno |
| `usePlanFeatures` | Feature gating por plano |

---

## 5. Banco de Dados

### 5.1 Entidades Principais

```
tenants              ← Registro do estabelecimento (plano, status, onboarding)
empresas             ← Dados detalhados (CNPJ, endereço, logo)
funcionarios         ← Usuários com role e senha hash (bcrypt)
ambientes            ← Locais físicos (PREPARO ou ATENDIMENTO)
produtos             ← Cardápio com imagem e categoria
mesas                ← Identificação física com status
clientes             ← Cadastro com CPF (único por tenant)
comandas             ← Consumo ativo (ABERTA/FECHADA/PAGA)
pedidos              ← Agrupamento de itens por rodada
itens_pedido         ← Item com status individual
aberturas_caixa      ← Sessão de caixa
password_resets      ← Tokens de reset/setup de senha
refresh_tokens       ← Refresh tokens com blacklist
audit_logs           ← Log de ações críticas
```

### 5.2 Padrão de Isolamento

Toda entidade operacional estende `TenantAwareEntity`:
```typescript
@Column({ type: 'uuid', name: 'tenant_id', nullable: true })
tenantId: string;
```

O `BaseTenantRepository` injeta automaticamente `WHERE tenant_id = :tenantId` em todas as queries.

---

## 6. Observabilidade

```
GET /health   → status básico (sempre disponível)
GET /ready    → DB + Redis + BullMQ + RLS check
GET /metrics  → feature flags, versão, contadores

Sentry:
  - Integrado via @sentry/nestjs
  - Tags: requestId, tenantId, role, version, statusCode
  - Ignora: 401, 403, 404, 422, 429, 409

AlertService:
  - Regras: HTTP 500, BullMQ failures, RLS risks
  - Integra com Sentry + logs Winston

Winston:
  - Console (dev) + arquivo rotativo diário (prod)
  - Structured JSON com requestId e tenantId
```

---

## 7. CI/CD Pipeline

```
Push em main →
  Job 1: backend (lint + tsc + build + schema:sync + test)
  Job 2: tenant-isolation (RLS tests + readiness check)
  Job 3: frontend (build)
  Job 4: security (npm audit)
  Job 5: deploy-staging (Docker → VM Oracle via SSH)
    └─ health check (15 tentativas × 10s)
    └─ smoke test
    └─ rollback automático em falha
```

---

## 8. Decisões Arquiteturais Relevantes

| Decisão | Motivo |
|---------|--------|
| `synchronize: false` no TypeORM | Schema controlado por migrations, nunca por sync automático |
| `autoLoadEntities: true` no AppModule | Entidades carregadas por módulo, sem lista manual |
| DataSource separado (`data-source.ts`) | Permite CLI TypeORM e scripts independentes do NestJS |
| JWT no sessionStorage (por aba) | Token em memória via `tokenRef` + `sessionStorage` isolado por aba; refresh token httpOnly cookie com rotação mitiga riscos |
| Upload de produto até 5MB | Nginx `client_max_body_size 10M`, Next.js `bodySizeLimit 6mb`; erro 413 reportado automaticamente ao Super Admin |
| Timezone `America/Sao_Paulo` | Helper `date-br.ts` em telas Super Admin para exibição correta de datas no Brasil |
| Tenant em JWT | Evita round-trip ao banco em toda requisição |
| `EMAIL_ENABLED=false` como padrão | Permite rodar localmente sem SMTP configurado |
| `BACKUP_DIR` via env | Permite configurar storage externo sem mudar código |
| RLS progressivo (legacy→hybrid→strict) | Migração incremental sem risco de bloqueio em produção |
