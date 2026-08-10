# Deploy de Producao — Pub System

**Versao:** 2.0 (atualizado 2026-06-05 — blue-green)
**Atualizado:** 2026-06-05
**Fonte da verdade:** `.github/workflows/ci.yml` + `scripts/deploy-blue-green.sh`
**Auditoria:** `docs/audits/infrastructure-audit.md`

> ⚠️ **ATENÇÃO:** Este documento foi atualizado em 2026-06-05. O processo de deploy
> mudou de `scripts/deploy.sh` (LEGACY — bloqueado com `exit 1`) para deploy
> **blue-green manual explícito via GitHub Actions**. Push em `main` executa CI/checks,
> mas não autoriza deploy backend/Oracle. Nunca executar `scripts/deploy.sh` em produção.

---

## 1. Arquitetura de Deploy

```
┌─────────────────────────────────────────────────────────────┐
│                    FLUXO DE DEPLOY                           │
│                                                              │
│  Developer                                                   │
│    │                                                         │
│    ├─ git push main ──▶ GitHub Actions (CI/checks)           │
│    │                      ├─ Backend: lint + build + test     │
│    │                      └─ Frontend: lint + build           │
│    │                                                         │
│    ├─ Frontend ──▶ Vercel (deploy automatico via Git)        │
│    │                                                         │
│    └─ Backend ──▶ workflow_dispatch manual                   │
│                     deploy_strategy=blue-green               │
│                     └─ scripts/deploy-blue-green.sh          │
│                          ├─ 1. Build imagem no runner (7GB)  │
│                          ├─ 2. docker save | gzip | scp VM   │
│                          ├─ 3. docker load na VM             │
│                          ├─ 4. Sobe container candidato      │
│                          ├─ 5. Migrations no candidato       │
│                          ├─ 6. Health check candidato        │
│                          └─ 7. Swap blue/green + rollback    │
└─────────────────────────────────────────────────────────────┘
```

### Componentes

| Componente | Onde | Deploy |
|-----------|-----|--------|
| **Frontend** | Vercel | Automatico via integração Vercel/Git, separado do backend |
| **Backend** | Oracle VM (Docker) | Manual explícito via GitHub Actions (`workflow_dispatch` + `deploy_strategy=blue-green`) |
| **Banco** | Oracle VM (Docker PG 17) | Migrations automaticas somente quando o deploy backend autorizado sobe o container |
| **Nginx** | Oracle VM (host) | Raramente muda |

---

## 2. Pre-requisitos (Oracle VM)

### Software instalado

| Software | Versao | Verificar |
|---------|--------|-----------|
| Docker | 20+ | `docker --version` |
| Docker Compose | 2.0+ | `docker compose version` |
| Git | 2.30+ | `git --version` |
| Nginx | 1.18+ | `nginx -v` |
| pg_dump | 14+ | `pg_dump --version` |

### Acesso

```bash
ssh -i ~/.ssh/oracle_key ubuntu@134.65.248.235
cd ~/pub-system
```

### Arquivos necessarios

| Arquivo | Localizacao | Descricao |
|---------|------------|-----------|
| `.env` | `~/pub-system/.env` | Variaveis de ambiente (NUNCA versionar) |
| `docker-compose.micro.yml` | Raiz do projeto | Compose de producao |
| `backend/Dockerfile.micro` | Backend | Dockerfile otimizado |

---

## 3. Processo de Deploy — Backend

### 3.1 Deploy Manual Explícito via GitHub Actions (ÚNICO MÉTODO APROVADO)

Push ou merge em `main` executa CI/checks, mas deixa os jobs de deploy backend como `SKIPPED`.

Para iniciar deploy backend/Oracle, usar a ação manual separada:

1. GitHub → Actions → `CI/CD Pipeline` → `Run workflow`
2. Branch/ref: `main`
3. `deploy_strategy`: `blue-green`
4. `confirm_legacy`: deixar vazio

`workflow_dispatch` sem seleção explícita de deploy, ou com o default `ci-only`, executa somente CI/checks e não inicia deploy backend.

Quando autorizado dessa forma, o workflow `.github/workflows/ci.yml` executa `scripts/deploy-blue-green.sh`:

1. **Build da imagem** — no runner CI (7GB RAM), nunca na VM (1GB = OOM)
2. **Transfer via bundle** — `docker save | gzip | ssh scp` para a VM
3. **Sobe container candidato** — porta alternativa (blue/green)
4. **Migrations automaticas** — dentro do container candidato
5. **Health check candidato** — verifica /health em ate 90s
6. **Swap atomico** — nginx aponta para nova cor
7. **Rollback automatico** — `scripts/rollback-global.sh` se health falhar

