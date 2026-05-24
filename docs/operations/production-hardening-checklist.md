# Production Hardening Checklist

**Última atualização:** 2026-05-24  
**Referência:** Fase B (flags seguras) + Fase F3 (hardening de rede)

Checklist a verificar antes de cada deploy em produção e periodicamente.

---

## Secrets obrigatórios

- [ ] `JWT_SECRET` configurado no GitHub Secrets (mínimo 32 caracteres)
- [ ] `PUBLIC_COMANDA_TOKEN_SECRET` configurado no GitHub Secrets (mínimo 32 caracteres)
- [ ] `ORACLE_SSH_KEY` configurado no GitHub Secrets
- [ ] `ORACLE_USER` configurado no GitHub Secrets
- [ ] `SENTRY_DSN` configurado (opcional mas recomendado)

---

## Flags de segurança — defaults obrigatórios

- [ ] `SUPER_ADMIN_HARD_DELETE_ENABLED=false` — injetado pelo CI no deploy
- [ ] `NEXT_PUBLIC_HARD_DELETE_ENABLED=false` — configurado na Vercel
- [ ] `BACKUP_RESTORE_TEST_ENABLED=false` — salvo banco isolado validado
- [ ] `SUPPORT_ATTACHMENTS_ENABLED=false` — salvo GCS validado
- [ ] `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true` — sempre em produção
- [ ] `ENABLE_SETUP=false` (ou ausente) — ativar apenas para criar super admin inicial
- [ ] `RLS_ENABLED=false` — ativar apenas após staging validado

---

## Env examples e documentação

- [ ] `.env.example` sem senhas reais/fracas (`admin`, `admin123`, `secret`, `changeme`)
- [ ] `backend/.env.example` sem senhas reais/fracas
- [ ] `docs/current/ENV_VARS.md` atualizado com todas as variáveis ativas

---

## Endpoints e exposição

- [ ] Nenhum endpoint de debug público ativo (`GET /auth/debug-login` removido na Fase A)
- [ ] Swagger desabilitado em produção (`NODE_ENV=production` → sem `/api`)
- [ ] CORS configurado para domínio real (não `*`)
- [ ] Rate limiting ativo (ThrottlerModule)

---

## Banco e dados

- [ ] Volume `infra_postgres_data` com `external: true` — nunca recriar sem backup
- [ ] Backup automático configurado e testado
- [ ] Migrations rodadas sem erro após deploy
- [ ] Sem dados de seed de desenvolvimento em produção

---

## Infraestrutura Docker

- [ ] Build feito no CI runner (não na VM Oracle — 1GB RAM)
- [ ] `docker system prune` **sem** `--volumes` em produção
- [ ] Volume do postgres persistente após prune (`infra_postgres_data`)
- [ ] Rede `pub-network` com alias `postgres` para `pub-postgres`
- [ ] `gcs-credentials.json` é arquivo em `~/.secrets/pub-system/` (perm `600`) — **fora do repo dir**
- [ ] `GCS_CREDENTIALS_HOST_PATH=/home/ubuntu/.secrets/pub-system/gcs-credentials.json` no `.env` da VM
- [ ] Volume Redis anônimo `6b0d260...` em uso — não remover

---

## Segurança de rede (Oracle Security List)

- [ ] `3000/tcp` fechada publicamente
- [ ] `5432/tcp` fechada publicamente
- [ ] `6379/tcp` fechada publicamente
- [ ] `22/tcp`, `80/tcp`, `443/tcp` abertas
- [ ] Validação: `Test-NetConnection api.pubsystem.com.br -Port 3000` → False
- [ ] Validação: `Test-NetConnection api.pubsystem.com.br -Port 443` → True

---

## journald

- [ ] `SystemMaxUse=200M` configurado em `/etc/systemd/journald.conf`
- [ ] `SystemKeepFree=500M` configurado
- [ ] `sudo journalctl --disk-usage` abaixo de 200 MB

---

## Verificações pós-deploy

```bash
# Saúde do backend
curl https://api.pubsystem.com.br/health

# Backend conectado ao banco
docker logs pub-backend --tail=20 | grep -i "database\|connected\|error"

# Verificar flags ativas
docker exec pub-backend printenv | grep -E "HARD_DELETE|COMANDA_TOKEN|PAYMENT_WEBHOOK"
```

---

## CI/CD pipeline

- [ ] Todos os jobs críticos passando no CI (tsc, build, tests, audit, smoke)
- [ ] `npm audit --audit-level=critical` bloqueante — sem `|| true`
- [ ] `e2e-public-smoke` bloqueante para main
- [ ] `--legacy-peer-deps` removido do CI e Dockerfiles
- [ ] Nenhum `continue-on-error: true` em gate crítico

## Referências

- `docs/current/ENV_VARS.md` — todas as variáveis documentadas
- `docs/security/public-comanda-websocket-security.md` — WebSocket público
- `docs/super-admin/dangerous-actions-hardening.md` — hard delete
- `docs/infra/deploy-vm.md` — deploy na Oracle VM
- `docs/operations/oracle-vm-maintenance.md` — runbook de manutenção da VM
- `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md` — relatório F1/F2/F3
- `.github/workflows/ci.yml` — pipeline de deploy
