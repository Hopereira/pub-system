# Arquitetura Mestre — Pub System

**Última atualização:** 2026-05-09  
**Versão:** Sistema em produção, 382 testes passando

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
       ├─ pubsystem.com.br ──→ Vercel (Next.js 16.2.4 — SSR/CSR)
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
| `audit` | Log de ações críticas por tenant |
| `avaliacao` | Avaliações de clientes por comanda |
| `caixa` | Abertura/fechamento de caixa, sangrias, movimentações |
| `cliente` | Cadastro de clientes com busca por CPF |
| `comanda` | Ciclo de vida da comanda (ABERTA → FECHADA → PAGA) |
| `empresa` | Dados do estabelecimento, endereço, logo |
| `evento` | Agenda de eventos com valor de entrada |
| `funcionario` | Gestão de usuários e roles por tenant |
| `legal` | LGPD — aceite de termos, portabilidade, exclusão |
| `medalha` | Sistema de gamificação para garçons |
| `mesa` | Layout de mesas com status e mapa visual |
| `pagina-evento` | Landing pages públicas com slug customizável |
| `payment` | Integrações com gateways de pagamento |
| `pedido` | Itens de pedido + **WebSocket gateway** |
| `plan` | Planos SaaS (FREE, BASIC, PRO, ENTERPRISE) com feature gating |
| `ponto-entrega` | Pontos de retirada de pedidos |
| `produto` | Cardápio com imagens (Google Cloud Storage) |
| `turno` | Check-in/check-out de funcionários |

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
```

### 3.6 Migrations

**Localização oficial:** `backend/src/database/migrations/` (15 migrations)  
**Comando:** `npm run typeorm:migration:run`  
**DataSource:** `backend/src/database/data-source.ts`

```
Nunca alterar ou remover migrations já executadas em produção.
Para toda mudança de schema: criar nova migration.
```

---

## 4. Frontend — Next.js 16.2.4

### 4.1 Estrutura de Rotas

```
src/app/
├── page.tsx                    # Login (raiz)
├── (auth)/                     # Primeiro acesso, definir senha
├── (protected)/
│   ├── layout.tsx              # Middleware de auth + layout
│   ├── dashboard/              # Dashboard principal do tenant
│   │   ├── page.tsx            # Cards de navegação
│   │   ├── operacional/        # Gestão de pedidos e caixa
│   │   │   ├── [ambienteId]/   # Painel de preparo por ambiente
│   │   │   ├── caixa/          # Terminal de caixa
│   │   │   ├── mesas/          # Mapa de mesas
│   │   │   └── gestaopedidos/  # Visão unificada por role
│   │   └── admin/              # Configurações do tenant
│   ├── super-admin/            # Painel do Super Admin
│   ├── garcom/                 # Interface do garçom
│   └── caixa/                  # Terminal de caixa dedicado
├── (public)/                   # Comanda QR, entrada pública
├── evento/[slug]/              # Landing page de evento
└── api/                        # BFF routes (Next.js API routes)
    ├── auth/                   # Proxy de autenticação
    └── ...
```

### 4.2 Serviços e Comunicação

```
src/services/
  api.ts               ← Axios instance com interceptors (JWT, refresh, 401)
  authService.ts       ← Login, logout, refresh token
  superAdminService.ts ← Gestão da plataforma (tenants, planos, backup)
  pedidoService.ts     ← Pedidos + validação UUID
  comandaService.ts    ← Ciclo de vida da comanda
  ...                  ← 1 service por módulo de domínio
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
| JWT no localStorage | Decisão pragmática; refresh token com rotação mitiga riscos |
| Tenant em JWT | Evita round-trip ao banco em toda requisição |
| `EMAIL_ENABLED=false` como padrão | Permite rodar localmente sem SMTP configurado |
| `BACKUP_DIR` via env | Permite configurar storage externo sem mudar código |
| RLS progressivo (legacy→hybrid→strict) | Migração incremental sem risco de bloqueio em produção |
