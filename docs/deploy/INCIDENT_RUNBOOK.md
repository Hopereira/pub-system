# Incident Runbook — Pub System (ZD-GLOBAL)

**Documento:** Resposta a Incidentes de Deploy  
**Versão:** 1.0  
**Data:** 28/05/2026  
**Status:** 📝 Draft  
**Escopo:** Backend (Oracle VM), Frontend (Vercel), PostgreSQL (Oracle VM)

---

## 1. Sumário de Contatos e Acesso

```
┌────────────────────────────────────────────────────────────────┐
│ INFRASTRUTURA                                                  │
├────────────────────────────────────────────────────────────────┤
│ Oracle VM IP:     134.65.248.235                               │
│ SSH Key:          D:\Ficando_rico\Projetos\private Key        │
│ SSH User:         ubuntu                                       │
│ Backend URL:      https://api.pubsystem.com.br               │
│ Frontend URL:     https://app.pubsystem.com.br               │
│ Health Endpoint:  https://api.pubsystem.com.br/health         │
└────────────────────────────────────────────────────────────────┘
```

```bash
# Conectar na VM
ssh -i "D:\Ficando_rico\Projetos\private Key" ubuntu@134.65.248.235

# Logs em tempo real
docker logs -f pub-backend --tail 100
```

---

## 2. Classificação de Incidentes

| Severidade | Definição | Exemplo | SLA de Resposta |
|------------|-----------|---------|-----------------|
| **P0 — Critical** | Sistema completamente inacessível ou corrupção de dados | Login não funciona, 500 em todas as rotas | 15 min |
| **P1 — High** | Funcionalidade crítica degradada | Pedidos não salvam, pagamentos falham | 1 hora |
| **P2 — Medium** | Funcionalidade não-crítica afetada | Analytics offline, relatórios lentos | 4 horas |
| **P3 — Low** | Degradação mínima | Logs verbosos, warnings | 24 horas |

---

## 3. Playbooks de Resposta

### 3.1 INC-P0-001 — Backend 500 em Todas as Rotas

**Sintomas:**
- Health check falha (`curl https://api.pubsystem.com.br/health` → 500)
- Frontend não carrega dados
- Logs mostram `Error: relation "X" does not exist` ou similar

**Causas Prováveis:**
1. Migration não executada
2. Env var obrigatória ausente
3. Bug crítico no código novo

**Passos de Diagnóstico:**

```bash
# 1. Verificar status do container
ssh oracle "docker ps -a | grep pub-backend"

# 2. Verificar logs recentes
ssh oracle "docker logs pub-backend --tail 50"

# 3. Verificar health na VM (bypass Cloudflare)
ssh oracle "curl -sf http://localhost:3000/health && echo 'OK' || echo 'FAIL'"

# 4. Verificar banco (conectividade)
ssh oracle "docker exec pub-backend wget -qO- http://localhost:3000/health/ready"
```

**Resolução Imediata (Code-Only Rollback):**

```bash
# ROLLBACK — promover cor anterior via rollback-global (não usa git checkout)
ssh oracle "cd ~/pub-system && ./scripts/rollback-global.sh"

# Resultado esperado:
# ✅ Código anterior restaurado
# ✅ Container reiniciado com imagem anterior
# ✅ Banco permanece como está (nenhum dado perdido)

# Verificar:
ssh oracle "curl -sf http://localhost:3000/health && echo '✅ Rollback OK'"
```

**Pós-Rollback:**
- [ ] Verificar se sistema está saudável
- [ ] Notificar equipe no Slack #incidents
- [ ] Criar ticket para investigar causa raiz
- [ ] Documentar no CHANGELOG

---

### 3.2 INC-P0-002 — Login Retorna 500

**Sintomas:**
- `/api/auth/login` → 500
- Usuários não conseguem acessar o sistema

**Causas Prováveis:**
1. Coluna faltando na tabela `funcionarios` (migration não aplicada)
2. Valor de enum não existe
3. Bug na lógica de autenticação nova

**Passos de Diagnóstico:**