> ❌ **NUNCA** tratar `git push origin main` como autorização de deploy backend.
> ❌ **NUNCA** executar `gh workflow run ci.yml --ref main` sem informar `deploy_strategy=blue-green` quando a intenção for deploy backend.
> ❌ **NUNCA** executar `scripts/deploy.sh` — está bloqueado com `exit 1`.
> ❌ **NUNCA** fazer `git pull` nem `docker build` na VM Oracle diretamente.

### 3.2 Deploy em Emergencia

> ❌ **Deploy manual direto na VM NÃO é aprovado.**  
> ❌ **Nunca executar `git pull` nem `docker build` na Oracle VM.**  
> ❌ **Nunca executar `scripts/deploy.sh`** — bloqueado com `exit 1`.

Em caso de emergência, use **uma** das opções abaixo em ordem de preferência:

**Opção 1 — Executar deploy backend manual explícito (preferida):**

GitHub → Actions → `CI/CD Pipeline` → `Run workflow` → branch `main` → `deploy_strategy=blue-green` → `confirm_legacy` vazio.

**Opção 2 — Push de commit de correção para validar CI:**
```bash
# Localmente — corrigir e fazer push; CI valida, mas não faz deploy backend
git push origin main
```

Depois do CI verde, executar a Opção 1 somente se houver autorização explícita de deploy production.

**Opção 3 — Rollback para a cor anterior (se novo deploy quebrou):**
```bash
# Na VM — apenas executar rollback, sem build
./scripts/rollback-global.sh
```

**Opção 4 — CI indisponível:**  
Seguir o runbook específico documentado em `docs/operations/runbooks-catalog.md` (DEPLOY_RELATED).  
Nenhum comando de build ou git pull na VM é autorizado sem aprovação explícita.

### 3.3 Hotfix (Correcao urgente)

> ❌ **Nunca fazer hotfix direto na VM** — sem `git pull`, sem `docker build`, sem `docker compose up --build`.

Fluxo seguro de hotfix:

1. **Criar branch de hotfix localmente:**
   ```bash
   git checkout -b hotfix/descricao-curta
   # Aplicar correção mínima
   git commit -m "fix: descricao-curta"
   ```

2. **Validar localmente:**
   ```bash
   cd backend && npm run build && npm test
   ```

3. **Merge para main e push:**
   ```bash
   git checkout main
   git merge --no-ff hotfix/descricao-curta
   git push origin main
   ```

4. **GitHub Actions executa CI/checks automaticamente.**
   - Backend, frontend, security e multi-tenant devem ficar verdes.
   - Jobs de deploy backend devem ficar `SKIPPED` no push.

5. **Deploy backend separado, se autorizado:**
   - GitHub → Actions → `CI/CD Pipeline` → `Run workflow`
   - Branch/ref `main`
   - `deploy_strategy=blue-green`
   - `confirm_legacy` vazio
   - Health check candidato → swap Nginx
   - Rollback automático via `rollback-global.sh` se health falhar

---

## 4. Processo de Deploy — Frontend

### 4.1 Deploy Automatico (Padrao)

Push para branch `main` pode acionar deploy automatico do frontend pela integração Vercel/Git.
Esse efeito é separado do deploy backend/Oracle blue-green e não autoriza SSH, Docker ou migrations no backend.

Nenhuma acao manual necessaria.

### 4.2 Deploy Manual (Emergencia)

```bash
# No seu PC local
cd frontend
npx vercel --prod
```

### 4.3 Rollback Frontend

1. Acessar https://vercel.com/hopereiras-projects/pub-system/deployments
2. Encontrar o deploy anterior
3. Clicar nos 3 pontos → "Promote to Production"

---

## 5. Migrations

### 5.1 Como Funcionam

O script `start:prod` no `package.json` executa migrations automaticamente:

```json
"start:prod": "node dist/run-migrations.js && node dist/main"
```

O `run-migrations.ts`:
1. Verifica se ha arquivos em `database/migrations/`
2. Conecta ao banco
3. Executa migrations pendentes em transacao
4. Se falhar, faz rollback da transacao e aborta o boot

### 5.2 Migrations Manuais

```bash
# Dentro do container
docker exec pub-backend node dist/run-migrations.js

# Ou via docker compose
docker compose -f docker-compose.micro.yml exec backend node dist/run-migrations.js
```

### 5.3 Criar Nova Migration

```bash
# No dev local
cd backend
npm run typeorm:migration:generate -- -n NomeDaMigration
```

### 5.4 Riscos de Migrations

