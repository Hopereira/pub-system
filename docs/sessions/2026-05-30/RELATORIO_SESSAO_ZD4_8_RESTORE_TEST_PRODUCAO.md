# Relatório de Sessão — ZD4.8 — Backup Restore Test em Produção

**Data:** 2026-05-30 / 2026-05-31
**Commits:** b5eaa625, c5d73e11
**Branch:** main

---

## Objetivo / Situação Inicial

Validar operacionalmente o `BackupRestoreTestService` em produção na Oracle VM. O teste estava falhando com status `not_configured` e logs mostrando:
```
createdb stderr: createdb: unrecognized option: d
dropdb stderr: dropdb: unrecognized option: d
```

---

## Diagnóstico

### Bug 1 — `createdb -d URL` e `dropdb -d URL` removidos no PostgreSQL 18

- **Sintoma:** `BackupRestoreTestService` chamava `createdb ['-d', restoreUrl, tempDbName]` e `dropdb ['-d', restoreUrl, '--if-exists', tempDbName]`.
- **Causa:** A flag `-d` para passar connection string foi removida no PostgreSQL 18. O container `pub-postgres` usa PostgreSQL 18.
- **Confirmação:** `docker exec pub-backend-blue createdb --help` — sem flag `-d` listada.
- **Fix:** Substituir por `psql -d URL -c 'CREATE/DROP DATABASE'` — funciona em qualquer versão PG 15+.

### Bug 2 — GET `/restore-test/status` retornava `not_configured` mesmo com `passed` no banco

- **Sintoma:** Após o restore test passar, o GET status continuava retornando `not_configured`.
- **Causa:** `recordRepo.findOne({ where: {}, order: { lastRestoreTestAt: 'DESC' } })` — sem `NULLS LAST`, PostgreSQL ordena `DESC` com NULLs **primeiro**. Dos 11 registros em `backup_records`, 10 tinham `last_restore_test_at = NULL`. O `findOne` retornava um desses, e a linha `if (!lastRecord.lastRestoreTestAt)` retornava `NOT_CONFIGURED`.
- **Fix:** Trocar `findOne` por `createQueryBuilder('br').orderBy('br.last_restore_test_at', 'DESC', 'NULLS LAST').getOne()`.

### Bug 3 — `createQueryBuilder` não estava na tenant-unsafe allowlist

- **Sintoma:** CI falhou em `tenant:unsafe-check` — `backup-restore-test.service.ts:84`.
- **Fix:** Adicionar entrada em `tenant-unsafe-allowlist.json` com `reason: SUPER_ADMIN_GLOBAL`.

---

## Documentação Consultada

- `backend/src/modulos/backup-monitor/backup-restore-test.service.ts`
- `backend/src/modulos/backup-monitor/entities/backup-record.entity.ts`
- `backend/scripts/tenant-unsafe-allowlist.json`

---

## Arquivos Modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `backend/src/modulos/backup-monitor/backup-restore-test.service.ts` | fix | `createdb`/`dropdb` → `psql -c SQL`; `findOne ORDER BY` → `createQueryBuilder NULLS LAST` |
| `backend/scripts/tenant-unsafe-allowlist.json` | fix | Entrada `backup-restore-test.service.ts` com `SUPER_ADMIN_GLOBAL` |
| `docs/operations/ZD4-FINAL-validacao-producao.md` | docs | Checklist de validação operacional completo |

---

## Procedimento de Hotpatch (via scp + docker cp)

Como a imagem no container era só `dist/` (sem código-fonte):
1. `npm run build` local gera `dist/src/modulos/backup-monitor/backup-restore-test.service.js`
2. `scp` envia o `.js` para `/tmp/` na VM
3. `docker cp /tmp/backup-restore-test.service.js pub-backend-blue:/app/dist/.../`
4. `docker restart pub-backend-blue`
5. Container volta em ~25s com fix ativo

---

## Validação em Produção (Oracle VM 134.65.248.235)

| Métrica | Resultado |
|---------|-----------|
| Restore test status | **PASSED** |
| Duração | 4419ms |
| Backup testado | `backup_pubsystem_2026-05-30T19-59-25-653Z.sql.gz` (101KB) |
| Sanity counts | `migrations=38, tenants=12, plans=4` |
| DB temporário remanescente | ✅ Nenhum (`restore_test_*`) |
| Banco produção (`pubsystem`) | ✅ 12 tenants, intocado |
| Disco após teste | 28% (106GB livres) |
| GET `/restore-test/status` | ✅ Retorna `passed` |

---

## Ambiente da VM

| Variável | Valor |
|----------|-------|
| `BACKUP_RESTORE_TEST_ENABLED` | `true` |
| `BACKUP_RESTORE_TEST_DATABASE_URL` | `postgresql://pubuser:***@pub-postgres:5432/postgres` |
| `BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB` | `500` |
| `BACKUP_RESTORE_TEST_TIMEOUT_SECONDS` | `600` |
| `BACKUP_RESTORE_TEST_RETENTION_DAYS` | `7` |

---

## Commits desta Sessão

| Hash | Mensagem |
|------|----------|
| `b5eaa625` | fix(backup): corrigir createdb/dropdb incompativel com PostgreSQL 18 + fix GET status NULLS LAST |
| `c5d73e11` | fix(ci): adicionar backup-restore-test.service.ts na tenant-unsafe allowlist |

---

## Testes Realizados

| Teste | Resultado |
|-------|-----------|
| Backend build | ✅ exit 0 |
| Backend testes (67 suítes / 1148 testes) | ✅ |
| Restore test em produção | ✅ PASSED em 4419ms |
| CI pipeline (#542 após c5d73e11) | ✅ tenant:unsafe-check passa |

---

## Estado Final

- Restore test passa em produção com validação de sanity counts.
- GET status retorna o registro correto com `NULLS LAST`.
- Cron semanal (segunda às 3h) executará automaticamente.
- Fix permanente entrará na próxima imagem Docker via CI.

---

## Risco Residual

- Nenhum crítico. O `safeErrorMessage` no registro banco contém o erro da execução anterior ao hotpatch — informacional, não bloqueia o status `passed`.
- Próximo: ZD4.9 — UX final do cockpit de incidentes.