```bash
# 1. Verificar erro específico de login
ssh oracle "docker logs pub-backend --tail 100 | grep -i login"

# 2. Verificar schema da tabela funcionarios
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c '\\d funcionarios'"

# 3. Verificar se enum tem valor esperado
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c \"SELECT unnest(enum_range(NULL::cargo_enum))\""

# 4. Verificar migrations pendentes
ssh oracle "docker exec pub-backend npx typeorm-ts-node-commonjs migration:show -d dist/database/data-source.js"
```

**Resolução — Caso Migration:**

```bash
# Se migration faltando, aplicar manualmente (Z-2)
ssh oracle "docker exec pub-backend npx typeorm-ts-node-commonjs migration:run -d dist/database/data-source.js"

# Se falhar, verificar erro e criar hotfix
```

**Resolução — Caso Bug de Código:**

```bash
# Rollback — promover cor anterior
ssh oracle "cd ~/pub-system && ./scripts/rollback-global.sh"
```

---

### 3.3 INC-P1-001 — Performance Degradada (Timeout)

**Sintomas:**
- API lenta (>5s resposta)
- Timeouts em operação normal
- CPU ou memória alta na VM

**Diagnóstico:**

```bash
# 1. Verificar uso de recursos
ssh oracle "docker stats pub-backend --no-stream"
ssh oracle "top -bn1 | head -20"

# 2. Verificar queries lentas no PostgreSQL
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c \"SELECT query, mean_exec_time FROM pg_stat_statements ORDER BY mean_exec_time DESC LIMIT 10;\""

# 3. Verificar conexões abertas
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c 'SELECT count(*) FROM pg_stat_activity;'"

# 4. Verificar se há locks
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c 'SELECT * FROM pg_locks WHERE NOT granted;'"
```

**Ações:**

```bash
# 1. Se memory leak: restart (último recurso)
ssh oracle "docker restart pub-backend"

# 2. Se conexões esgotadas: verificar pool
# Adicionar LOG no .env: DB_LOGGING=true
# Reiniciar e observar

# 3. Se query lenta: kill query específica (se identificada)
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'active' AND now() - query_start > interval '5 minutes';\""
```

---

### 3.4 INC-P1-002 — Feature Flag Causando Erro

**Sintomas:**
- Erro específico em funcionalidade nova (ex: auto-ativação de funcionários)
- Resto do sistema funciona normalmente

**Resolução Rápida (Kill Switch):**

```bash
# Método 1: Desativar via env (requer restart)
ssh oracle "echo 'AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED=false' >> ~/pub-system/.env"
ssh oracle "docker restart pub-backend"

# Método 2: Se feature flag já implementa endpoint dinâmico
curl -X POST https://api.pubsystem.com.br/admin/features \
  -H "Authorization: Bearer $SUPER_ADMIN_TOKEN" \
  -d '{"feature": "AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED", "enabled": false}'
```

---

### 3.5 INC-P0-003 — Banco de Dados Corrompido / Indisponível

**Sintomas:**
- `ERROR: database "pubsystem" does not exist`
- `ERROR: could not read block`
- PostgreSQL container não inicia

**⚠️ ATENÇÃO: Isso é RARO e requer intervenção manual cuidadosa**

```bash
# 1. Verificar status do postgres
ssh oracle "docker ps -a | grep postgres"
ssh oracle "docker logs pub-postgres --tail 50"

# 2. Verificar volume de dados
ssh oracle "docker volume inspect infra_postgres_data"

# 3. Se necessário restore:
# - Parar tudo
# - Restaurar do último backup
# - Aplicar migrations pendentes
# - Subir novamente
```

**Procedimento de Restore (se necessário):**

```bash
# 1. Identificar último backup válido
ssh oracle "ls -la ~/pub-system/backups/ | tail -5"

# 2. Parar aplicação (não postgres ainda)
ssh oracle "docker stop pub-backend"

# 3. Restore (COMANDO PERIGOSO — executar com cautela)
# ssh oracle "docker exec -i pub-postgres psql -U pubuser < ~/pub-system/backups/backup_YYYYMMDD.sql"

# 4. Aplicar migrations
# ssh oracle "docker exec pub-backend npm run migration:run"

# 5. Subir aplicação
# ssh oracle "docker start pub-backend"
```

---

## 4. Rollback Decision Matrix

