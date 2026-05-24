# Runbook de Operações em Produção — Pub System

**Ambiente:** VM Oracle + Vercel  
**Última revisão:** 2026-05-24 (pós F1/F2/F3 — auditoria e limpeza)  
**Backend:** Docker container `pub-backend` na porta 3000 (acesso externo fechado — só via Nginx)  
**Banco:** Docker container `pub-postgres` na porta 5432 (acesso externo fechado — só interno)  
**Redis:** Docker container `pub-redis` (acesso externo fechado — só interno)

---

## 1. Health Checks

```bash
# Saúde básica (sempre deve responder 200)
curl https://api.pubsystem.com.br/health

# Prontidão (DB + Redis + BullMQ)
curl https://api.pubsystem.com.br/ready

# Métricas e feature flags
curl https://api.pubsystem.com.br/metrics
```

**Resposta esperada `/health`:**
```json
{ "status": "ok", "timestamp": "...", "version": "..." }
```

---

## 2. Acesso à VM

```bash
ssh -i ~/.ssh/oracle_key ubuntu@<ORACLE_HOST>
```

---

## 3. Comandos Docker Essenciais

```bash
# Ver containers ativos
docker ps

# Logs do backend (últimas 100 linhas)
docker logs pub-backend --tail 100 -f

# Logs do banco
docker logs pub-postgres --tail 50

# Reiniciar backend (sem tocar no banco)
docker restart pub-backend

# Status de recursos
docker stats pub-backend pub-postgres --no-stream
```

---

## 4. Backup e Restore

### Backup Manual

```bash
docker exec pub-postgres pg_dump \
  -U $DB_USER -d $DB_DATABASE -F c \
  > ~/pub-system/backups/pubsystem-$(date +%Y%m%d-%H%M).dump
```

### Restore

```bash
# ATENÇÃO: sobrescreve o banco atual
docker exec -i pub-postgres pg_restore \
  -U $DB_USER -d $DB_DATABASE \
  --clean --if-exists \
  < ~/backups/arquivo.dump
```

### Verificar backup automático

```bash
# Ver backups existentes (volume montado em ~/pub-system/backups)
ls -lh ~/pub-system/backups/

# O job roda diariamente — verificar no Super Admin Dashboard
# GET /super-admin/backups/status

# BACKUP_DIR=/backups deve estar configurado no .env (mapeado para ~/pub-system/backups)
```

### Requisito: pg_dump no container backend

O backup global do Super Admin executa `pg_dump` dentro do `pub-backend`.
A imagem deve ter `postgresql-client` instalado (`Dockerfile.micro` / `Dockerfile.prod`).

```bash
# Verificar após cada deploy
docker exec -it pub-backend sh -lc "pg_dump --version"
# Esperado: pg_dump (PostgreSQL) 17.x

docker exec -it pub-backend sh -lc "test -w /backups && echo BACKUPS_WRITABLE"
# Esperado: BACKUPS_WRITABLE

docker exec -it pub-backend sh -lc "ls -lh /backups"
```

Se `pg_dump --version` falhar: a imagem não tem `postgresql-client`. Corrigir `Dockerfile.micro` e fazer novo deploy via CI/CD.

### Limpar arquivos vazios de falhas anteriores

```bash
# Inspecionar antes de deletar
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -print

# Deletar se confirmado que são falhas (após pg_dump funcionar)
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -delete

# Rodar scan para atualizar registros
# POST /super-admin/backups/scan  (ou botão "Escanear Diretório" na tela)
```

### Cron de backup (verificar)

```bash
crontab -l | grep backup
```

---

## 5. Deploy Manual

```bash
ssh -i ~/.ssh/oracle_key ubuntu@<ORACLE_HOST>
cd ~/pub-system

# Atualizar código
git pull origin main

# Rebuild e restart do backend
docker build -f backend/Dockerfile.micro -t pub-backend:latest ./backend
docker kill pub-backend && docker rm pub-backend

docker run -d --name pub-backend \
  --network pub-network \
  -p 3000:3000 \
  --env-file ~/pub-system/.env \
  -e NODE_ENV=production \
  -e DB_HOST=postgres \
  -v ~/pub-system/gcs-credentials.json:/app/gcs-credentials.json:ro \
  -v ~/pub-system/backups:/backups \
  -e BACKUP_DIR=/backups \
  --restart unless-stopped \
  pub-backend:latest

# Verificar saúde
sleep 15 && curl -sf http://localhost:3000/health
```

Guia completo: [`docs/deploy/DEPLOYMENT_GUIDE.md`](../deploy/DEPLOYMENT_GUIDE.md)

---

## 6. Rollback

```bash
ssh -i ~/.ssh/oracle_key ubuntu@<ORACLE_HOST>
cd ~/pub-system
bash scripts/rollback.sh --force
```

O script `rollback.sh` para o container atual, carrega a imagem anterior e reinicia.

---

## 7. Banco de Dados

