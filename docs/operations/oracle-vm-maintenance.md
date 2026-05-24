# Oracle VM — Runbook de Manutenção

**Última atualização:** 2026-05-24  
**Validado após:** Fases F1 / F2 / F3 — Auditoria e Limpeza Controlada  
**VM:** Oracle Cloud — `ubuntu@134.65.248.235`

---

## Estado atual validado (2026-05-24)

| Componente | Onde roda | Status |
|---|---|---|
| Backend NestJS | Docker — `pub-backend` | ✅ healthy |
| PostgreSQL 17 | Docker — `pub-postgres` | ✅ healthy |
| Redis 7 | Docker — `pub-redis` | ✅ running |
| Nginx | Host (nativo) | ✅ running |
| Frontend | Vercel (fora da VM) | ✅ externo |
| PM2 | — | ✅ encerrado (legado) |

### Portas públicas (Oracle Security List)

| Porta | Status | Uso |
|---|---|---|
| `22/tcp` | ✅ Aberta | SSH admin |
| `80/tcp` | ✅ Aberta | Nginx — redirect HTTP → HTTPS |
| `443/tcp` | ✅ Aberta | Nginx — HTTPS |
| `3000/tcp` | 🔒 Fechada | Backend direto — acesso só via Nginx |
| `3001/tcp` | 🔒 Fechada | — |
| `5432/tcp` | 🔒 Fechada | PostgreSQL — acesso só interno |
| `6379/tcp` | 🔒 Fechada | Redis — acesso só interno |
| `8080/tcp` | 🔒 Fechada | — |

---

## Frequência de manutenção

| Tarefa | Frequência |
|---|---|
| Verificar `/health` | Diário |
| Verificar backups automáticos | Diário |
| Verificar disco `df -h` | Semanal |
| Verificar Docker `docker system df` | Semanal |
| Verificar logs `journalctl --disk-usage` | Semanal |
| Verificar Security List | Mensal |
| Verificar migrations após deploy | Pós-deploy |
| Testar restore de backup | Mensal |
| Auditar dados órfãos `tenant_id IS NULL` | Mensal ou pré-Go-to-Market |

---

## Comandos seguros de diagnóstico

```bash
# Recursos da VM
df -h
free -h

# Containers
docker ps
docker system df

# Health checks
curl -sS https://api.pubsystem.com.br/health
curl -I https://www.pubsystem.com.br/login
curl -I https://www.pubsystem.com.br/status
curl -I "https://api.pubsystem.com.br/socket.io/?EIO=4&transport=polling"

# Logs do sistema
sudo journalctl --disk-usage

# Backups
ls -lh ~/backups/
ls -lh ~/pub-system/backups/
```

---

## Comandos PROIBIDOS em produção

```bash
# Apaga volumes — PERDA TOTAL DE DADOS
docker system prune -a --volumes

# Remove banco de dados
docker volume rm infra_postgres_data

# Remove backups automatizados
docker volume rm pub-system_pub_backups

# Destroi o projeto
rm -rf ~/pub-system
rm -rf ~/backups
rm -rf /var/lib/docker
```

---

## Backup

### Locais de backup

| Local | Tipo | Retenção |
|---|---|---|
| `~/backups/backup_YYYY-MM-DD.sql` | Automático diário | últimos 7-14 dias |
| `~/pub-system/backups/` | Pré-deploy `.sql.gz` | manual |

### Criar backup manual antes de qualquer manutenção

```bash
docker exec pub-postgres pg_dump -U pubuser -d pubsystem \
  > ~/backups/pre-maintenance-$(date +%Y%m%d-%H%M).sql

# Validar
ls -lh ~/backups/pre-maintenance-*.sql | tail -1
head -3 ~/backups/pre-maintenance-*.sql | tail -3
```

> O arquivo deve ter vários KB e começar com `-- PostgreSQL database dump`.  
> Se vier com 0 ou 98 bytes: backup falhou — **não continuar a manutenção**.

### Verificar backup automático do dia

```bash
ls -lh ~/backups/backup_$(date +%Y-%m-%d).sql
head -3 ~/backups/backup_$(date +%Y-%m-%d).sql
```

---

## Docker

### O que limpar com segurança

```bash
# Build cache — seguro, sem risco para dados
docker builder prune -f

# Container parado específico (após inspecionar)
docker inspect <nome> --format 'ID={{.ID}} STATUS={{.State.Status}} IMAGE={{.Config.Image}}'
docker rm <nome>
```

### O que exige revisão antes de executar

```bash
# Verificar se imagem está em uso antes de remover
docker ps --format '{{.Image}}' | sort -u
docker rmi <imagem>

# Nunca remover volume sem inspecionar
docker volume inspect <volume>
docker volume rm <volume>  # somente se confirmado órfão
```

### Nunca executar

```bash
docker system prune -a --volumes  # proibido
docker volume rm infra_postgres_data  # catastrófico
```

---

## Journald (logs do sistema)

### Configuração atual esperada

```
SystemMaxUse=200M
SystemKeepFree=500M
```

Arquivo: `/etc/systemd/journald.conf`

### Comandos

```bash
# Ver uso atual
sudo journalctl --disk-usage

# Aplicar vacuum se crescer além de 200M
sudo journalctl --vacuum-size=200M

# Verificar configuração
grep -E '^SystemMaxUse=|^SystemKeepFree=' /etc/systemd/journald.conf
```

