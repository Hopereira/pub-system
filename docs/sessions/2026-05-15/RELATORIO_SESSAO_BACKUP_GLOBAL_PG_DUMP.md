# Relatório de Sessão — Correção do Backup Global (pg_dump ENOENT)

**Data:** 2026-05-15  
**Área:** Super Admin > Backups (`/super-admin/backups`)  
**Tipo:** Fix de infraestrutura + melhoria de robustez do serviço  

---

## Objetivo

Corrigir falha no backup global do Super Admin causada por ausência do binário `pg_dump` no container backend.

---

## Erro observado

- **Tela:** `/super-admin/backups`
- **Endpoint:** `POST /super-admin/backups/create`
- **Erro:** `spawn pg_dump ENOENT`
- **Status HTTP:** 400
- **Sintoma adicional:** 2 arquivos `.sql.gz` vazios no diretório `/backups`

```json
{
  "statusCode": 400,
  "message": "Backup falhou: pg_dump falhou: spawn pg_dump ENOENT",
  "path": "/super-admin/backups/create"
}
```

---

## Causa raiz

O **Stage 2 (production)** de `Dockerfile.micro` e `Dockerfile.prod` instalava apenas `wget`, sem `postgresql-client`. O Alpine não inclui `pg_dump` por padrão — o binário simplesmente não existia no container, gerando `ENOENT` ao tentar executar `execFile('pg_dump', ...)`.

---

## Arquivos alterados

| Arquivo | Alteração | Motivo |
|---------|-----------|--------|
| `backend/Dockerfile.micro` | `apk add --no-cache wget` → `apk add --no-cache wget postgresql-client` | Instalar `pg_dump` no container |
| `backend/Dockerfile.prod` | Idem (Stage 2) | Garantir binário em ambos os Dockerfiles |
| `backend/src/modulos/backup-monitor/backup-monitor.service.ts` | `assertPgDumpAvailable()` + `safeUnlink()` + validação de tamanho final + try/catch no bloco dump | Erro estruturado + cleanup de arquivos parciais |
| `backend/src/modulos/backup-monitor/tests/backup-monitor.spec.ts` | +5 novos testes, mock de `child_process` | Cobrir PG_DUMP_NOT_FOUND, BACKUP_FAILED, BACKUP_EMPTY_FILE |
| `docs/infra/backup-e-restore.md` | Caminhos `~/backups` → `~/pub-system/backups`, seção requisito pg_dump | Documentação correta |
| `docs/operations/PRODUCTION_OPERATIONS.md` | Seção "Requisito: pg_dump no container backend" + limpeza de vazios | Runbook atualizado |

---

## Melhorias de robustez adicionadas

### 1. `assertPgDumpAvailable()`

Antes de criar qualquer arquivo, verifica se `pg_dump --version` funciona. Se não, retorna erro estruturado:

```json
{
  "code": "PG_DUMP_NOT_FOUND",
  "message": "pg_dump não encontrado no container backend. Instale postgresql-client na imagem Docker e faça novo deploy."
}
```

### 2. `safeUnlink()`

Helper que remove o arquivo parcial em qualquer caminho de erro. Nunca lança exceção — loga warning e prossegue.

### 3. Validação de tamanho final

Após o dump concluir sem erro, verifica `stat.size`. Se for 0:
- Remove o arquivo
- Registra evento `backup_failed` crítico
- Retorna `BACKUP_EMPTY_FILE` (nunca registra como `backup_created`)

### 4. Novos códigos de erro estruturados

| Código | Situação |
|--------|----------|
| `PG_DUMP_NOT_FOUND` | Binário ausente no container |
| `BACKUP_FAILED` | pg_dump falhou mid-stream (auth, rede, etc.) |
| `BACKUP_EMPTY_FILE` | Dump concluiu mas arquivo tem 0 bytes |
| `BACKUP_DIR_NOT_CONFIGURED` | `BACKUP_DIR` não definido (existia antes) |
| `BACKUP_DIR_NOT_FOUND` | Diretório não existe (existia antes) |
| `BACKUP_DIR_NOT_WRITABLE` | Sem permissão de escrita (existia antes) |

