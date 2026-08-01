# Pub System

**Plataforma SaaS multi-tenant para gestão completa de bares, pubs e restaurantes.**  
Pedidos em tempo real via WebSocket, isolamento de dados por tenant, Super Admin centralizado e deploy automatizado via CI/CD.

[![CI/CD](https://github.com/Hopereira/pub-system/actions/workflows/ci.yml/badge.svg)](https://github.com/Hopereira/pub-system/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)
![NestJS](https://img.shields.io/badge/NestJS-11-red)
![Next.js](https://img.shields.io/badge/Next.js-16.2.6-black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue)

---

## O que é o Pub System

O Pub System é uma plataforma SaaS que permite que **múltiplos estabelecimentos** (bares, pubs, restaurantes) operem de forma completamente isolada em uma única infraestrutura compartilhada.

Cada tenant possui:
- Cardápio, mesas, ambientes e funcionários próprios
- Comandas, pedidos e caixa isolados por `tenant_id`
- Dashboard operacional em tempo real
- Página pública de eventos com URL própria

O **Super Admin** gerencia toda a plataforma: provisiona novos tenants, monitora saúde, controla planos e acessa logs de observabilidade.

---

## Stack Tecnológica

| Camada | Tecnologia | Hospedagem |
|--------|-----------|------------|
| Frontend | Next.js 16.2.6, React 19.1.0, Tailwind CSS 4, shadcn/ui | Vercel |
| Backend | NestJS 11, TypeORM, Socket.IO, JWT + Passport | Docker — VM Oracle |
| Banco de Dados | PostgreSQL 17 | Docker — VM Oracle |
| Cache / Filas | Redis 7, BullMQ | Docker — VM Oracle |
| DNS / Proxy | Cloudflare + Nginx | VM Oracle (host) |
| CI/CD | GitHub Actions | GitHub |

---

## Arquitetura

```mermaid
graph LR
    USER[Usuário / Tenant] -->|HTTPS| CF[Cloudflare]
    CF -->|pubsystem.com.br| VERCEL[Vercel — Next.js]
    CF -->|api.pubsystem.com.br| NGINX[Nginx — VM Oracle]
    NGINX --> BACKEND[pub-backend — NestJS]
    BACKEND <--> DB[(pub-postgres — PostgreSQL 17)]
    BACKEND <--> REDIS[(Redis — Cache + Filas)]
    BACKEND -->|WebSocket| WS[Socket.IO Gateway]
    WS --> VERCEL
```

### Fluxo de uma Requisição

1. Usuário acessa `pubsystem.com.br` → Cloudflare → Vercel (SSR/CSR)
2. Frontend chama `api.pubsystem.com.br` → Cloudflare → Nginx → NestJS
3. `TenantGuard` extrai e valida o `tenantId` do JWT
4. Repositórios tenant-aware filtram dados por `tenant_id` automaticamente
5. Resposta retorna apenas dados do tenant autenticado
6. Atualizações em tempo real via WebSocket (pedidos, status de cozinha)

---

## Funcionalidades Principais

### Operação do Estabelecimento
- **Cardápio dinâmico** — produtos por ambiente de preparo (Cozinha, Bar, etc.)
- **Comandas** — abertura, pedidos, fechamento e pagamento
- **Mesas** — mapa visual com status (LIVRE, OCUPADA, RESERVADA)
- **Pedidos em tempo real** — WebSocket com notificação sonora por ambiente
- **Terminal de Caixa** — busca por mesa, cliente ou CPF
- **Turnos de funcionários** — check-in/check-out com controle de turno

### Eventos e Marketing
- **Eventos** — gestão de agenda com valor de entrada
- **Landing pages públicas** — página de evento com slug customizável
- **QR Code** — cliente acompanha comanda em tempo real sem login

### Gestão e Controle
- **Roles granulares** — ADMIN, GERENTE, CAIXA, GARCOM, COZINHEIRO
- **Analytics** — métricas de vendas, produtos mais pedidos
- **Avaliações** — feedback por comanda
- **Ranking de garçons** — gamificação com medalhas
- **LGPD** — aceite de termos, portabilidade e solicitação de exclusão

### Plataforma SaaS (Super Admin)
- **Provisionamento** — criação de novo tenant com infraestrutura completa
- **Planos** — FREE, BASIC, PRO, ENTERPRISE com gating de features
- **Saúde de Tenant** — health score automático com alertas
- **Status de Backup** — monitoramento do último backup
- **Suspensão / Reativação** — controle de acesso por tenant
- **Onboarding** — wizard de primeiro acesso + e-mail de boas-vindas

### Segurança e Observabilidade
- **Multi-tenancy com RLS** — Row Level Security progressivo (legacy → hybrid → strict)
- **JWT + Refresh Tokens** — rotação automática com blacklist
- **Rate Limiting** — ThrottlerModule por endpoint e IP
- **Sentry** — rastreamento de erros com requestId e tenant context
- **Health Checks** — `/health`, `/ready`, `/metrics`
- **Infraestrutura de backup global** — implementação de backup, monitoramento e alertas disponível no código. A execução contínua e a recuperabilidade da produção dependem de validação operacional recente.

---

## Estrutura do Repositório

```
pub-system/
├── backend/                  # NestJS 11 — API + WebSocket
│   └── src/
│       ├── app.module.ts
│       ├── main.ts
│       ├── auth/             # JWT, refresh tokens, password reset
│       ├── common/
│       │   ├── tenant/       # Guards, middleware RLS, Super Admin
│       │   ├── monitoring/   # AlertService, Sentry, observabilidade
│       │   ├── email/        # Nodemailer com fallback EMAIL_ENABLED
│       │   └── ...
│       ├── modulos/          # 27 módulos de domínio
│       │   ├── pedido/       # WebSocket gateway
│       │   ├── caixa/        # Abertura, fechamento, sangrias
│       │   ├── legal/        # LGPD
│       │   ├── payment/      # Gateways e reconciliação de pagamento
│       │   ├── support/      # Tickets de suporte + SLA por plano
│       │   ├── incidents/    # Gestão de incidentes de plataforma
│       │   ├── backup-monitor/ # Monitoramento e validação de backups
│       │   ├── client-errors/  # Relatórios de erros de clientes
│       │   ├── tenant-timeline/ # Timeline de eventos por tenant
│       │   ├── audit/        # Logs de auditoria super admin
│       │   └── ...
│       ├── jobs/             # BackupCheckJob (BullMQ)
│       └── database/
│           ├── migrations/   # 22 migrations oficiais (TypeORM)
│           └── data-source.ts
│
├── frontend/                 # Next.js 16.2.6 — App Router (Turbopack no build)
│   └── src/
│       ├── app/
│       │   ├── (protected)/  # Dashboard, Super Admin
│       │   ├── (public)/     # Evento, Comanda QR
│       │   └── api/          # BFF routes (auth proxy)
│       ├── components/       # UI por domínio
│       ├── services/         # Clientes de API
│       └── hooks/            # WebSocket, notificações, turnos
│
├── scripts/                  # Backup, restore, deploy, testes
├── docs/                     # Documentação técnica e operacional
├── nginx/                    # Configuração Nginx (template)
├── archive/                  # Arquivos legados (não usados em produção)
└── tests/                    # Testes de carga (k6)
```

---

## Início Rápido — Desenvolvimento Local

**Pré-requisitos:** Docker Desktop, Node.js 22+

```bash
git clone https://github.com/Hopereira/pub-system.git
cd pub-system
cp .env.example .env          # Editar com suas configurações locais
docker compose up -d          # Sobe backend, PostgreSQL, Redis, PgAdmin
```

| Serviço | URL |
|---------|-----|
| Frontend (dev) | http://localhost:3001 |
| Backend API | http://localhost:3000 |
| Swagger | http://localhost:3000/api-docs |
| PgAdmin | http://localhost:8080 |

**Login padrão (seed):** `admin@admin.com` / `admin123`

> As migrations são executadas automaticamente ao iniciar o backend (`npm run migration:run`).

---

## Variáveis de Ambiente

Copie `.env.example` para `.env` e preencha:

```env
# Banco de dados
DB_HOST=pub-postgres
DB_PORT=5432
DB_USER=pubuser
DB_PASSWORD=<senha-forte>
DB_DATABASE=pubsystem

# Auth
JWT_SECRET=<minimo-32-caracteres-aleatorios>

# E-mail (opcional — EMAIL_ENABLED=false desativa sem erro)
EMAIL_ENABLED=false
SMTP_HOST=smtp.exemplo.com
SMTP_PORT=587

# Frontend
NEXT_PUBLIC_API_URL=http://localhost:3000
```

Referência completa: [`.env.example`](.env.example) e [`env.micro.example`](env.micro.example) (produção).

---

## Testes

```bash
# Backend — unit + integration
cd backend && npm test

# Backend — typecheck
cd backend && npx tsc --noEmit

# Frontend — typecheck
cd frontend && npx tsc --noEmit
```

**Estado atual:** 675 testes, 45 suites — todos passando.

---

## Deploy

O deploy é **automatizado via GitHub Actions** ao fazer push em `main`:

1. Backend: build Docker → envio para VM Oracle via SSH → restart do container
2. Frontend: deploy automático no Vercel

Deploy manual e rollback: [`docs/deploy/DEPLOYMENT_GUIDE.md`](docs/deploy/DEPLOYMENT_GUIDE.md)

---

## Documentação

| Documento | Descrição |
|-----------|-----------|
| [docs/architecture/MASTER_ARCHITECTURE.md](docs/architecture/MASTER_ARCHITECTURE.md) | Arquitetura completa — módulos, fluxos, decisões |
| [docs/deploy/DEPLOYMENT_GUIDE.md](docs/deploy/DEPLOYMENT_GUIDE.md) | Deploy, CI/CD, rollback |
| [docs/operations/PRODUCTION_OPERATIONS.md](docs/operations/PRODUCTION_OPERATIONS.md) | Runbook operacional de produção |
| [docs/architecture/SAFE_CHANGE_GUIDE.md](docs/architecture/SAFE_CHANGE_GUIDE.md) | Guia de mudanças seguras |
| [docs/IDE_MASTER_PROMPT.md](docs/IDE_MASTER_PROMPT.md) | Contexto para assistentes de IA |
| [docs/security/](docs/security/) | RLS, hardening, auditoria de acesso |
| [docs/database/](docs/database/) | Schema, migrations, performance |
| [docs/observability/](docs/observability/) | Sentry, health checks, alertas |

---

## Licença

MIT — veja [LICENSE](LICENSE) para detalhes.