---

## Nginx (host)

```bash
# Testar configuração
sudo nginx -t

# Status
sudo systemctl status nginx --no-pager

# Recarregar sem downtime
sudo nginx -s reload

# Logs
sudo tail -50 /var/log/nginx/error.log
```

### Configuração mínima esperada

- `client_max_body_size 10M`
- Bloco `/socket.io/` com `Upgrade` e `Connection: upgrade`
- Redirect HTTP → HTTPS
- HTTPS com TLS 1.2/1.3
- Proxy `/api/` → `http://backend:3000/`

---

## Banco de dados

```bash
# Acessar psql (somente leitura recomendado)
docker exec -it pub-postgres psql -U pubuser -d pubsystem

# Últimas migrations
SELECT timestamp, name FROM migrations ORDER BY timestamp DESC LIMIT 10;

# Tamanho das tabelas (top 10)
SELECT relname, pg_size_pretty(pg_total_relation_size(relid))
FROM pg_statio_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 10;

# Conexões ativas
SELECT count(*), state FROM pg_stat_activity GROUP BY state;
```

### Proibido em produção sem janela de manutenção

```sql
-- Sem backup válido e aprovação:
DELETE FROM ...
UPDATE ...
DROP TABLE ...
ALTER TABLE ...
TRUNCATE ...
```

---

## Redis

```bash
# CLI
docker exec -it pub-redis redis-cli

# Memória usada
INFO memory | grep used_memory_human

# Ver chaves de um tenant
KEYS tenant:<id>:*
```

> Volume de dados do Redis: volume anônimo `6b0d260...` montado em `/data` no `pub-redis`.  
> **Não remover** — contém persistência do Redis.

---

## Security List Oracle

### Verificação externa (PowerShell)

```powershell
$ports = @(3000, 3001, 5432, 6379, 443)
foreach ($p in $ports) {
  $r = Test-NetConnection api.pubsystem.com.br -Port $p -WarningAction SilentlyContinue
  Write-Host "$p -> $($r.TcpTestSucceeded)"
}
# Esperado: 3000=False, 3001=False, 5432=False, 6379=False, 443=True
```

### Para ajustar Security List

Acessar: **console.oracle.com → Networking → Virtual Cloud Networks → Security Lists**

Regras públicas a manter: `22, 80, 443`  
Regras públicas a **não** ter: `3000, 3001, 5432, 6379, 8080`

---

## Checklist pré-deploy

- [ ] Backup recente confirmado (tamanho > 100 KB, cabeçalho SQL válido)
- [ ] `/health` OK
- [ ] Disco abaixo de 80% (`df -h`)
- [ ] Backend healthy (`docker ps`)
- [ ] Migrations revisadas (idempotentes se necessário)
- [ ] Variáveis críticas presentes no `.env` (sem expor valores)

## Checklist pós-deploy

- [ ] `/health` → `{"status":"ok"}`
- [ ] `/login` → HTTP 200
- [ ] `/status` → HTTP 200
- [ ] `socket.io` polling → HTTP 200
- [ ] Logs do backend sem erro crítico (`docker logs pub-backend --tail=50`)
- [ ] Migrations aplicadas (`SELECT COUNT(*) FROM migrations`)

---

## Pendências conhecidas

| Pendência | Fase | Ação |
|---|---|---|
| `gcs-credentials.json` | ~~F3-B~~ | ✅ **Concluído** — em `~/.secrets/pub-system/gcs-credentials.json` (perm `600`) |
| 10 clientes com `tenant_id IS NULL` | G | Investigar origem; corrigir com backup e auditoria |
| Volume Redis anônimo `6b0d260...` | Futura | Renomear/criar volume nomeado no próximo recreate do container |
| `~/resize_disk.sh`, `~/inspect_provisioning.sh` | Futura | Avaliar se são runbooks úteis antes de mover |
| `~/patch/` (diretório) | Futura | Inspecionar conteúdo antes de mover para quarentena |

---

## Localização de arquivos importantes

| Arquivo | Caminho |
|---|---|
| `.env` de produção | `~/pub-system/.env` |
| Docker Compose | `~/pub-system/docker-compose.micro.yml` |
| Nginx config | `~/pub-system/nginx/nginx.conf` |
| GCS credentials | `~/.secrets/pub-system/gcs-credentials.json` (perm `600`) — var `GCS_CREDENTIALS_HOST_PATH` no `.env` |
| Backups diários | `~/backups/` |
| Backups pré-deploy | `~/pub-system/backups/` |
| Quarentena F3 | `~/archive-before-cleanup/2026-05-vm-cleanup/` |
| journald config | `/etc/systemd/journald.conf` |

---

## Referências

- [`PRODUCTION_OPERATIONS.md`](PRODUCTION_OPERATIONS.md) — runbook geral de operações
- [`production-hardening-checklist.md`](production-hardening-checklist.md) — checklist de segurança
- [`../infra/deploy-vm.md`](../infra/deploy-vm.md) — deploy na Oracle VM
- [`../database/production-db-checklist.md`](../database/production-db-checklist.md) — banco pré/pós-deploy
- [`../sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md`](../sessions/2026-05-24/RELATORIO_SESSAO_FASE_F_VM_CLEANUP.md) — relatório F1/F2/F3
