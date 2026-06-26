# Relatório Sprint 3.8.2 — Auditoria Forense do Backup RC1

**Data:** 2026-06-26  
**Categoria:** [FORENSE] [BACKUP] [PRODUÇÃO] [SEM ALTERAÇÃO DE CÓDIGO]  
**Escopo:** auditoria documental e de código. Nenhuma correção aplicada.

---

## Objetivo

Identificar onde e por que endpoints operacionais de backup falham após o deploy RC1:

- `GET /super-admin/backups/status` → 200
- `GET /super-admin/backups/records` → 200
- `GET /super-admin/backups/events` → 200
- `POST /super-admin/backups/create` → 500
- `POST /super-admin/backups/scan` → 500
- `POST /super-admin/backups/records/:id/validate` → 500
- Frontend/BFF registra: `Proxy error: fetch failed`

---

## Metodologia

1. Inventário completo de `docs/**/*.md`.
2. Leitura dirigida dos documentos obrigatórios e correlatos:
   - `docs/current/*`
   - `docs/architecture/*`
   - `docs/architecture/adr/*`
   - `docs/adr/*`
   - `docs/backend/*`
   - `docs/sessions/*`
   - `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_RELEASE_READINESS_RC1.md`
   - `docs/infra/backup-e-restore.md`
   - `docs/infra/auditoria-modulo-backups-super-admin.md`
   - `docs/architecture/MASTER_ARCHITECTURE.md`
   - `docs/architecture/SAFE_CHANGE_GUIDE.md`
3. Confirmação no código, compose, Dockerfile, proxy Next, frontend e histórico Git.
4. Sem execução de backup, restore, alteração de VM ou mudança de código.

---

## Arquitetura

```text
Usuário Super Admin
  ↓
Frontend /super-admin/backups
  frontend/src/app/(protected)/super-admin/backups/page.tsx
  ↓
Service frontend
  frontend/src/services/superAdminBackupService.ts
  ↓
Axios API client
  frontend/src/services/api.ts
  baseURL browser = /api/proxy
  ↓
Next BFF Proxy
  frontend/src/app/api/proxy/[...path]/route.ts
  fetch(API_URL_SERVER + rota)
  ↓
Nginx/API pública
  infra/nginx/backend-blue-green.conf.example
  proxy_read_timeout 30s
  ↓
Nest Controller
  backend/src/modulos/backup-monitor/backup-monitor.controller.ts
  ↓
BackupMonitorService / BackupRestoreTestService
  ↓
TypeORM repositories
  backup_records
  backup_validation_events
  audit_logs
  incidents/alerts quando aplicável
  ↓
Filesystem /backups
  volume host: ~/pub-system/backups
  container: /backups
  ↓
Binários externos quando operacional
  pg_dump, psql, gunzip/gzip/zlib
  ↓
PostgreSQL
  container pub-postgres
```

---

## Rotas

Evidência: `backend/src/modulos/backup-monitor/backup-monitor.controller.ts`.

| Rota | Método | Linha | Service chamado | Natureza |
|---|---:|---:|---|---|
| `/super-admin/backups/status` | GET | 35 | `getCurrentStatus()` | leitura FS + upsert eventual |
| `/super-admin/backups` | GET | 42 | `listBackupRecords()` | banco |
| `/super-admin/backups/records` | GET | 42 | `listBackupRecords()` | banco |
| `/super-admin/backups/records/:id` | GET | 49 | `getBackupRecordView()` | banco |
| `/super-admin/backups/create` | POST | 60 | `createBackup()` | FS + `pg_dump` + gzip + hash + banco |
| `/super-admin/backups/scan` | POST | 82 | `scanBackupDirectory()` | FS + hash + banco + audit/incidents/alerts |
| `/super-admin/backups/cleanup/preview` | POST | 152 | `previewCleanup()` | banco/FS |
| `/super-admin/backups/cleanup/execute` | POST | 174 | `executeCleanup()` | exclusão FS + banco |
| `/super-admin/backups/:id` | DELETE | 205 | `deleteBackup()` | exclusão FS + banco |
| `/super-admin/backups/records/:id/validate` | POST | 261 | `validateBackupFile()` | FS + checksum + gzip completo + banco |
| `/super-admin/backups/events` | GET | 294 | `listValidationEvents()` | banco |
| `/super-admin/backups/restore-test/status` | GET | 301 | `getLastResult()` | banco |
| `/super-admin/backups/restore-test/run` | POST | 308 | `runRestoreTest()` | `psql`/`pg_restore`/`gunzip` + banco |
| `/super-admin/backups/restore-test/events` | GET | 361 | `listValidationEvents()` | banco |
| `/super-admin/backups/:id` | GET | 371 | `getBackupRecordView()` | banco |

