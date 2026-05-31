# ZD4-FINAL — Validação Operacional em Produção

> **Objetivo**: provar que tudo implementado no ciclo ZD4 está funcionando na VM, não só local.
> Executar **em ordem**. Cada seção tem critério de aceite explícito.

---

## 0. Pré-requisito: Deploy do código ZD4

```bash
# Na VM — verificar se o deploy do commit ZD4 passou
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
# Esperado: pub-backend-blue ou pub-backend-green rodando; pub-postgres rodando
```

Critério: CI/CD passou, container ativo com `Status: Up`.

---

## 1. Verificar hostname real do Postgres

O container do backend precisa se conectar ao Postgres pelo hostname correto — **não** `localhost`.

```bash
# Ver o nome do container Postgres e a rede
docker inspect pub-postgres --format '{{.Name}} {{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}'

# Testar conectividade de dentro do backend ativo
# Substituir pub-backend-blue ou pub-backend-green conforme o ativo:
docker exec pub-backend-blue sh -c 'nc -zv pub-postgres 5432 2>&1 || nc -zv postgres 5432 2>&1 || echo "FALHOU"'
```

**Resultado esperado**: `Connection to pub-postgres 5432 port [tcp/postgresql] succeeded!`

> O hostname correto para `BACKUP_RESTORE_TEST_DATABASE_URL` é o nome do container Postgres na Docker network — normalmente `pub-postgres`.

---

## 2. Verificar espaço em disco antes de ativar o restore test

O restore test cria uma cópia do banco em disco. Verificar antes:

```bash
df -h /
du -sh ~/pub-system/backups/
ls -lht ~/pub-system/backups/ | head -10
```

Critério: disco com **>= 5 GB livres** e backup mais recente com **< 500 MB** (ou ajustar `BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB`).

---

## 3. Configurar variáveis de ambiente no .env da VM

```bash
# Editar o .env do backend
nano ~/pub-system/.env

# Adicionar as linhas abaixo (substituir SENHA pelo valor real de DB_PASSWORD):
BACKUP_RESTORE_TEST_ENABLED=true
BACKUP_RESTORE_TEST_DATABASE_URL=postgresql://pubuser:SENHA@pub-postgres:5432/postgres
BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB=500
BACKUP_RESTORE_TEST_MIN_FREE_DISK_GB=5
BACKUP_RESTORE_TEST_TIMEOUT_SECONDS=600
BACKUP_RESTORE_TEST_RETENTION_DAYS=7
```

> **CRÍTICO**: o banco no final da URL é `postgres` (banco administrativo), **não** `pubsystem`.
> O restore test cria `restore_test_XXXXXXXX` nesse banco e dropa no final.
> Nunca use `pubsystem` como banco base da URL de restore.

---

## 4. Deploy blue-green para aplicar as novas envs

```bash
# Rodar deploy para recriar o container com as novas variáveis
cd ~/pub-system/deploy
./deploy.sh
```

Aguardar CI/CD + smoke check passar. Só prosseguir com o banco temporário OK.

---

## 5. Confirmar que as variáveis foram carregadas

```bash
# Verificar dentro do container ativo (blue ou green):
docker exec pub-backend-blue printenv | grep BACKUP_RESTORE_TEST
```

Esperado:
```
BACKUP_RESTORE_TEST_ENABLED=true
BACKUP_RESTORE_TEST_DATABASE_URL=postgresql://pubuser:...@pub-postgres:5432/postgres
```

---

## 6. Executar restore test manual (primeira vez)

**Via painel (recomendado)**:
1. Acessar `https://www.pubsystem.com.br/super-admin/backups`
2. Seção "Teste de Restauração" → botão **"Executar teste agora"**
3. Aguardar (pode levar até 10 min dependendo do tamanho do backup)

**Via curl direto (alternativo)**:
```bash
curl -X POST https://www.pubsystem.com.br/super-admin/backups/restore-test/run \
  -H "Authorization: Bearer SEU_TOKEN_SUPER_ADMIN" \
  -H "Content-Type: application/json"
```

---

## 7. Monitorar o restore test em tempo real

```bash
# Logs do backend durante a execução:
docker logs pub-backend-blue -f --tail=100 2>&1 | grep -i "restore\|backup\|tempdb\|psql"
```

Mensagens esperadas nos logs:
```
[BackupRestoreTestService] Restore test iniciado por manual: backup_2026...sql.gz
[BackupRestoreTestService] restore_test_XXXXXXXX_YYYY criado
[BackupRestoreTestService] Banco temporário removido: restore_test_XXXXXXXX_YYYY
```

---