| Cenário | Rollback Code-Only | Restaurar Banco | Feature Flag | Ação Manual |
|---------|-------------------|-----------------|--------------|-------------|
| Bug no código | ✅ | ❌ NUNCA | Se disponível | — |
| Migration faltando | ❌ Não ajuda | ❌ NUNCA | — | Aplicar migration |
| Performance | ✅ | ❌ NUNCA | Se disponível | — |
| Env var errada | ✅ (corrige env) | ❌ NUNCA | — | Atualizar .env |
| Dados corrompidos | ❌ Não ajuda | ✅ Se necessário | — | Restore manual |

---

## 5. Comandos Rápidos de Referência

```bash
# =============================================================================
# STATUS E DIAGNÓSTICO
# =============================================================================

# Health checks
ssh oracle "curl -sf http://localhost:3000/health && echo '✅ OK' || echo '❌ FAIL'"
ssh oracle "curl -sf http://localhost:3000/health/ready && echo '✅ OK' || echo '❌ FAIL'"

# Container status
ssh oracle "docker ps -a | grep pub-"

# Logs
ssh oracle "docker logs pub-backend --tail 50"
ssh oracle "docker logs pub-postgres --tail 20"

# Recursos
ssh oracle "docker stats pub-backend pub-postgres --no-stream"

# =============================================================================
# ROLLBACK E RECUPERAÇÃO
# =============================================================================

# Rollback — promover cor anterior (ZD-GLOBAL)
ssh oracle "cd ~/pub-system && ./scripts/rollback-global.sh"

# Restart serviços
ssh oracle "docker restart pub-backend"
ssh oracle "docker restart pub-postgres"

# =============================================================================
# BANCO DE DADOS
# =============================================================================

# Conectar ao banco
ssh oracle "docker exec -it pub-postgres psql -U pubuser -d pubsystem"

# Verificar migrations
ssh oracle "docker exec pub-backend npx typeorm-ts-node-commonjs migration:show -d dist/database/data-source.js"

# Aplicar migration específica
ssh oracle "docker exec pub-backend npx typeorm-ts-node-commonjs migration:run -d dist/database/data-source.js"

# Verificar locks
ssh oracle "docker exec pub-postgres psql -U pubuser -d pubsystem -c 'SELECT * FROM pg_locks WHERE NOT granted;'"
```

---

## 6. Notificação e Documentação

### Durante o Incidente

```markdown
Thread no Slack #incidents:

🚨 INC-P0-001 — Backend 500 em /api/auth/login

Sintomas: Login retorna 500, health check FAIL
Início: 14:32 UTC
Ação: Rollback code-only em andamento
Impacto: Todos os usuários não conseguem logar

Updates a cada 15 min até resolução.
```

### Após Resolução (Post-Mortem Template)

```markdown
# Post-Mortem: INC-P0-001 — 28/05/2026

## Resumo
- **Incidente:** Backend 500 em login após deploy v1.2.3
- **Duração:** 23 minutos (14:32 - 14:55 UTC)
- **Severidade:** P0 — Critical
- **Impacto:** 100% usuários não conseguiram login

## Timeline
- 14:32 UTC — Deploy iniciado
- 14:35 UTC — Health check FAIL detectado
- 14:36 UTC — Rollback code-only executado
- 14:38 UTC — Sistema recuperado
- 14:55 UTC — Hotfix aplicado manualmente

## Causa Raiz
Migration de nova coluna não foi aplicada automaticamente.
Coluna `autoAtivado` faltando causou 500 no login.

## Ações Corretivas
1. Adicionar migration:check no CI ✅
2. Documentar que migrations são independentes do container
3. Adicionar health check de migrations pendentes

## Lições Aprendidas
- Rollback code-only funcionou perfeitamente (sem restore de banco)
- Detection foi rápido (smoke test no CI)
- Comunicação foi clara
```

---

## 7. Referências

- [Rollback Global](../../scripts/rollback-global.sh) — Script de rollback blue-green aprovado
- [Deploy Guide](./DEPLOYMENT_GUIDE.md) — Guia completo de deploy
- [Feature Flags](./FEATURE_FLAGS.md) — Kill switches
- [Migrations](./MIGRATIONS_EXPAND_CONTRACT.md) — Política de migrations

---

**Data de criação:** 28/05/2026  
**Última atualização:** 28/05/2026  
**Responsável:** SRE / On-Call
