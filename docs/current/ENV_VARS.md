# Variáveis de Ambiente — Pub System

**Última atualização:** 2026-05-24 (Fase 14 — inclui vars das Fases 1-14)  
**Fonte da verdade:** `.env.example`, `backend/src/app.module.ts` (Joi schema), `docker-compose.yml`  
**Status:** Ativo

---

## Banco de Dados (PostgreSQL)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `DB_HOST` | ✅ | `db` | Host do PostgreSQL. Usar `db` para Docker, `localhost` para dev local |
| `DB_PORT` | ✅ | `5432` | Porta do PostgreSQL |
| `DB_USER` | ✅ | `postgres` | Usuário do banco |
| `DB_PASSWORD` | ✅ | — | Senha do banco |
| `DB_DATABASE` | ✅ | `pub_system_db` | Nome do banco |
| `DB_SSL` | Prod | `false` | Ativar SSL para conexoes externas ao banco. Em prod (Docker local) nao necessario. |
| `DATABASE_URL` | Docker | — | Injetada pelo docker-compose: `postgresql://user:pass@db:5432/dbname` |

### Container PostgreSQL

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `POSTGRES_USER` | ✅ | Usuário inicial do container |
| `POSTGRES_PASSWORD` | ✅ | Senha inicial do container |
| `POSTGRES_DB` | ✅ | Banco criado na inicialização |

---

## Redis (Cache)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `REDIS_HOST` | ✅ (Docker) | `redis` | Host do Redis. Injetado pelo docker-compose |
| `REDIS_PORT` | ✅ (Docker) | `6379` | Porta do Redis |

**Nota:** O `docker-compose.yml` injeta `REDIS_HOST=redis` e `REDIS_PORT=6379` automaticamente. Validados por Joi com defaults `localhost:6379`.

---

## Ambiente

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `NODE_ENV` | ✅ | — | `development`, `production` ou `test`. **Obrigatório.** |

---

## Segurança (JWT)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `JWT_SECRET` | ✅ | — | Segredo para assinar tokens. **Mínimo 32 caracteres.** Gerar: `openssl rand -base64 32` |

**Validação Joi:** `Joi.string().min(32).required()` em `app.module.ts`

---

## Setup Endpoint

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `ENABLE_SETUP` | Não | `false` | Habilita `POST /setup/super-admin`. Só ativar para criar primeiro Super Admin. |
| `SETUP_TOKEN` | **Sim** (se ENABLE_SETUP=true) | — | Token obrigatório no body quando ENABLE_SETUP=true. Se ausente, o endpoint retorna 404 (app inicia normalmente). |

---

## Credenciais do Admin Inicial

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `ADMIN_EMAIL` | Opcional | `admin@admin.com` | Email do admin criado pelo seeder |
| `ADMIN_SENHA` | Opcional | `admin123` | Senha do admin criado pelo seeder |

---

## Google Cloud Storage (Upload de Imagens)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `GCS_BUCKET_NAME` | Opcional | `pub-system-media-storage` | Nome do bucket no GCS |
| `GOOGLE_APPLICATION_CREDENTIALS` | Opcional | — | Caminho para credenciais JSON. Docker: `/usr/src/app/gcs-credentials.json` |

Sem GCS configurado, uploads de imagens falham mas o sistema funciona normalmente.

---

## URLs

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `BACKEND_URL` | ✅ | `http://localhost:3000` | URL pública do backend |
| `FRONTEND_URL` | ✅ | `http://localhost:3001` | URL pública do frontend (CORS) |
| `NEXT_PUBLIC_API_URL` | ✅ | `http://localhost:3000` | URL da API para o frontend (client-side) |
| `API_URL_SERVER` | ✅ (Docker) | `http://backend:3000` | URL interna container→container (SSR) |

---

## PgAdmin

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `PGADMIN_DEFAULT_EMAIL` | Opcional | `admin@admin.com` | Email de login do PgAdmin |
| `PGADMIN_DEFAULT_PASSWORD` | Opcional | `admin` | Senha de login do PgAdmin |

---

## Email / SMTP (Nodemailer)

> Configurado via **GitHub Secrets** e injetado automaticamente no `.env` da VM pelo CI a cada deploy.

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `EMAIL_ENABLED` | Prod | `false` | Habilita envio real de email. `false` → status `SKIPPED` (não bloqueia boot) |
| `SMTP_HOST` | Prod | — | Host SMTP. Resend: `smtp.resend.com` |
| `SMTP_PORT` | Prod | — | Porta SMTP. Resend: `587` |
| `SMTP_USER` | Prod | — | Usuário SMTP. Resend: `resend` |
| `SMTP_PASS` | Prod | — | Senha SMTP / API Key. Resend: `re_...` |
| `SMTP_FROM` | Prod | — | Remetente. Ex: `Pub System <noreply@pubsystem.com.br>` |