## 8. Verificar que não sobrou banco temporário

```bash
docker exec pub-postgres psql -U pubuser -d postgres -c "\l" | grep restore_test
```

**Critério de aceite**: saída **vazia** (nenhum `restore_test_*` listado).

Se sobrar banco temporário (cleanup falhou):
```bash
# Listar bancos temporários:
docker exec pub-postgres psql -U pubuser -d postgres -c "\l" | grep restore_test

# Dropar manualmente (substituir NOME pelo nome exato):
docker exec pub-postgres dropdb -U pubuser --if-exists NOME_DO_DB_TEMPORARIO
```

---

## 9. Verificar banco de produção intocado

```bash
docker exec pub-postgres psql -U pubuser -d pubsystem -c "SELECT COUNT(*) FROM tenants;"
# Deve retornar o número esperado de tenants — sem alteração
```

---

## 10. Confirmar resultado no painel

| Painel | O que verificar |
|--------|----------------|
| `/super-admin/backups` | Card "Teste de Restauração" mostra status `passed` ✓, duração, arquivo testado, sanity counts |
| `/super-admin/incidentes` | Card Backup em Saúde da Plataforma mostra "Restore test OK ✓" em verde |
| `/super-admin/incidentes` | Nenhum incidente `RESTORE_TEST_FAILED` em aberto |

---

## 11. Checklist ZD4 completo — UI/UX

| Item | Como verificar | Esperado |
|------|---------------|---------|
| Aba padrão "Ativos" | Acessar `/super-admin/incidentes` | Abre direto na aba Ativos |
| Aba Ativos | Ver lista | Só `open`, `investigating`, `identified`, `monitoring` |
| Aba Fechados | Clicar "Fechados" | Só `resolved`, `closed`, `cancelled` |
| Badge contador | Aba Ativos com incidentes abertos | Badge vermelho com contagem |
| Badge "Exige ação" | Incidente `critical` ou `high` sem ACK | Borda vermelha + badge pulsante |
| Estado vazio | Sem incidentes ativos | "sistema operacional ✓" |
| Modal de incidente | Clicar "Ver" em qualquer incidente | Abre modal com runbook se disponível |
| Runbook no modal | Incidente com `runbookSlug` | Seção "Runbook / Ação Recomendada" aparece |
| ACK | Clicar "Reconhecer incidente" | Badge ACK aparece, some o "Exige ação" |

---

## 12. Checklist infra/ops

```bash
# Deploy ativo (blue ou green):
docker ps --format '{{.Names}}\t{{.Status}}' | grep backend

# Redis conectado:
docker exec pub-redis redis-cli ping
# Esperado: PONG

# Banco acessível:
docker exec pub-postgres psql -U pubuser -d pubsystem -c "SELECT 1;"
# Esperado: (1 row)

# Disco:
df -h /
# Esperado: Use% < 80%

# Backup recente (< 26h):
ls -lht ~/pub-system/backups/ | head -5
```

---

## 13. Validação final — smoke check via painel

Acessar `/super-admin/incidentes`:
- Seção "Infraestrutura": API, Banco, Redis, Disco — todos `ok`
- Seção "Smoke": passou
- Seção "Deploy Ativo": blue/green + commit + data

---

## Critérios de aceite finais

| # | Critério | Status |
|---|----------|--------|
| 1 | Container backend ativo sem restart recente | ☐ |
| 2 | Banco temporário `restore_test_*` **não existe** após o teste | ☐ |
| 3 | Restore test status = `passed` no painel | ☐ |
| 4 | Banco produção `pubsystem` intocado (contagem de tenants igual) | ☐ |
| 5 | Disco < 80% após o teste | ☐ |
| 6 | Painel `/super-admin/incidentes` abre em aba "Ativos" | ☐ |
| 7 | Nenhum incidente `RESTORE_TEST_FAILED` em aberto | ☐ |
| 8 | Modal de incidente exibe runbook | ☐ |
| 9 | Redis responde PONG | ☐ |
| 10 | CI/CD smoke check passou no último deploy | ☐ |

Quando todos os ☐ estiverem ✅, o ciclo ZD4 está **validado em produção**.

---

## Notas de segurança

- **NUNCA** usar `pubsystem` como banco base na `BACKUP_RESTORE_TEST_DATABASE_URL`
- **NUNCA** rodar `docker system prune --volumes` (apaga `pub_postgres_data`)
- O cleanup do banco temporário é automático — ocorre mesmo em falha
- Se o cleanup falhar (raro), usar o comando manual da seção 8
- O restore test não interfere com o banco de produção em nenhuma hipótese