---

## Validações realizadas

| Comando | Resultado |
|---------|-----------|
| `npx tsc --noEmit` (backend) | ✅ 0 erros |
| `npx jest --testPathPattern="backup-monitor"` | ✅ 29/29 passando |
| `npx jest --no-coverage` (suite completa) | ✅ 678/678 passando (45 suites) |

---

## Validação Docker obrigatória (CI runner ou ambiente local)

```bash
docker build -f backend/Dockerfile.micro -t pub-backend-backup-test ./backend
docker run --rm pub-backend-backup-test sh -lc "pg_dump --version"
# Esperado: pg_dump (PostgreSQL) 17.x
```

---

## Validação pós-deploy em produção

Após deploy via CI/CD:

```bash
ssh ubuntu@134.65.248.235
docker exec -it pub-backend sh -lc "pg_dump --version"
docker exec -it pub-backend sh -lc "test -w /backups && echo BACKUPS_WRITABLE"
docker exec -it pub-backend sh -lc "ls -lh /backups"
```

Depois acessar `https://www.pubsystem.com.br/super-admin/backups` e clicar **Criar Backup**.

Resultado esperado:
- `POST /super-admin/backups/create` retorna 201
- Arquivo `.sql.gz` com tamanho > 0 aparece no diretório
- Monitor deixa de mostrar status crítico após scan

### Limpeza dos arquivos vazios existentes

```bash
# Inspecionar
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -print

# Deletar (somente se confirmados como falhas)
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -delete

# Rodar scan para atualizar registros no banco
# POST /super-admin/backups/scan
```

---

## Validação pós-deploy em produção — 2026-05-15T14:17 UTC

Deploy via CI/CD (commit `8cdfc74`) concluído com **success**. Validação executada diretamente na Oracle VM `134.65.248.235`:

| Verificação | Resultado |
|-------------|-----------|
| `pg_dump --version` | `pg_dump (PostgreSQL) 18.4` ✅ |
| Volume `/backups` gravável | `BACKUPS_WRITABLE` ✅ |
| 3 arquivos vazios de falhas anteriores removidos | ✅ |
| `POST /super-admin/backups/scan` | `{"scanned":0,"created":0,"updated":0,"skipped":0,"status":"critical"}` ✅ |
| `POST /super-admin/backups/create` | **201** — `backup_pubsystem_2026-05-15T14-17-11-760Z.sql.gz` (87.341 bytes = 86K) ✅ |
| `GET /super-admin/backups/status` | `"status":"ok"` ✅ |
| `isEmpty: false` / `isRecent: true` / `isReadable: true` | ✅ |
| `totalFiles:1` / `validFiles:1` / `emptyFiles:0` | ✅ |

**Conclusão: `spawn pg_dump ENOENT` eliminado. Backup global funcional em produção.**

---

## Estado final

| Item | Status |
|------|--------|
| `pg_dump` disponível no container | ✅ CONFIRMADO em produção |
| `spawn pg_dump ENOENT` eliminado | ✅ CONFIRMADO em produção |
| Arquivo parcial removido em falha | ✅ |
| Arquivo vazio não registrado como sucesso | ✅ |
| Erro estruturado com código legível | ✅ |
| Testes cobrindo todos os cenários de falha | ✅ |
| Documentação atualizada | ✅ |
| Nenhuma migration alterada | ✅ |
| Nenhuma regra de auth alterada | ✅ |
| Nenhuma regra multi-tenant alterada | ✅ |

---

## Riscos residuais

- Restore automático ainda não implementado (fora do escopo desta tarefa).
- Backup deve continuar sendo monitorado via `/super-admin/backups/status` e incidentes.
- O cron automático de backup (`BackupCheckJob`) depende do mesmo `pg_dump` — também beneficiado pela correção do Dockerfile.
