# Checklist Go-to-Market — Pub System Piloto

**Fase:** 13 — Hardening Go-to-Market  
**Data:** 2026-05-23  
**Objetivo:** Lista de verificação completa antes de aceitar os primeiros clientes pagantes.

---

## 🔐 Segurança (CRÍTICO)

- [x] **WebSocket público protegido** — `join_comanda` exige `publicAccessToken` HMAC-SHA256 (`PublicComandaTokenService`)
- [x] **Token sem JWT de usuário** — token de comanda é escopo-separado, não concede acesso administrativo
- [x] **Rooms tenant-scoped** — `public_comanda_{tenantId}_{comandaId}` — sem cross-tenant leak
- [x] **Payload sanitizado** — eventos públicos não expõem dados internos (funcionário, IDs operacionais)
- [x] **Webhook pagamento** — `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true` por padrão em produção
- [x] **Hard delete desabilitado** — `SUPER_ADMIN_HARD_DELETE_ENABLED=false` injetado pelo CI
- [x] **SUPER_ADMIN_HARD_DELETE_ENABLED=false** confirmado no deploy CI (linha `set_env SUPER_ADMIN_HARD_DELETE_ENABLED 'false'`)
- [x] **JWT_SECRET mínimo 32 chars** — validado pelo Joi na inicialização
- [x] **Refresh token httpOnly cookie** — nunca exposto no body
- [x] **Rate limiting global** — ThrottlerModule configurado
- [ ] **`PUBLIC_COMANDA_TOKEN_SECRET`** — adicionar ao GitHub Secrets antes do deploy (`openssl rand -base64 32`)

---

## 🏗️ Infraestrutura

- [x] **CI/CD migrations obrigatórias** — `continue-on-error: true` removido de `Run migrations`
- [x] **CI/CD unit tests obrigatórios** — `continue-on-error: true` removido de `Unit tests`
- [x] **CI/CD tenant isolation obrigatório** — `continue-on-error: true` removido do job de isolamento
- [x] **Health check** — `GET /health` disponível, verificado pelo CI após deploy
- [x] **Rollback automático** — script `rollback.sh` ativado em falha de deploy
- [x] **Sentry backend** — `SENTRY_ENABLED=true` em produção, filtra erros 4xx esperados
- [x] **Sentry frontend** — `@sentry/nextjs` instalado, `enabled` somente em produção com DSN
- [x] **Backup dir** — `/backups` criado pelo CI, `BACKUP_DIR=/backups` injetado
- [ ] **Backup funcional** — verificar `pg_dump` agendado e retenção (7 dias)
- [ ] **SSL/TLS** — confirmar HTTPS no domínio `api.pubsystem.com.br` (Cloudflare proxy)

---

## 🗃️ Banco de Dados

- [ ] **Auditoria órfãos** — executar queries de `docs/database/orphan-tenant-audit.md` em produção
- [x] **Migrations rodadas** — todas as migrations aplicadas no banco de produção
- [x] **Índices** — `idx_pedido_status`, `idx_pedido_data` criados via entity
- [ ] **NOT NULL em tenant_id** — considerar migration para Fase 14 após auditoria de órfãos

---

## ⚙️ Variáveis de Ambiente (Produção)

| Variável | Status | Ação |
|----------|--------|------|
| `PUBLIC_COMANDA_TOKEN_SECRET` | ⚠️ Pendente | Adicionar ao GitHub Secrets |
| `JWT_SECRET` | ✅ Configurado | — |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | ✅ `true` via CI | — |
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | ✅ `false` via CI | — |
| `BACKUP_RESTORE_TEST_ENABLED` | ✅ `false` via CI | — |
| `SUPPORT_ATTACHMENTS_ENABLED` | ✅ `false` via CI | — |
| `SENTRY_DSN` | ✅ Configurado | — |
| `EMAIL_ENABLED` | ✅ Configurado | — |
| `CLOUDFLARE_API_TOKEN` | ✅ Configurado | — |

---

## 🧪 Testes

- [x] **Unit tests backend** — `PublicComandaTokenService` (9 testes)
- [x] **CI unit tests obrigatórios** — falha bloqueia deploy
- [x] **CI migrations obrigatórias** — falha bloqueia deploy
- [x] **E2E public smoke** — job `e2e-public-smoke` no CI
- [ ] **Teste manual WebSocket** — acessar `/acesso-cliente/[id]` e confirmar eventos chegando com token
- [ ] **Teste manual pagamento webhook** — simular webhook sem assinatura e confirmar rejeição (400)

---

## 📋 Operacional

- [x] **Multi-tenancy isolado** — TenantGuard em todos os endpoints protegidos
- [x] **Seeder controlado** — `NODE_ENV=production` não roda seeder automaticamente
- [x] **Super Admin dashboard** — gerenciamento de tenants, leads, suporte
- [x] **Onboarding automatizado** — `TenantProvisioningService` + email de boas-vindas + subdomínio Cloudflare
- [x] **Planos e cobrança** — sistema de planos implementado (sem cobrança real ativa)
- [ ] **Definir plano piloto** — preço, features, número máximo de comandas simultâneas
- [ ] **Termos de uso / LGPD** — `LEGAL_ACCEPTANCE_V2_ENABLED` — confirmar se ativo para novos tenants

---

## 📣 Comercial

- [ ] **Landing page** — `pubsystem.com.br` com proposta de valor clara
- [ ] **Fluxo de trial** — `lifecycleType=TRIAL`, `trialEndsAt` configurado no provisionamento
- [ ] **Fluxo de upgrade** — caminho do trial → pago definido
- [ ] **SLA de suporte** — definir tempo de resposta para tickets no piloto
- [ ] **NPS / feedback** — modal de avaliação já implementado (`ModalAvaliacao`), garantir coleta ativa

---

## 🚀 Deploy Final

```bash
# 1. Adicionar ao GitHub Secrets:
#    PUBLIC_COMANDA_TOKEN_SECRET = $(openssl rand -base64 32)

# 2. Push para main → CI roda automaticamente:
#    - backend: tsc + build + migrations + unit tests + E2E
#    - frontend: build
#    - tenant-isolation: migrations + testes isolamento
#    - deploy: imagem Docker → Oracle VM → health check

# 3. Verificar health:
curl https://api.pubsystem.com.br/health

# 4. Executar auditoria de órfãos no banco de produção
# (ver docs/database/orphan-tenant-audit.md)
```

---

## Histórico

| Data | Item | Status |
|------|------|--------|
| 2026-05-23 | Hardening Fase 13 implementado | ✅ |
| 2026-05-23 | WebSocket público protegido | ✅ |
| 2026-05-23 | CI/CD migrations obrigatórias | ✅ |
| 2026-05-23 | Flags perigosas com defaults seguros | ✅ |
