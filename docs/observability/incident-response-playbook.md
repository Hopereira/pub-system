# Playbook de Resposta a Incidentes — Pub System

**Data:** 2026-05-09  
**Fase:** 9 — Observabilidade mínima para produção

---

## Severidades

| Nível | Definição | Tempo de Resposta |
|-------|-----------|-------------------|
| **P1 — Critical** | Sistema fora do ar, DB inacessível, dados em risco | < 15 min |
| **P2 — High** | Funcionalidade principal degradada, login falha, pedidos não criam | < 1h |
| **P3 — Medium** | Funcionalidade secundária falha, email não envia, performance degradada | < 4h |
| **P4 — Low** | Cosmético, log de aviso, sem impacto para usuário | Próximo ciclo |

---

## Playbook 1 — API Fora do Ar (P1)

**Sintoma:** `GET /health` retorna 503 ou timeout

```bash
# 1. Verificar status do container
docker ps | grep pub-backend
# Se não aparecer: container morto → ir para passo 3

# 2. Ver últimos logs
docker logs --tail 50 pub-backend

# 3. Reiniciar backend
docker restart pub-backend

# 4. Aguardar 30s e verificar
sleep 30 && curl -sf https://api.pubsystem.com.br/health

# 5. Se ainda falhar, verificar DB
docker ps | grep pub-postgres
curl -sf https://api.pubsystem.com.br/health/ready | jq '.details.database'

# 6. Se tudo falhar, reiniciar stack completa
docker-compose -f docker-compose.micro.yml restart
# CUIDADO: nunca usar 'down' sem backup — usa restart
```

**Rollback de deploy com problema:**
```bash
# Ver imagens disponíveis
docker images | grep pub-backend

# Carregar imagem anterior (se mantida)
docker tag pub-backend:previous pub-backend:latest
docker restart pub-backend
```

---

## Playbook 2 — Banco de Dados Inacessível (P1)

**Sintoma:** `GET /health/ready` → `database: "down"`

```bash
# 1. Verificar container postgres
docker ps | grep pub-postgres

# 2. Ver logs do postgres
docker logs --tail 30 pub-postgres

# 3. Verificar conexão direta
docker exec -it pub-postgres psql -U pub_user -d pub_system -c "SELECT 1"

# 4. Se container morto, reiniciar
docker restart pub-postgres
sleep 10

# 5. Verificar volume (NUNCA apagar)
docker volume ls | grep infra_postgres_data
docker system df -v | grep infra_postgres_data

# 6. Se espaço em disco cheio
df -h /
docker system df
# Limpar apenas imagens sem container ativo — NUNCA usar --volumes (apaga infra_postgres_data)
docker image prune -af
docker builder prune -af
sudo journalctl --vacuum-size=200M
```

**Verificação de integridade pós-restauração:**
```sql
-- Verificar tabelas críticas
SELECT schemaname, tablename, pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename))
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
LIMIT 10;

-- Verificar conexões ativas
SELECT count(*), state FROM pg_stat_activity
WHERE datname = 'pub_system'
GROUP BY state;
```

---

## Playbook 3 — Taxa Alta de Erros HTTP 500 (P1/P2)

**Sintoma:** AlertService dispara `high_error_rate` — 5+ erros 500 em 60s

```bash
# 1. Ver erros recentes
docker logs pub-backend 2>&1 | grep "ERRO INTERNO" | tail -20

# 2. Ver stack traces
docker logs pub-backend 2>&1 | grep -A 5 "EXCEÇÃO NÃO CAPTURADA" | tail -40

# 3. Verificar se é um endpoint específico
docker logs pub-backend 2>&1 | grep "Status: 500" | awk '{print $4}' | sort | uniq -c | sort -rn

# 4. Verificar Sentry (se configurado)
# Acessar dashboard do Sentry para ver exceção com stack trace completo

# 5. Se for por sobrecarga de memória
docker stats pub-backend --no-stream
# Se heapPercent > 85%: reiniciar
docker restart pub-backend
```

---

## Playbook 4 — Login Falhando (P2)

**Sintoma:** Usuários reportam não conseguir fazer login

```bash
# 1. Testar endpoint diretamente
curl -X POST https://api.pubsystem.com.br/auth/login \
  -H "Content-Type: application/json" \
  -H "X-Tenant-Slug: seu-tenant" \
  -d '{"email":"test@test.com","senha":"Teste123!"}'

# 2. Verificar logs de auth
docker logs pub-backend 2>&1 | grep "autenticação" | tail -20

# 3. Verificar se DB está respondendo
curl -sf https://api.pubsystem.com.br/health/ready | jq '.details.database'

# 4. Verificar se tenant existe
docker exec -it pub-postgres psql -U pub_user -d pub_system \
  -c "SELECT id, slug, \"isActive\" FROM tenants WHERE slug = 'seu-tenant'"

# 5. Verificar se usuário existe no tenant
docker exec -it pub-postgres psql -U pub_user -d pub_system \
  -c "SELECT id, email, cargo FROM funcionarios WHERE email = 'usuario@email.com'"

# 6. Verificar rate limit
docker logs pub-backend 2>&1 | grep "ThrottlerException\|429" | tail -10
# Se rate limit: aguardar 1 min ou reiniciar backend para reset
```

**Checagem de NEVER BLOCK:**
- `LEGAL_FORCE_REACCEPT=false` — nunca bloqueia login
- `LEGAL_ACCEPTANCE_V2_ENABLED=false` — não afeta login
- Onboarding V2 é independente do login

---

## Playbook 5 — Email Não Enviando (P3)

**Sintoma:** Emails de boas-vindas ou reset de senha não chegam