| Risco | Mitigacao |
|-------|----------|
| Migration destrutiva (DROP COLUMN) | SEMPRE backup antes do deploy |
| Migration longa (ALTER TABLE grande) | Testar em staging primeiro |
| Migration falha no meio | Executa em transacao (rollback automatico) |
| Rollback impossivel apos migration | Manter backup pre-deploy por 72h |

---

## 6. Backup e Restore

### 6.1 Backup Manual

```bash
./scripts/backup.sh
```

Cria: `backups/pub_system_YYYYMMDD_HHMMSS.sql.gz`

### 6.2 Backup Automatico (Recomendado)

Adicionar ao crontab da Oracle VM:

```bash
# Backup diario as 3h da manha
0 3 * * * cd /home/ubuntu/pub-system && ./scripts/backup.sh >> /var/log/pub-backup.log 2>&1
```

### 6.3 Restore

```bash
./scripts/restore-db.sh backups/pub_system_20260306_030000.sql.gz
```

**CUIDADO:** O restore APAGA o banco atual e substitui pelo backup.

### 6.4 Politica de Retencao

| Tipo | Frequencia | Retencao |
|------|-----------|----------|
| Pre-deploy | Cada deploy | 72 horas |
| Diario | 03:00 UTC-3 | 7 dias |
| Semanal | Domingo 03:00 | 30 dias |

---

## 7. Rollback

> ❌ `scripts/rollback.sh` — LEGACY, não usar.  
> ❌ `git checkout <hash>` + `docker compose up --build` na VM — proibido.  
> ✅ Método aprovado: `scripts/rollback-global.sh` ou redeployar via `workflow_dispatch` blue-green autorizado.

### 7.1 Rollback Automatico (durante deploy blue-green)

O `scripts/deploy-blue-green.sh` — executado somente por `workflow_dispatch` blue-green autorizado — faz rollback automático:
- Se o health check do container candidato falhar dentro de 90s, o script invoca `rollback-global.sh` e a cor anterior permanece ativa.
- Nenhuma ação manual é necessária; o deploy simplesmente falha no CI com log.

### 7.2 Rollback Manual (cor anterior ainda disponivel)

```bash
# Na VM — promove a cor anterior sem rebuild
./scripts/rollback-global.sh
```

O que o script faz:
1. Identifica qual cor (blue/green) está ativa no Nginx
2. Verifica se o container da cor anterior está saudável
3. Atualiza o Nginx para apontar para a cor anterior
4. Verifica health da cor restaurada

> ⚠️ A cor anterior só está disponível se o container ainda existir.  
> Se o container foi removido, é necessário reverter para o commit anterior, validar CI e executar novo `workflow_dispatch` blue-green autorizado.

### 7.3 Rollback via workflow_dispatch (cor anterior removida)

```bash
# Localmente — reverter commit e fazer push; CI reconstrói e valida
git revert HEAD --no-edit
git push origin main
```

Depois do CI verde, executar `workflow_dispatch` com `deploy_strategy=blue-green` somente se o redeploy backend estiver autorizado.

### 7.4 Rollback Apenas do Banco

> ⚠️ Operação destrutiva — apaga dados inseridos após o backup. Executar apenas com autorização explícita.

```bash
# Listar backups disponiveis
ls -lh ~/pub-system/backups/

# Restaurar backup especifico
./scripts/restore-db.sh backups/pub_system_YYYYMMDD_HHMMSS.sql.gz
```

Apos o restore do banco, o backend deve ser reiniciado:
```bash
docker restart pub-backend-blue  # ou pub-backend-green (verificar qual está ativo)
```

---

## 8. Health Checks

### 8.1 Endpoints

| Endpoint | Descricao | Esperado |
|---------|-----------|----------|
| `/health` | Health geral | HTTP 200 |
| `/health/live` | Liveness probe | HTTP 200 |
| `/health/ready` | Readiness probe | HTTP 200 |

### 8.2 Verificacao Manual

```bash
# Interno (na VM)
curl http://localhost:3000/health

# Externo
curl https://api.pubsystem.com.br/health
```

### 8.3 Monitoramento Continuo

```bash
# Iniciar monitor (checa a cada 60s)
./scripts/health-monitor.sh 60
```

---

## 9. Checklist de Deploy

### Pre-deploy

- [ ] CI passou (GitHub Actions verde)
- [ ] Mudancas revisadas (PR aprovado se possivel)
- [ ] Testar localmente com `docker compose up`
- [ ] Verificar se ha migrations novas
- [ ] Se migration destrutiva: planejar janela de manutencao

### Pos-merge / push main (acompanhar no GitHub Actions)

