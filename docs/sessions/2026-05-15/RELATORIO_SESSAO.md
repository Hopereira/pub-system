# Relatório de Sessão — 2026-05-15

**Data:** 15 de Maio de 2026  
**Status final:** ✅ Corrigido e validado em produção

---

## 1. Situação Inicial

Dois endpoints de produção com falha crítica:

- `GET /super-admin/incidents?page=1&limit=20` → **HTTP 500** em produção
- `POST /super-admin/backups/create` → **EACCES: permission denied**

Adicionalmente, toda operação que gravava em `audit_logs` (criação de incident, backup, suporte) falhava silenciosamente com `column "actorId" of relation "audit_logs" does not exist`.

---

## 2. Documentação Consultada

| Documento | Informação relevante |
|-----------|----------------------|
| `backend/src/modulos/incidents/incidents.service.ts` | `findAll` com `skip/take + leftJoinAndSelect` |
| `backend/src/modulos/backup-monitor/backup-monitor.service.ts` | Fallback `BACKUP_DIR` para `/app/backups` |
| `backend/src/modulos/audit/entities/audit-log.entity.ts` | `actorId` sem `name: 'actor_id'` |
| `backend/src/database/migrations/1747700000000-AddRequestIdSeveritySourceToAuditLogs.ts` | Coluna criada como `request_id` |
| `backend/src/database/migrations/1748200000000-AuditLogSuperAdminFields.ts` | Coluna criada como `actor_id` |
| `docker-compose.micro.yml` | Sem volume de backup e sem `BACKUP_DIR` |
| `.github/workflows/ci.yml` | `docker run` sem volume `/backups` |

---

## 3. Diagnóstico

### Bug 1 — Incidents HTTP 500
**Stack trace produção:**
```
TypeError: Cannot read properties of undefined (reading 'databaseName')
  at SelectQueryBuilder.createOrderByCombinedWithSelectExpression
  at IncidentsService.findAll (/app/dist/.../incidents.service.js:69)
```
**Causa raiz:** TypeORM `skip()/take()` combinado com `leftJoinAndSelect()` tenta gerar uma expressão `ORDER BY combined` que internamente acessa metadados de coluna de uma relação joined. Quando a relação existe mas o metadata interno não está resolvido naquele contexto de sub-query, o objeto fica `undefined`.  
**Fix:** Substituir `.skip(n).take(n)` por `.offset(n).limit(n)` — estes não geram a expressão combined problemática.

### Bug 2 — Backup EACCES
**Log produção:**
```
EACCES: permission denied, mkdir '/app/backups'
```
**Causa raiz:** `BACKUP_DIR` não configurado no container → fallback `path.join(process.cwd(), 'backups')` = `/app/backups` → container uid=1001 (nestjs) não tem permissão de escrever em `/app`.  
**Fix:** Remover fallback. `BACKUP_DIR = process.env.BACKUP_DIR || ''`. Validar `NOT_CONFIGURED / NOT_FOUND / NOT_WRITABLE` antes de qualquer I/O. Montar volume `~/pub-system/backups:/backups` e injetar `BACKUP_DIR=/backups`.

> **Descoberta durante CI:** `/opt` é read-only na VM Oracle. Ajustado para `~/pub-system/backups`.

### Bug 3 — Audit `actorId` coluna inexistente
**Log produção:**
```
QueryFailedError: column "actorId" of relation "audit_logs" does not exist
```
**Causa raiz:** Migrations criaram colunas `actor_id` e `request_id` (snake_case), mas `audit-log.entity.ts` declarava `@Column() actorId` e `@Column() requestId` sem mapeamento explícito. TypeORM usou o nome da propriedade literal, que não existe no banco.  
**Fix:** Adicionar `name: 'actor_id'` e `name: 'request_id'` nos `@Column` correspondentes.

---

## 4. Correções Aplicadas

