# Relatório de Sessão — ZD4-FINAL — Validação Operacional em Produção

**Data:** 2026-05-30 / 2026-05-31
**Commits:** b5eaa625, c5d73e11
**Branch:** main

---

## Objetivo

Validar operacionalmente **todo o ciclo ZD4** em produção na Oracle VM:
1. CI/CD blue-green funcionando (ZD3).
2. Página `/super-admin/incidentes` com abas e highlight (ZD4.9).
3. Backup restore test executando e passando (ZD4.8).

---

## Checklist de Validação

| Item | Status | Evidência |
|------|--------|-----------|
| CI pipeline #542 verde | ✅ | GitHub Actions — após fix allowlist |
| Container `pub-backend-blue` saudável | ✅ | `{"status":"ok","info":{"database":{"status":"up"}}}` |
| Login super admin funciona | ✅ | `POST /auth/login` → token JWT |
| Restore test PASSED | ✅ | 4419ms, `migrations=38, tenants=12, plans=4` |
| DB temporário removido | ✅ | 0 tabelas `restore_test_*` |
| Banco produção intocado | ✅ | 12 tenants |
| GET `/restore-test/status` retorna `passed` | ✅ | Após fix NULLS LAST |
| Disco em < 80% | ✅ | 28% (106GB livres) |

---

## Bugs Encontrados e Corrigidos na Validação

### Bug 1 — `createdb`/`dropdb -d URL` (PostgreSQL 18)

| Campo | Detalhe |
|-------|---------|
| **Sintoma** | `createdb: unrecognized option: d` nos logs |
| **Causa** | Flag `-d URL` removida no PostgreSQL 18 |
| **Fix** | `psql -d URL -c 'CREATE/DROP DATABASE'` |
| **Arquivo** | `backup-restore-test.service.ts` linhas 162-165 e 401-406 |

### Bug 2 — GET status retorna `not_configured` (NULLS LAST)

| Campo | Detalhe |
|-------|---------|
| **Sintoma** | `GET /restore-test/status` → `{"status":"not_configured"}` mesmo com `passed` no banco |
| **Causa** | `ORDER BY lastRestoreTestAt DESC` — PostgreSQL coloca NULLs **primeiro** em DESC sem `NULLS LAST`. 10 dos 11 registros tinham `last_restore_test_at = NULL` |
| **Fix** | `createQueryBuilder('br').orderBy('br.last_restore_test_at', 'DESC', 'NULLS LAST').getOne()` |
| **Arquivo** | `backup-restore-test.service.ts` linhas 83-86 |

### Bug 3 — CI `tenant:unsafe-check` (allowlist)

| Campo | Detalhe |
|-------|---------|
| **Sintoma** | CI falha com `createQueryBuilder` não allowlistado |
| **Causa** | Entry não existia para `backup-restore-test.service.ts` |
| **Fix** | Adicionado com `reason: SUPER_ADMIN_GLOBAL` |
| **Arquivo** | `tenant-unsafe-allowlist.json` |

---

## Procedimento de Hotpatch Usado

Método necessário porque o container tem apenas `dist/` (sem código-fonte):

```bash
# 1. Build local
npm run build  # gera dist/

# 2. Enviar JS compilado para VM
scp dist/.../backup-restore-test.service.js ubuntu@VM:/tmp/

# 3. docker cp para dentro do container
docker cp /tmp/backup-restore-test.service.js \
  pub-backend-blue:/app/dist/src/modulos/backup-monitor/

# 4. Restart
docker restart pub-backend-blue
```

> O fix permanente entra na próxima imagem Docker via CI push.

---

## Resumo Completo do Ciclo ZD4

| Sub-task | Status | Commits |
|----------|--------|---------|
| ZD4.1 — Operations readonly panel | ✅ | d158a33e |
| ZD4.2 — Operational audit events | ✅ | d158a33e |
| ZD4.3 — External alerting (BullMQ) | ✅ | d158a33e |
| ZD4.4 — Runbooks acoplados aos incidentes (14 defs) | ✅ | d158a33e |
| ZD4.5 — Incident impact & acknowledge (ImpactScope x13) | ✅ | d158a33e |
| ZD4.6 — External webhooks (GitHub, Sentry, Uptime, Synthetic) | ✅ | d158a33e |
| ZD4.7 — Operations health panel (volume fix + TTL fix) | ✅ | 37093b23, a178c8d5, 7fd48dcb |
| ZD4.8 — Backup restore test em produção | ✅ | b5eaa625, c5d73e11 |
| ZD4.9 — UX cockpit incidentes (abas + highlight) | ✅ | b5eaa625 |

---

## Estado Final do Sistema em Produção

```
Oracle VM 134.65.248.235
├── pub-backend-blue    — porta 3001 ✅ healthy
├── pub-backend-green   — porta 3002 (standby)
├── pub-postgres        — PostgreSQL 18 ✅
├── pub-redis           — ✅
└── pub-frontend        — Next.js ✅
```

**Backup:** `backup_pubsystem_2026-05-30T19-59-25-653Z.sql.gz` (101KB)
**Restore test:** PASSED — `migrations=38, tenants=12, plans=4`
**Cron:** Segunda-feira às 3h (UTC) — execução automática

---

## Próximo Ciclo

- Aposentar `pub-backend-candidate` (legacy) do `ci.yml` após 30 dias ou 10 deploys blue-green bem-sucedidos (critério: >2026-06-30 ou deploy #10).
- Configurar secrets reais nos providers externos (Sentry, UptimeRobot) para webhooks.