```bash
# Acessar psql
docker exec -it pub-postgres psql -U $DB_USER -d $DB_DATABASE

# Ver migrations executadas
SELECT name, "executedAt" FROM migrations ORDER BY "executedAt" DESC LIMIT 10;

# Verificar tamanho das tabelas (top 10)
SELECT relname, pg_size_pretty(pg_total_relation_size(relid))
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 10;

# Connections ativas
SELECT count(*), state FROM pg_stat_activity GROUP BY state;

# Queries lentas (> 1s)
SELECT pid, now() - query_start AS duration, query
FROM pg_stat_activity
WHERE state = 'active' AND now() - query_start > interval '1 second'
ORDER BY duration DESC;
```

---

## 8. Redis

```bash
# Acessar CLI
docker exec -it pub-redis redis-cli

# Ver memória usada
INFO memory | grep used_memory_human

# Ver chaves ativas (por prefixo)
KEYS tenant:*

# Flush cache de um tenant específico (emergência)
KEYS "tenant:<id>:*"
# Depois: DEL para cada chave
```

---

## 9. Nginx

```bash
# Verificar configuração
sudo nginx -t

# Recarregar sem downtime
sudo nginx -s reload

# Ver logs de acesso
sudo tail -f /var/log/nginx/access.log

# Ver logs de erro
sudo tail -f /var/log/nginx/error.log
```

---

## 10. Monitoramento — Alertas Comuns

### Backend não responde

```bash
# 1. Verificar container
docker ps | grep pub-backend

# 2. Ver últimos logs de erro
docker logs pub-backend --tail 50 | grep -i error

# 3. Verificar uso de memória
docker stats pub-backend --no-stream

# 4. Reiniciar se necessário
docker restart pub-backend
```

### Banco de dados lento

```bash
# 1. Ver queries lentas (ver seção 7)
# 2. Ver autovacuum
SELECT relname, last_autovacuum, last_autoanalyze FROM pg_stat_user_tables;
# 3. VACUUM manual se necessário
docker exec pub-postgres vacuumdb -U $DB_USER -d $DB_DATABASE -z
```

### Disco cheio

```bash
# Ver uso de disco
df -h

# Ver maiores arquivos em Docker
docker system df

# Limpar build cache (seguro — não remove volumes)
docker builder prune -f

# Limpar imagens não utilizadas (verificar antes)
docker ps --format '{{.Image}}' | sort -u  # quais estão em uso
docker image prune -f  # remove somente dangling

# Ver uso do journald
sudo journalctl --disk-usage
sudo journalctl --vacuum-size=200M
```

> **NUNCA** usar `docker system prune -a --volumes` em produção — remove `infra_postgres_data`.

### Tenant com problemas

```bash
# Via Super Admin API
curl -H "Authorization: Bearer $SUPER_ADMIN_TOKEN" \
  https://api.pubsystem.com.br/super-admin/tenants/<id>/health
```

---

## 11. Variáveis de Ambiente em Produção

```bash
# Ver .env atual
cat ~/pub-system/.env | grep -v PASSWORD | grep -v SECRET

# Atualizar variável sem fazer deploy completo
# (editar .env + restart do container)
nano ~/pub-system/.env
docker restart pub-backend
```

---

## 12. Certificados SSL

Gerenciados pelo Cloudflare (SSL mode: Full).  
O Nginx apenas faz proxy HTTP → Docker network.  
**Não há certificados locais para renovar.**

---

## 13. Segurança de Rede

### Portas públicas esperadas (Oracle Security List)

| Porta | Status | Uso |
|---|---|---|
| `22/tcp` | ✅ Aberta | SSH |
| `80/tcp` | ✅ Aberta | Nginx HTTP → HTTPS |
| `443/tcp` | ✅ Aberta | Nginx HTTPS |
| `3000/tcp` | 🔒 Fechada | Backend direto |
| `5432/tcp` | 🔒 Fechada | PostgreSQL |
| `6379/tcp` | 🔒 Fechada | Redis |

### Validação externa (PowerShell)

```powershell
$ports = @(3000, 5432, 6379, 443)
foreach ($p in $ports) {
  $r = Test-NetConnection api.pubsystem.com.br -Port $p -WarningAction SilentlyContinue
  Write-Host "$p -> $($r.TcpTestSucceeded)"
}
# Esperado: 3000=False, 5432=False, 6379=False, 443=True
```

---

## 14. Contatos e Escalada

| Situação | Ação |
|----------|------|
| Backend down > 5min | Restart manual + checar logs |
| Banco inacessível | Verificar container + `docker inspect pub-postgres` |
| Disco > 80% | `docker builder prune -f` + `journalctl --vacuum-size=200M` |
| Backup não encontrado | Verificar cron + `BACKUP_DIR` env |
| RLS bloqueando dados | Verificar `TENANT_SECURITY_MODE` env — reverter para `legacy` |
| Porta fechada cortou acesso legítimo | Reabrir temporariamente na Oracle Security List + investigar |

---

## Referências

- [`oracle-vm-maintenance.md`](oracle-vm-maintenance.md) — runbook de manutenção e limpeza da VM
- [`production-hardening-checklist.md`](production-hardening-checklist.md) — checklist de segurança
- [`../infra/deploy-vm.md`](../infra/deploy-vm.md) — deploy manual
- [`../sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md`](../sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md) — relatório F1/F2/F3