| Arquivo | Mudança | Por quê |
|---------|---------|---------|
| `backend/src/modulos/incidents/incidents.service.ts` | `.skip(skip).take(limit)` → `.offset(skip).limit(limit)` | Evita TypeError no TypeORM com `leftJoinAndSelect` |
| `backend/src/modulos/audit/entities/audit-log.entity.ts` | `@Column({ name: 'actor_id' })` e `@Column({ name: 'request_id' })` | Alinha entity com colunas snake_case criadas pelas migrations |
| `backend/src/modulos/backup-monitor/backup-monitor.service.ts` | Remove fallback `/app/backups`; valida `NOT_CONFIGURED`, `NOT_FOUND`, `NOT_WRITABLE` antes de I/O | Retorna erro 400 claro em vez de EACCES 500 |
| `backend/src/modulos/backup-monitor/backup-monitor.controller.ts` | Re-lança `HttpException` sem re-wrap | `BadRequestException` do service chega intacta ao cliente |
| `backend/src/modulos/backup-monitor/tests/backup-monitor.spec.ts` | +4 testes: `BACKUP_DIR` vazio → unavailable, `NOT_CONFIGURED`, `NOT_FOUND`, `NOT_WRITABLE` | Cobertura dos novos casos de guarda |
| `backend/src/modulos/incidents/tests/incidents.spec.ts` | Mock `skip/take` → `offset/limit`; +1 teste verificando `offset(20).limit(20)` | Testa que paginação usa a chamada correta |
| `docker-compose.micro.yml` | `BACKUP_DIR=/backups` + volume `pub_backups` com `device: ${HOME}/pub-system/backups` | Backup persistente fora do container |
| `.github/workflows/ci.yml` | `mkdir ~/pub-system/backups`; `set_env BACKUP_DIR /backups`; `-v ~/pub-system/backups:/backups` no `docker run` | Garante volume gravável a cada deploy (sem sudo, sem `/opt`) |
| `env.micro.example` | Seção `BACKUP_DIR` documentada com orientação de produção | Evita nova omissão em futuras instâncias |

---

## 5. Testes Realizados

| Teste | Resultado |
|-------|-----------|
| `npx jest backup-monitor.spec incidents.spec --no-coverage` | ✅ 51/51 passando |
| `npx jest --no-coverage` (suite completa) | ✅ 675/675 passando, 45 suites |
| `npx tsc --noEmit` (backend) | ✅ 0 erros |
| CI/CD pipeline `2f8436e` | ✅ Deploy to Staging: success |
| `GET /super-admin/incidents?page=1&limit=20` em produção | ✅ HTTP 200, items retornados |
| `GET /super-admin/backups/status` em produção | ✅ `status: critical` (sem backups ainda), `backupDir: /backups` |
| `audit_logs` erros `actorId` | ✅ 0 erros desde restart |

---

## 6. Commits da Sessão

| Hash | Mensagem |
|------|---------|
| `c221d73` | `fix: incidents 500 + backup EACCES + audit actorId column mismatch` |
| `2f8436e` | `fix(ci): usar ~/pub-system/backups em vez de /opt (read-only fs na VM)` |

---

## 7. Estado Final

- ✅ `GET /super-admin/incidents` retorna HTTP 200 com paginação correta
- ✅ `BACKUP_DIR=/backups` configurado, volume montado em `~/pub-system/backups`
- ✅ `POST /super-admin/backups/create` retorna 400 com código claro se dir não configurado/não existe/sem permissão
- ✅ `audit_logs` — INSERT com `actor_id`/`request_id` corretos, sem erros
- ✅ 675 testes passando
- ✅ TSC 0 erros
- ✅ CI/CD pipeline verde

---

## 8. Risco Residual / Próximas Ações

| Item | Prioridade | Observação |
|------|------------|------------|
| Criar primeiro backup manual | Alta | `POST /super-admin/backups/create` — status `critical` por ausência de arquivo |
| Agendar backup automático | Média | Cron job ou GitHub Actions schedule para backup diário |
| Confirmar que `pub_backups` Docker Compose volume funciona em re-deploy com `docker-compose` | Média | `device: ${HOME}/pub-system/backups` — testar se `$HOME` expande no compose |
| Adicionar alerta Sentry para `BACKUP_DIR_NOT_CONFIGURED` | Baixa | Já captura via `recordValidationEvent`, mas sem alerta push |

---

## Checklist Final Protocolo

- [x] Relatório de sessão criado (`docs/sessions/2026-05-15/RELATORIO_SESSAO.md`)
- [x] Código sem `console.log` — sem nenhum introduzido
- [x] Sem hardcoded URLs ou secrets
- [x] Tenant isolation não afetada — incidents e audit são entidades globais de super admin
- [x] Testes passam: 675/675
- [x] TSC: 0 erros
- [x] Commit messages descrevem PORQUÊ (não só O QUÊ)
- [x] Error messages claras — códigos `BACKUP_DIR_NOT_CONFIGURED`, `NOT_FOUND`, `NOT_WRITABLE` sem stack trace
- [x] Nenhum TODO/FIXME introduzido
