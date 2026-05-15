# Relatório de Correção de Produção
## Bugs: Incidents 500 + Backup EACCES + Audit actorId

**Data:** 2026-05-15  
**Commit:** `c221d73`  
**Branch:** `main`  
**Status:** ✅ CORRIGIDO — CI/CD em andamento

---

## 1. Bug — Incidents 500 (`/super-admin/incidents?page=1&limit=20`)

### Causa Raiz
`TypeError: Cannot read properties of undefined (reading 'databaseName')`

O `findAll` em `incidents.service.ts` usava `.skip(n).take(n)` combinado com `.leftJoinAndSelect()`. O TypeORM, ao gerar o ORDER BY combined com SELECT para paginação via `skip/take` com joins, tenta resolver metadados de colunas relacionadas que ficam `undefined` na expressão composta — causando o TypeError.

Stack trace:
```
at SelectQueryBuilder.createOrderByCombinedWithSelectExpression (typeorm/.../SelectQueryBuilder.js:2143)
at SelectQueryBuilder.executeEntitiesAndRawResults
at IncidentsService.findAll (/app/dist/src/modulos/incidents/incidents.service.js:69:41)
```

### Fix
`incidents.service.ts` linha 50-51:
```ts
// ANTES (quebrado com leftJoinAndSelect)
.skip(skip)
.take(limit)

// DEPOIS
.offset(skip)
.limit(limit)
```

`.offset()/.limit()` não gera a expressão ORDER BY combined — resolve o TypeError.

---

## 2. Bug — Backup EACCES (`POST /super-admin/backups/create`)

### Causa Raiz
`BACKUP_DIR` não configurado na VM → fallback para `path.join(process.cwd(), 'backups')` = `/app/backups` → `mkdirSync('/app/backups')` falha com `EACCES: permission denied` pois o container roda como `uid=1001 (nestjs)` sem permissão de escrever em `/app`.

### Fix
1. **`backup-monitor.service.ts`** — removido fallback: `BACKUP_DIR = process.env.BACKUP_DIR || ''`
2. **`createBackup()`** — valida antes de tentar qualquer I/O:
   - `BACKUP_DIR_NOT_CONFIGURED` → 400 se vazio
   - `BACKUP_DIR_NOT_FOUND` → 400 se diretório não existe
   - `BACKUP_DIR_NOT_WRITABLE` → 400 + evento de auditoria se não tem permissão de escrita
3. **`getCurrentStatus()`** — retorna `unavailable` com mensagem explícita se `BACKUP_DIR` não configurado
4. **VM** — hotfix aplicado imediatamente:
   - `mkdir ~/pub-system/backups` (gravável pelo ubuntu/uid=1001)
   - `BACKUP_DIR=/backups` injetado no `.env`
   - Volume `-v ~/pub-system/backups:/backups` montado no container
5. **`docker-compose.micro.yml`** — `BACKUP_DIR=/backups` + volume `pub_backups`
6. **CI/CD** — cria diretório, define permissões, injeta `BACKUP_DIR` e monta volume

---

## 3. Bug Secundário — `audit_logs` coluna `actorId`

### Causa Raiz
Migration `1748200000000` adicionou coluna `actor_id` (snake_case) mas `audit-log.entity.ts` declarava `@Column() actorId` sem `name: 'actor_id'`. TypeORM tentava inserir na coluna `actorId` (camelCase) que não existe, causando:
```
column "actorId" of relation "audit_logs" does not exist
```
Mesma situação para `requestId` → coluna `request_id` no banco.

### Fix
`audit-log.entity.ts`:
```ts
@Column({ type: 'varchar', length: 255, nullable: true, name: 'actor_id' })
actorId: string;

@Column({ type: 'varchar', length: 128, nullable: true, name: 'request_id' })
requestId: string;
```

---

## Validação

| Critério | Resultado |
|---|---|
| TSC backend | ✅ 0 erros |
| Testes backend | ✅ 675/675 (45 suites, +5 novos) |
| Hotfix VM | ✅ Backend UP, volume montado |
| CI/CD push | ✅ main → build + deploy em andamento |

### Novos testes adicionados
- `backup-monitor.spec.ts`: BACKUP_DIR vazio → `unavailable`, createBackup NOT_CONFIGURED, NOT_FOUND, NOT_WRITABLE
- `incidents.spec.ts`: `offset/limit` chamados com valores corretos na paginação

---

## Comandos de Validação Pós-Deploy

```bash
# 1. Incidents — deve retornar 200 com items/total
curl -s "https://api.pubsystem.com.br/super-admin/incidents?page=1&limit=20" \
  -H "Authorization: Bearer <TOKEN>" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('total'), 'items:', len(d.get('items',[])))"

# 2. Backup status — deve retornar status != unavailable com BACKUP_DIR=/backups
curl -s "https://api.pubsystem.com.br/super-admin/backups/status" \
  -H "Authorization: Bearer <TOKEN>" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('status'), d.get('backupDir'))"

# 3. Audit log — verificar que inserts não falham mais
docker logs pub-backend 2>&1 | grep "actorId" | wc -l  # deve ser 0 após fix
```