- [ ] Workflow `ci.yml` iniciado automaticamente após push
- [ ] Backend build + testes: verde
- [ ] Frontend build: verde
- [ ] Security Audit: verde
- [ ] Multi-Tenant Isolation: verde
- [ ] Deploy Blue-Green: `SKIPPED`
- [ ] Deploy Legacy Candidate: `SKIPPED`

### Deploy backend autorizado (etapa separada)

- [ ] Autorização explícita de production deploy registrada
- [ ] GitHub → Actions → `CI/CD Pipeline` → `Run workflow`
- [ ] Branch/ref: `main`
- [ ] `deploy_strategy=blue-green`
- [ ] `confirm_legacy` vazio
- [ ] Job Deploy blue-green: `deploy-blue-green.sh` executando
  - [ ] Build da imagem no runner (não na VM)
  - [ ] Transfer `docker save | gzip | scp` para VM
  - [ ] Container candidato subindo
  - [ ] Migrations executadas no candidato
  - [ ] Health check candidato passou
  - [ ] Swap Nginx para nova cor concluído

### Pos-deploy

- [ ] Health externo: `curl https://api.pubsystem.com.br/health` → HTTP 200
- [ ] Login no frontend: `https://pubsystem.com.br` funciona
- [ ] WebSocket ativo (pedidos em tempo real)
- [ ] Manter backup pre-deploy por 72h
- [ ] Confirmar rollback disponível: `./scripts/rollback-global.sh` acessível
- [ ] Se problemas: executar `./scripts/rollback-global.sh` (não `rollback.sh`)

---

## 10. Troubleshooting

### Backend nao inicia

```bash
docker logs pub-backend --tail 100
# Procurar por: erro de conexao DB, migration falha, porta em uso
```

### Migration falhou

```bash
# Ver status das migrations
docker exec pub-backend node -e "
  const ds = require('./dist/database/data-source').default;
  ds.initialize().then(async () => {
    const m = await ds.showMigrations();
    console.log('Pending:', m);
    await ds.destroy();
  });
"

# Rollback manual se necessario (ver secao 7)
./scripts/rollback-global.sh
```

### Nginx nao faz proxy

```bash
sudo nginx -t
sudo systemctl restart nginx
sudo tail -f /var/log/nginx/error.log
```

### Container reiniciando em loop

```bash
# Ver logs completos
docker logs pub-backend 2>&1 | head -50

# Verificar recursos
docker stats --no-stream
free -h
df -h
```

### Disco cheio

> ❌ **NUNCA** executar `docker system prune --volumes` em produção.  
> O flag `--volumes` remove **todos os volumes Docker**, incluindo `infra_postgres_data` (o banco inteiro).  
> Isso causa **perda total de dados** em produção.

Comandos seguros para liberar espaço:

```bash
# Limpar apenas imagens sem container ativo (seguro)
docker image prune -af

# Limpar cache de build (seguro — não remove volumes)
docker builder prune -af

# Limpar logs do systemd/journald
sudo journalctl --vacuum-size=200M

# Limpar backups antigos (>7 dias)
find ~/pub-system/backups/ -name "*.sql.gz" -mtime +7 -delete

# Truncar logs do container (sem parar)
sudo truncate -s 0 /var/lib/docker/containers/*/*-json.log
```

Verificar o que está ocupando espaço antes de agir:

```bash
df -h
docker system df
du -sh ~/pub-system/backups/
```

---

## 11. Seguranca

### Regras absolutas

1. **NUNCA** versionar credenciais (`.env`, chaves SSH, API tokens)
2. **NUNCA** expor porta 5432 (PostgreSQL) externamente
3. **SEMPRE** usar `.env` local para segredos
4. **SEMPRE** backup antes de deploy
5. **SEMPRE** verificar health apos deploy

### Credenciais

| Item | Onde guardar | Onde NAO guardar |
|------|-------------|-----------------|
| JWT_SECRET | `.env` na VM | Git, docs, Slack |
| DB_PASSWORD | `.env` na VM | Git, docs, Slack |
| SSH Key | `~/.ssh/` local | Git, docs |
| Cloudflare API Token | `.env` na VM | Git, docs |
| Admin password | Banco (hash bcrypt) | Plaintext em docs |

### Rotacao de credenciais

| Credencial | Frequencia | Como |
|-----------|-----------|------|
| JWT_SECRET | A cada 6 meses | Editar `.env`, restart container |
| DB_PASSWORD | A cada 6 meses | ALTER USER + editar `.env` |
| Admin password | A cada 3 meses | Via API ou banco |
| SSH Key | A cada 12 meses | Gerar nova, atualizar Oracle |