**Provedor recomendado:** [Resend](https://resend.com) — 3.000 emails/mês grátis, SMTP via `smtp.resend.com:587`.

**Uso:** `EmailService` (`common/email/email.service.ts`) — chamado por `TenantProvisioningService.provisionTenant()` após commit. Envia welcome email com: nome do estabelecimento, plano, URL do slug e botão "Definir Minha Senha" (token válido 24h gerado por `PasswordResetService`).

---

## Cloudflare (DNS Automático para Multi-Tenancy)

> Configurado via **GitHub Secrets** e injetado automaticamente no `.env` da VM pelo CI a cada deploy.

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `CLOUDFLARE_API_TOKEN` | Prod | — | API Token com permissão "Edit zone DNS" |
| `CLOUDFLARE_ZONE_ID` | Prod | — | Zone ID do domínio `pubsystem.com.br` |
| `CLOUDFLARE_BASE_DOMAIN` | Prod | `pubsystem.com.br` | Domínio base para subdomínios |
| `CLOUDFLARE_TARGET_IP` | Prod | `134.65.248.235` | IP da Oracle VM |

**Comportamento sem credenciais:** `CloudflareDnsService` fica **disabled** — operações de DNS registram `warn` nos logs mas não bloqueiam nenhuma operação.

**Criação automática:** `TenantProvisioningService` chama `createSubdomain(slug)` após provisionamento.

**Remoção automática:** `SuperAdminService.deleteTenant()` e `hardDeleteTenant()` chamam `deleteSubdomain(slug)` — corrigido em 2026-04-29 (antes o DNS ficava órfão após deleção do tenant).

---

## Backup e Restore Test (Fase 1)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `BACKUP_DIR` | Prod | `/backups` | Diretório de backups. Injetado pelo CI no deploy. |
| `BACKUP_RESTORE_TEST_ENABLED` | Não | `false` | Habilita teste automático de restauração após backup |
| `BACKUP_RESTORE_TEST_DATABASE_URL` | Não | — | URL do banco de dados usado nos testes de restauração |
| `BACKUP_RESTORE_TEST_RETENTION_DAYS` | Não | `7` | Dias de retenção de backups antigos |
| `BACKUP_RESTORE_TEST_TIMEOUT_SECONDS` | Não | `120` | Timeout do teste de restauração em segundos |
| `BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB` | Não | `500` | Tamanho máximo permitido do backup em MB |

---

## Hard Delete de Tenant (Fase 2)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | Não | `false` | Habilita exclusão permanente de tenant. **Ativar com cuidado.** Injetado pelo CI. |
| `NEXT_PUBLIC_HARD_DELETE_ENABLED` | Não | `false` | Exibe botão de exclusão permanente no frontend Super Admin |

---

## Suporte com Anexos (Fase 3)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `SUPPORT_ATTACHMENTS_ENABLED` | Não | `false` | Habilita upload de anexos em tickets de suporte |
| `SUPPORT_ATTACHMENTS_MAX_FILE_MB` | Não | `5` | Tamanho máximo por arquivo de anexo em MB |
| `SUPPORT_ATTACHMENTS_MAX_FILES_PER_TICKET` | Não | `3` | Máximo de anexos por ticket |
| `SUPPORT_ATTACHMENTS_ALLOWED_MIME_TYPES` | Não | `image/*,application/pdf` | MIME types aceitos nos anexos |

---

## Notificação de Suporte ao Tenant (Fase 4)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `SUPPORT_TENANT_EMAIL_NOTIFICATIONS_ENABLED` | Não | `false` | Envia e-mail ao tenant quando seu ticket de suporte recebe resposta |

---

## Rate Limit Reset de Senha (Fase 5)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES` | Não | `15` | Intervalo mínimo em minutos entre pedidos de redefinição de senha pelo mesmo e-mail |

---

## RLS — Row Level Security (Sprint 4 Enterprise)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `RLS_ENABLED` | Não | `false` | Habilita PostgreSQL Row Level Security. Middleware `TenantRlsMiddleware` define `app.current_tenant_id` por requisição |

---

## Monitoramento — Sentry (Sprint 4 Enterprise)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `SENTRY_DSN` | Não | — | DSN do projeto Sentry para rastreamento de erros 5xx |
| `SENTRY_ENABLED` | Não | `false` | Ativa integração Sentry. Injetado pelo CI em produção. |
| `SENTRY_ENVIRONMENT` | Não | `development` | Ambiente reportado ao Sentry (`production`, `staging`) |
| `SENTRY_TRACES_SAMPLE_RATE` | Não | `0.1` | Taxa de amostragem de performance traces (0.0–1.0) |
| `SENTRY_TEST_ENDPOINT_ENABLED` | Não | `false` | Habilita endpoint `/sentry-test` para verificação manual |

---

## Alertas Automáticos Super Admin (Fase 10)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `SUPER_ADMIN_ALERTS_ENABLED` | Não | `false` | Habilita criação automática de alertas internos para o Super Admin |
| `SUPER_ADMIN_ALERTS_DEDUP_WINDOW_MINUTES` | Não | `60` | Janela de deduplicação em minutos — evita alertas repetidos do mesmo tipo |
| `SUPER_ADMIN_ERROR_SPIKE_THRESHOLD` | Não | `10` | Número de erros 5xx para disparar alerta de spike |
| `SUPER_ADMIN_ERROR_SPIKE_WINDOW_MINUTES` | Não | `5` | Janela de tempo em minutos para contagem de spike de erros |
| `SUPER_ADMIN_ALERT_WEBHOOK_URL` | Não | — | URL de webhook externo (Slack/Discord) para envio de alertas do Super Admin. Se ausente, alertas permanecem apenas internos. |

---

## Testes E2E (Fase 11)

> Estas variáveis são utilizadas **apenas em ambiente local ou staging** para testes E2E com Playwright.
> **Nunca commitar `.env.e2e`**. Usar `.env.e2e.example` como template.

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `E2E_SUPERADMIN_EMAIL` | E2E | E-mail do Super Admin de teste |
| `E2E_SUPERADMIN_PASSWORD` | E2E | Senha do Super Admin de teste |
| `E2E_ADMIN_EMAIL` | E2E | E-mail do Admin tenant de teste |
| `E2E_ADMIN_PASSWORD` | E2E | Senha do Admin tenant de teste |
| `E2E_GARCOM_EMAIL` | E2E | E-mail do Garçom de teste |
| `E2E_GARCOM_PASSWORD` | E2E | Senha do Garçom de teste |
| `E2E_CAIXA_EMAIL` | E2E | E-mail do Caixa de teste |
| `E2E_CAIXA_PASSWORD` | E2E | Senha do Caixa de teste |
| `E2E_COZINHEIRO_EMAIL` | E2E | E-mail do Cozinheiro de teste |
| `E2E_COZINHEIRO_PASSWORD` | E2E | Senha do Cozinheiro de teste |
| `E2E_TENANT_SLUG` | E2E | Slug do tenant de teste (ex: `e2e-demo`) |
| `PLAYWRIGHT_BASE_URL` | E2E | URL base do frontend para Playwright (ex: `http://localhost:3001`) |

---

## WebSocket Público por Comanda (Fase 13)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `PUBLIC_COMANDA_TOKEN_SECRET` | Prod | — | Segredo HMAC-SHA256 para assinar tokens de acesso público a comandas via WebSocket. Ausência gera `warn` no boot e usa chave derivada de `JWT_SECRET` como fallback de dev. **Obrigatório em produção.** Gerar: `openssl rand -base64 32` |
| `PUBLIC_COMANDA_TOKEN_TTL_MINUTES` | Não | `720` | TTL dos tokens de comanda pública em minutos. Padrão = 12h (suficiente para um evento de um dia). |

**Uso:** `PublicComandaTokenService` (`backend/src/common/public-comanda/`) emite tokens ao retornar dados de comanda pública (`GET /comandas/:id/public`). O frontend os envia no evento `join_comanda` do Socket.IO. O `PedidosGateway` valida o token antes de adicionar o cliente à room `public_comanda_{tenantId}_{comandaId}`.

**GitHub Secret:** `PUBLIC_COMANDA_TOKEN_SECRET` — deve ser adicionado em `Settings → Secrets → Actions` antes do primeiro deploy com esta feature.

---

## Webhook de Pagamento (Fase 13)

| Variável | Obrigatória | Padrão | Descrição |
|----------|-------------|--------|-----------|
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | Não | `true` | Exige assinatura HMAC no header do webhook de pagamento. `false` apenas para testes locais sem gateway configurado. **Nunca desativar em produção com gateway real.** |

**Uso:** `PaymentService` verifica o header de assinatura antes de processar qualquer webhook. Com `true` e `webhookSecret` configurado, rejeita webhooks sem assinatura com HTTP 400.

---

## Validação Joi (app.module.ts)

O backend valida as seguintes variáveis na inicialização via Joi:

```typescript
// Extraído de backend/src/app.module.ts
validationSchema: Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').required(),
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_DATABASE: Joi.string().required(),
  DB_SSL: Joi.string().valid('true', 'false').default('false'),
  DATABASE_URL: Joi.string().optional(),
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().default(6379),
  JWT_SECRET: Joi.string().min(32).required(),
  FRONTEND_URL: Joi.string().uri().required(),
  ENABLE_SETUP: Joi.string().valid('true', 'false').default('false'),
  SETUP_TOKEN: Joi.string().optional(),
  ADMIN_EMAIL: Joi.string().email().optional(),
  ADMIN_SENHA: Joi.string().min(8).optional(),
  GCS_BUCKET_NAME: Joi.string().allow('').optional(),
  GOOGLE_APPLICATION_CREDENTIALS: Joi.string().allow('').optional(),
})
```

Todas as variáveis obrigatórias são validadas na inicialização. Erro impede boot.

---

## Flags críticas de segurança

| Variável | Default seguro | Produção | Observação |
|---------|---------------|---------|------------|
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | `false` | `false` | Nunca habilitar sem janela operacional e aprovação |
| `NEXT_PUBLIC_HARD_DELETE_ENABLED` | `false` | `false` | Variável de build frontend (Vercel) |
| `BACKUP_RESTORE_TEST_ENABLED` | `false` | `false` até banco isolado | Ativar apenas com banco restore seguro |
| `SUPPORT_ATTACHMENTS_ENABLED` | `false` | `false` até validar GCS | Ativar após bucket/credenciais/retenção |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | `true` | `true` | Webhooks reais exigem assinatura |
| `PUBLIC_COMANDA_TOKEN_SECRET` | obrigatório em produção | obrigatório | Mínimo 32 caracteres. Boot falha se ausente. |
| `AUTH_DEBUG_LOGIN_ENABLED` | N/A | removido | Endpoint removido na Fase A (2026-05-24) |

> **Nunca use os valores de exemplo em produção.** Gere segredos reais com `openssl rand -base64 32`.

---

## Exemplo Completo (.env)

```env
# Banco de Dados
DB_HOST=db
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=<strong-database-password>
DB_DATABASE=pub_system_db
POSTGRES_USER=postgres
POSTGRES_PASSWORD=<strong-postgres-password>
POSTGRES_DB=pub_system_db

# Ambiente
NODE_ENV=development

# Redis
REDIS_HOST=redis
REDIS_PORT=6379

# JWT
JWT_SECRET=meu-segredo-super-forte-com-pelo-menos-32-caracteres

# Frontend URL (CORS)
FRONTEND_URL=http://localhost:3001

# Admin
ADMIN_EMAIL=admin@seudominio.com
ADMIN_SENHA=<strong-admin-password>

# URLs
BACKEND_URL=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3000
API_URL_SERVER=http://backend:3000

# PgAdmin
PGADMIN_DEFAULT_EMAIL=admin@seudominio.com
PGADMIN_DEFAULT_PASSWORD=<strong-pgadmin-password>

# Public Comanda Token (obrigatório em produção)
PUBLIC_COMANDA_TOKEN_SECRET=<random-64-char-secret>
PUBLIC_COMANDA_TOKEN_TTL_MINUTES=720

# Flags de segurança (defaults seguros)
SUPER_ADMIN_HARD_DELETE_ENABLED=false
NEXT_PUBLIC_HARD_DELETE_ENABLED=false
BACKUP_RESTORE_TEST_ENABLED=false
SUPPORT_ATTACHMENTS_ENABLED=false
PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true

# GCS (opcional)
GCS_BUCKET_NAME=pub-system-media-storage
GOOGLE_APPLICATION_CREDENTIALS=/usr/src/app/gcs-credentials.json

# Email / SMTP (Resend — produção)
EMAIL_ENABLED=true
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASS=re_sua_api_key_aqui
SMTP_FROM=Pub System <noreply@pubsystem.com.br>

# Cloudflare DNS (Multi-tenancy — produção)
CLOUDFLARE_API_TOKEN=seu_token_aqui
CLOUDFLARE_ZONE_ID=seu_zone_id_aqui
CLOUDFLARE_BASE_DOMAIN=pubsystem.com.br
CLOUDFLARE_TARGET_IP=134.65.248.235
```

> **Produção:** Nunca edite o `.env` da VM manualmente para essas variáveis. Elas são gerenciadas via **GitHub Secrets** e injetadas pelo CI a cada deploy (step "Deploy Backend to Oracle VM" em `.github/workflows/ci.yml`).