Todos os endpoints existem. O controller usa `@Controller()`, `@UseGuards(JwtAuthGuard)` e `@SkipTenantGuard()` no nível da classe, e valida `cargo === SUPER_ADMIN` em `checkSuperAdmin`.

---

## Fluxo completo

### GET status

1. Frontend chama `superAdminBackupService.getBackupStatus()`.
2. `api.ts` envia para `/api/proxy/super-admin/backups/status`.
3. BFF chama `fetch(targetUrl)`.
4. Controller chama `BackupMonitorService.getCurrentStatus()`.
5. Service lê `BACKUP_DIR`, lista arquivos, calcula dados básicos e persiste eventos apenas em estados críticos.

Evidências:

- `frontend/src/services/superAdminBackupService.ts:199` chama `api.get('/super-admin/backups/status')`.
- `frontend/src/services/api.ts:17-18` usa `/api/proxy` no browser.
- `frontend/src/app/api/proxy/[...path]/route.ts:117-122` executa `fetch(targetUrl)`.
- `backend/src/modulos/backup-monitor/backup-monitor.controller.ts:35-38` chama `getCurrentStatus()`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:127-129` lê `BACKUP_DIR`, `BACKUP_MAX_AGE_HOURS`, `BACKUP_MIN_SIZE_BYTES`.

### POST create

1. Frontend chama `superAdminBackupService.createBackup()`.
2. BFF encaminha `POST`.
3. Controller registra auditoria e chama `BackupMonitorService.createBackup()`.
4. Service valida `BACKUP_DIR`, permissão de escrita, `pg_dump --version`, variáveis DB.
5. Executa `pg_dump`, compacta com `zlib.createGzip`, grava `.tmp`, valida gzip completo, gera SHA-256, renomeia, grava `.sha256`, atualiza banco e executa scan.

Evidências:

- `frontend/src/services/superAdminBackupService.ts:220-223`.
- `backend/src/modulos/backup-monitor/backup-monitor.controller.ts:60-75`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:477-518`: valida `BACKUP_DIR`, escrita, `pg_dump`, `DB_PASSWORD`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:531-544`: `execFile('pg_dump')`, pipe para gzip e arquivo.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:585-622`: valida gzip, checksum e move `.tmp`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:642`: roda `scanBackupDirectory()` após criar.

### POST scan

1. Frontend chama `scanBackups()`.
2. Controller registra `BACKUP_SCAN_REQUESTED`.
3. Service lista diretório, reconcilia registros ausentes, calcula checksum dos arquivos físicos, salva eventos e chama `getCurrentStatus()`.

Evidências:

- `frontend/src/services/superAdminBackupService.ts:225-228`.
- `backend/src/modulos/backup-monitor/backup-monitor.controller.ts:82-147`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:299-411`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:379`: `computeSha256(filePath)`.

### POST validate

1. Frontend chama `validateBackupRecord(id)`.
2. Controller busca registro, valida `basename`, chama `validateBackupFile(safeName)`.
3. Service calcula SHA-256 e, para `.sql.gz`, descomprime o gzip inteiro para validar CRC/footer.

Evidências:

- `frontend/src/services/superAdminBackupService.ts:252-255`.
- `backend/src/modulos/backup-monitor/backup-monitor.controller.ts:261-286`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:664-735`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:727-729`: `.sql.gz` chama `validateGzipFile`.
- `backend/src/modulos/backup-monitor/backup-monitor.service.ts:1245-1287`: `zlib.createGunzip` consome o arquivo inteiro.

---

## Diferença entre GET e POST

| Comparação | GET | POST operacional |
|---|---|---|
| BFF | mesmo proxy | mesmo proxy |
| Controller | mesmo guard | mesmo guard |
| Banco | leitura/listagem | escrita em audit/eventos/registros |
| Filesystem | leitura leve/listagem | leitura pesada, escrita, rename, delete ou hash |
| Binário externo | não | `pg_dump`, `psql`, `gunzip` em alguns fluxos |
| Tempo esperado | curto | potencialmente longo |
| Risco de timeout/reset | baixo | alto |

O ponto de divergência crítico não é autenticação, decorator, rota ou frontend. É o tempo e a natureza operacional após o BFF chamar o backend.

---

## Linha exata onde o erro observado nasce

O texto `Proxy error: fetch failed` é criado no BFF Next:

- `frontend/src/app/api/proxy/[...path]/route.ts:117-122`: `fetch(targetUrl, ...)`.
- `frontend/src/app/api/proxy/[...path]/route.ts:145-149`: captura erro e monta `Proxy error: ${error.message}`.
- `frontend/src/app/api/proxy/[...path]/route.ts:151`: loga `[BFF Proxy] method=... error=...`.

Conclusão: quem lança a mensagem observada é o **Next BFF Proxy**, não a página React e não o `BackupMonitorController`.

Importante: se o backend Nest respondesse HTTP 400/500 normalmente, o BFF encaminharia `response.status` e `response.text()` em `route.ts:127-134`. Como a mensagem é `Proxy error: fetch failed`, a falha ocorre antes de o BFF receber uma resposta HTTP utilizável do backend.

---

## Proxy

O proxy BFF tem timeout próprio de 55s:

- `frontend/src/app/api/proxy/[...path]/route.ts:111-113`: aborta após 55s.
- Se esse timeout disparasse, a mensagem seria `Proxy timeout ao enviar requisição — o backend não respondeu a tempo` em `route.ts:147-149`.

Portanto, `Proxy error: fetch failed` indica erro de rede/conexão/reset antes do timeout explícito do BFF.

Na configuração blue-green de API:

- `infra/nginx/backend-blue-green.conf.example:66`: `proxy_read_timeout 30s`.
- `infra/nginx/backend-blue-green.conf.example:94-105`: `location /` proxy para o upstream backend.

Isso é menor que o timeout do BFF. Para operações de backup que demoram mais de 30s, o Nginx pode encerrar a leitura antes do BFF, causando `fetch failed` no BFF.

---

## Docker

Produção usa:

- `docker-compose.micro.yml:51-53`: `dockerfile: Dockerfile.micro`.
- `backend/Dockerfile.micro:27-28`: instala `wget postgresql-client`.

Logo, a causa antiga `spawn pg_dump ENOENT` está corrigida no código atual. Evidência histórica:

- `docs/sessions/2026-05-15/RELATORIO_SESSAO_BACKUP_GLOBAL_PG_DUMP.md`: documenta a falha antiga `spawn pg_dump ENOENT`.
- O mesmo relatório registra que `Dockerfile.micro` passou a instalar `postgresql-client`.

Dependências Docker/FS atuais:

- `docker-compose.micro.yml:65-69`: backend usa `DB_HOST=postgres`, `DB_PORT=5432`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`.
- `docker-compose.micro.yml:80`: `BACKUP_DIR=/backups`.
- `docker-compose.micro.yml:132-137`: volume `pub_backups` bind em `${HOME}/pub-system/backups`.
- `docs/infra/backup-e-restore.md`: caminho oficial host `~/pub-system/backups`, container `/backups`.