```bash
# 1. Verificar feature flag
curl -sf https://api.pubsystem.com.br/health/ready | jq '.details.smtp'

# 2. Verificar config SMTP
docker exec -it pub-backend sh -c "echo EMAIL_ENABLED=$EMAIL_ENABLED SMTP_HOST=$SMTP_HOST"

# 3. Ver logs de email
docker logs pub-backend 2>&1 | grep -i "email\|smtp\|nodemailer" | tail -20

# 4. Se SMTP configurado mas falha: verificar credenciais
# Testar conexão SMTP:
docker exec -it pub-backend node -e "
const nodemailer = require('nodemailer');
const t = nodemailer.createTransport({host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, auth: {user: process.env.SMTP_USER, pass: process.env.SMTP_PASS}});
t.verify().then(console.log).catch(console.error);
"

# 5. Workaround: desativar email temporariamente
# Editar .env: EMAIL_ENABLED=false
# Reiniciar: docker restart pub-backend
# Super admin pode reenviar email manualmente:
# POST /super-admin/tenants/:id/resend-welcome-email
```

---

## Playbook 6 — WebSocket Instável (P2/P3)

**Sintoma:** Pedidos não aparecem em tempo real no painel de cozinha

```bash
# 1. Verificar métricas WS
curl -sf -H "Authorization: Bearer $TOKEN" \
  https://api.pubsystem.com.br/internal/status | jq '.websocket'

# 2. Ver logs WS
docker logs pub-backend 2>&1 | grep -i "socket\|gateway\|connect\|disconnect" | tail -20

# 3. Verificar se Redis está ativo (para multi-node WS)
curl -sf https://api.pubsystem.com.br/health/ready | jq '.details.redis'

# 4. Se SOCKET_IO_REDIS_ENABLED=true e Redis caiu
# Desativar Redis adapter temporariamente:
# SOCKET_IO_REDIS_ENABLED=false
# docker restart pub-backend
# (Single-node funciona sem Redis)

# 5. Testar no frontend: abrir DevTools → Network → WS
# Verificar se conexão estabelece (status 101)
# Verificar eventos emitidos
```

---

## Playbook 7 — Rate Limit Excessivo (P3)

**Sintoma:** Usuários recebem erro 429 frequentemente

```bash
# 1. Identificar IPs sendo bloqueados
docker logs pub-backend 2>&1 | grep "429\|ThrottlerException" | tail -30

# 2. Verificar se é ataque ou uso legítimo
docker logs pub-backend 2>&1 | grep "RATE_LIMIT" | awk '{print $NF}' | sort | uniq -c

# 3. Se usuário legítimo afetado: aguardar janela de throttle resetar (1 min por padrão)

# 4. Para endpoints LGPD (5 req/min), verificar se não é bot:
docker logs pub-backend 2>&1 | grep "privacy-requests" | grep "429"

# 5. Se necessário aumentar limite (com cuidado):
# Editar throttle config no controller afetado
# NUNCA remover throttle de endpoints públicos
```

---

## Playbook 8 — Dados Sensíveis em Logs (P2)

**Sintoma:** Log contém CPF, email completo, senha ou token sem mascaramento

```bash
# 1. Identificar qual log e arquivo
docker logs pub-backend 2>&1 | grep -iE "\d{3}\.\d{3}\.\d{3}-\d{2}" | head -5  # CPF
docker logs pub-backend 2>&1 | grep -iE "senha=|password=" | head -5

# 2. Identificar o serviço que está logando
# Verificar qual Logger name aparece antes da linha problemática

# 3. Aplicar maskEmail(), maskCpf() ou maskToken() no código
# Ver: src/common/onboarding/onboarding-events.ts

# 4. Fazer deploy com correção urgente

# 5. Documentar e notificar DPO se dado foi exposto em log persistido
```

---

## Playbook 9 — Incidente de Segurança / Vazamento (P1)

**Sintoma:** Acesso não autorizado, dados expostos, breach suspeito

**Ações imediatas (< 30 min):**
1. Preservar todos os logs atuais
   ```bash
   docker logs pub-backend > /tmp/incident-$(date +%Y%m%d-%H%M).log 2>&1
   ```
2. Identificar IPs suspeitos nos logs
3. Bloquear IPs no Cloudflare (WAF rule)
4. Invalidar todos os JWT ativos (rotar `JWT_SECRET`)
   ```bash
   # ATENÇÃO: isso desconecta TODOS os usuários
   # Atualizar JWT_SECRET no .env e reiniciar
   docker restart pub-backend
   ```
5. Verificar quais dados foram acessados (audit_logs)

**Notificação (< 72h se confirmado vazamento):**
- Notificar ANPD: https://www.gov.br/anpd
- Notificar titulares afetados
- Registrar protocolo LGPD interno

**Pós-incidente:**
1. Root cause analysis
2. Corrigir vulnerabilidade
3. Atualizar documentação de segurança
4. Revisar logs das últimas 72h

---

## Contatos de Emergência

| Papel | Contato |
|-------|---------|
| DPO | dpo@pubsystem.com.br |
| DevOps | (canal interno) |
| ANPD | https://www.gov.br/anpd |
| Cloudflare | https://dash.cloudflare.com |
| Oracle Cloud | https://cloud.oracle.com |
| Sentry | https://sentry.io |

---

## Glossário

| Sigla | Significado |
|-------|-------------|
| RLS | Row Level Security (PostgreSQL) |
| WS | WebSocket |
| rid | Request ID (X-Request-Id header) |
| DPO | Data Protection Officer |
| ANPD | Autoridade Nacional de Proteção de Dados |
| P1/P2/P3/P4 | Prioridade de incidente |