Não há uso de `docker exec`, `docker cp`, `docker inspect` ou `docker compose` dentro do módulo Nest de backup. Esses comandos existem nos scripts operacionais, não no fluxo HTTP do controller.

---

## Filesystem

Paths usados pelo módulo:

| Path | Origem | Tipo | Evidência |
|---|---|---|---|
| `BACKUP_DIR` | env | obrigatório para operação | `backup-monitor.service.ts:127`, `477-481` |
| `/backups` | compose produção | absoluto no container | `docker-compose.micro.yml:80` |
| `${HOME}/pub-system/backups` | volume host | dependente da VM | `docker-compose.micro.yml:132-137` |
| `.write_test` | runtime | teste de escrita | `backup-monitor.service.ts:493-496` |
| `*.tmp` | runtime | arquivo temporário | `backup-monitor.service.ts:522-523` |
| `*.sha256` | runtime | checksum auxiliar | `backup-monitor.service.ts:625-629` |

Problemas possíveis:

- diretório ausente → backend deveria retornar 400 `BACKUP_DIR_NOT_FOUND`;
- sem escrita → backend deveria retornar 400 `BACKUP_DIR_NOT_WRITABLE`;
- arquivos grandes → hash/gzip completo podem exceder timeout de proxy.

Como o erro observado é `fetch failed`, não há evidência de resposta HTTP 400 estruturada chegando ao BFF.

---

## Variáveis

Variáveis usadas pelo módulo:

| Variável | Obrigatória? | Fallback | Impacto |
|---|---:|---|---|
| `BACKUP_DIR` | sim para POST create/scan/validate | `''` | sem ela, POST create retorna 400; GET status `unavailable` |
| `BACKUP_MAX_AGE_HOURS` | não | `24` | classificação status |
| `BACKUP_MIN_SIZE_BYTES` | não | `1024` | validação de arquivo |
| `DB_HOST` | sim no app | `localhost` no service | alvo do `pg_dump` |
| `DB_PORT` | sim no app | `5432` no service | alvo do `pg_dump` |
| `DB_USER` | sim no app | `pubuser` no service | usuário `pg_dump` |
| `DB_PASSWORD` | sim no app | `''` | sem senha, `createBackup` lança erro |
| `DB_DATABASE` | sim no app | `pubsystem` no service | banco do `pg_dump` |
| `DATABASE_URL` | não | `''` | usada só em segurança do restore test |
| `BACKUP_RESTORE_TEST_ENABLED` | não | false | habilita restore test |
| `BACKUP_RESTORE_TEST_DATABASE_URL` | só se restore test ativo | `''` | alvo de restore isolado |
| `BACKUP_RESTORE_TEST_TIMEOUT_SECONDS` | não | `300` no service | timeout de restore |
| `BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB` | não | `512` | limite restore |
| `BACKUP_RESTORE_TEST_RETENTION_DAYS` | não | `7` | retenção restore |

Variável frontend/proxy:

| Variável | Evidência | Impacto |
|---|---|---|
| `API_URL_SERVER` | `frontend/src/lib/bff-config.ts` | URL usada pelo BFF |
| `NEXT_PUBLIC_API_URL` | docs e sockets | não é usada por `superAdminBackupService` no browser |

---

## Fetch interno

No módulo Nest de backup não há `fetch()`, `HttpService`, `axios` ou `undici`.

O fetch relevante está no BFF:

- `frontend/src/app/api/proxy/[...path]/route.ts:117-122`.

Destino:

- `frontend/src/lib/bff-config.ts`: `BACKEND_URL = process.env.API_URL_SERVER || 'http://localhost:3000'`.
- `docs/deploy/env-frontend.md`: produção esperada `API_URL_SERVER=https://api.pubsystem.com.br`.

Portanto o `fetch failed` é fetch interno do Next BFF para a API pública/backend, não fetch dentro do `BackupService`.

---

## Banco

Tabelas do módulo:

- `backup_records`
- `backup_validation_events`

Evidência documental:

- `docs/database/schema.md` documenta `backup_records` e `backup_validation_events`.

Diferença:

- GET records/events: leitura paginada no banco.
- POST scan/create/validate: grava eventos, altera registros e em alguns casos integra audit/incidents/alerts.

Não há evidência de banco como causa primária do `fetch failed`, porque erro de banco no Nest deveria retornar resposta HTTP normal via exception filter, não erro de fetch no BFF.

---

## Histórico Git

Últimos commits relevantes:

- `6987fecc` — 2026-06-17 — `fix(backup-monitor): corrige falso positivo no scan de backups`.
- `18734760` — `fix(backup): corrige criação de backup manual - validação gzip + checksum`.
- `8cdfc749` — `fix(backup): instalar postgresql-client no container e melhorar robustez do createBackup`.
- RC1 documentado em 2026-06-25 não altera `docker-compose.micro.yml` nem módulo backup.

Evidência RC1:

- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_RELEASE_READINESS_RC1.md` lista alterações de backend/frontend da release e afirma `docker-compose.micro.yml` sem alteração nesta sprint.

Conclusão: pelo histórico local, a falha de backup é mais provavelmente problema operacional/infra/timeout exposto após RC1, não regressão direta de código da Sprint 3.8.

---

## Classificação final

Classificação obrigatória principal:

- [x] Timeout

Classificações secundárias por probabilidade:

- [x] Proxy
- [x] Filesystem
- [x] Shell
- [ ] Regressão de código
- [ ] Configuração da VM
- [ ] Configuração Docker
- [ ] Variável de ambiente
- [ ] Fetch interno
- [ ] Serviço externo
- [ ] Banco
- [ ] Permissões
- [ ] Outro

---

## Hipóteses e probabilidades

| Hipótese | Probabilidade | Evidências | Impacto | Complexidade da correção |
|---|---:|---|---|---|
| Nginx/API encerra conexão de POST operacional por timeout menor que o BFF | 55% | BFF gera `Proxy error: fetch failed`; BFF timeout é 55s; blue-green Nginx tem `proxy_read_timeout 30s`; POSTs fazem I/O pesado; GETs curtos funcionam | Quebra create/scan/validate via painel | Baixa: alinhar timeouts e/ou assíncronizar operações |
| Operações excedem tempo por gzip/hash/pg_dump/scan em arquivos grandes | 25% | `createBackup` roda `pg_dump`, gzip, checksum e scan; `validateBackupFile` descomprime gzip completo; `scan` calcula SHA-256 | Mesmo efeito: conexão reset antes de resposta | Média: job assíncrono, progress polling, evitar hash síncrono em request |
| Backend fecha conexão por erro operacional durante shell/FS | 10% | POSTs usam `pg_dump`, escrita em `/backups`, `zlib`; GETs não | 500/fetch failed se processo reiniciar/resetar | Média: confirmar logs `pub-backend` e eventos |
| Configuração de `API_URL_SERVER`/proxy incorreta somente para POST | 5% | BFF depende de `API_URL_SERVER`; porém GETs pelo mesmo caminho funcionam | Quebra seletiva improvável | Baixa se env incorreta; evidência fraca |
| Regressão de código RC1 | 5% | RC1 não alterou backup/compose; último backup commit é 2026-06-17 | Possível apenas se deploy levou mudança anterior não validada operacionalmente | Variável |

---

## Conclusão

### Onde exatamente quebra

O erro observado quebra no **Next BFF Proxy**, na chamada:

- `frontend/src/app/api/proxy/[...path]/route.ts:117-122`.

A mensagem é montada em:

- `frontend/src/app/api/proxy/[...path]/route.ts:145-149`.

### Quem lança `fetch failed`

Quem lança a resposta vista pelo frontend é o **BFF Proxy Next**, ao capturar um erro do `fetch()` server-side. O frontend apenas exibe/propaga o erro retornado; o backend Nest não gera literalmente `Proxy error: fetch failed`.

### Origem provável

A origem mais provável é **infra/proxy/timeout**: operações POST do backup demoram ou mantêm conexão ocupada tempo suficiente para o Nginx/API encerrar a conexão antes do BFF receber resposta. A configuração blue-green tem `proxy_read_timeout 30s`, menor que o timeout do BFF de 55s.

### Regressão RC1 ou problema antigo

Mais provável problema antigo/operacional exposto no RC1, não regressão direta da RC1:

- O relatório RC1 de 2026-06-25 não altera backup nem `docker-compose.micro.yml`.
- Última alteração local no módulo backup é `6987fecc` de 2026-06-17.

### Menor correção possível

Sem aplicar correção nesta auditoria, a menor correção provável para restaurar o módulo sem afetar demais módulos é:

1. Confirmar em produção o tempo exato e logs:
   - BFF log `[BFF Proxy] method=POST path=super-admin/backups/... error=fetch failed`.
   - Nginx `upstream timed out`, `connection reset`, `prematurely closed connection`.
   - Backend `pub-backend` durante o POST.
2. Alinhar timeout do proxy da API para operações de backup, no mínimo acima do BFF ou com rota específica:
   - `proxy_read_timeout` e `proxy_send_timeout` maiores que o tempo esperado do backup.
3. Correção robusta posterior: transformar `create`, `scan`, `validate` e restore em jobs assíncronos com retorno imediato e polling de status/eventos.

---

## Próxima Sprint

1. Coletar logs de produção no momento do POST:
   - Vercel function logs do BFF.
   - Nginx error/access logs de `api.pubsystem.com.br`.
   - `docker logs pub-backend`.
2. Executar medição controlada:
   - `POST /super-admin/backups/scan`
   - `POST /super-admin/backups/records/:id/validate`
   - `POST /super-admin/backups/create`
3. Se confirmado timeout/reset:
   - hotfix infra mínimo de timeout para API backup;
   - depois redesenhar operações longas como job assíncrono.
4. Adicionar smoke operacional pós-deploy para backup:
   - status;
   - scan;
   - validação de um arquivo pequeno;
   - create apenas em janela controlada.

---

## Critério de sucesso da auditoria

- Onde quebra: BFF `fetch(targetUrl)` em `frontend/src/app/api/proxy/[...path]/route.ts:117-122`.
- Quem lança `fetch failed`: Next BFF Proxy em `route.ts:145-149`.
- Origem: proxy/infra/timeout antes de resposta HTTP do backend.
- Regressão RC1: improvável; alterações de backup precedem RC1 e RC1 não alterou backup/compose.
- Menor correção: confirmar logs e alinhar timeout do proxy para operações de backup; solução estrutural via jobs assíncronos.

