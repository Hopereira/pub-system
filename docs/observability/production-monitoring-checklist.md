# Checklist de Monitoramento — Pub System

**Data:** 2026-05-09  
**Fase:** 9 — Observabilidade mínima para produção

---

## Verificação Diária (automatizar via cron/uptime monitor)

- [ ] `GET https://api.pubsystem.com.br/health` → status 200
- [ ] `GET https://api.pubsystem.com.br/health/live` → `{"status":"ok"}`
- [ ] `GET https://api.pubsystem.com.br/health/ready` → todos os services `"up"`
- [ ] `GET https://api.pubsystem.com.br/legal/current-versions` → retorna versões válidas

```bash
# Script de verificação rápida (executar no terminal ou CI)
curl -sf https://api.pubsystem.com.br/health | jq .status
curl -sf https://api.pubsystem.com.br/health/live | jq .status
curl -sf https://api.pubsystem.com.br/health/ready | jq '.status'
```

---

## Verificação Semanal

### Backend
- [ ] Verificar logs de slow queries: `docker logs pub-backend 2>&1 | grep "SLOW QUERY"`
- [ ] Verificar erros 500: `docker logs pub-backend 2>&1 | grep "ERRO INTERNO"`
- [ ] Verificar falhas de auth: `docker logs pub-backend 2>&1 | grep "Falha na autenticação"`
- [ ] Verificar uptime: `GET /internal/status` → campo `uptime`
- [ ] Verificar memória: `GET /internal/status` → `performance.memory.heapPercent` < 80%
- [ ] Verificar conexões DB: `GET /internal/status` → `database.pool.waiting === 0`

### LGPD
- [ ] Verificar solicitações abertas há mais de 10 dias: `GET /admin/privacy-requests?status=PENDING`
- [ ] Verificar se há solicitações pendentes há mais de 14 dias (prazo legal: 15 dias úteis)

### Segurança
- [ ] Verificar tentativas de auth excessivas nos logs
- [ ] Verificar rate limit hits: `docker logs pub-backend 2>&1 | grep "RATE_LIMIT"`
- [ ] Verificar RLS risks: `docker logs pub-backend 2>&1 | grep "RLS_RISK"`

---

## Verificação Mensal

### Performance
- [ ] Executar análise de slow queries e revisar índices necessários
- [ ] Verificar crescimento do banco: `SELECT pg_size_pretty(pg_database_size(current_database()))`
- [ ] Revisar tabelas com mais crescimento (audit_logs, legal_acceptances, privacy_requests)
- [ ] Verificar que volume Docker `infra_postgres_data` tem espaço suficiente

### Segurança
- [ ] Revisar tokens JWT expirados acumulados na tabela `refresh_tokens`
- [ ] Verificar se há audit_logs suspeitos (muitos FAILED_LOGIN de mesmo IP)
- [ ] Revisar se SENTRY_DSN está ativo e recebendo eventos

### Dependências
- [ ] Verificar versão do Node.js no container
- [ ] Verificar atualizações críticas de segurança: `npm audit`

---

## Verificação Pré-Deploy

- [ ] Backend build passa: `npm run build`
- [ ] Todos os testes passam: `npm run test`
- [ ] `GET /health` responde 200 no ambiente de staging/local
- [ ] `GET /health/ready` responde com todos services `"up"`
- [ ] Login normal funcionando
- [ ] Login super admin funcionando
- [ ] Onboarding funcionando (se mudanças em `/registro`)
- [ ] LGPD endpoint: `GET /legal/current-versions` retornando corretamente
- [ ] Logs sem dados sensíveis (verificar com grep)

```powershell
# Verificar dados sensíveis em builds recentes
docker logs pub-backend 2>&1 | Select-String -Pattern "senha|password|secret|token=" | Select-String -NotMatch -Pattern "MASKED|bcrypt|hash|definida|set|Bearer"
```

---

## Thresholds de Alerta (AlertService)

| Métrica | Warning | Critical | Ação |
|---------|---------|----------|------|
| HTTP 500 | — | 5 em 60s | Ver incident playbook |
| Falhas de login | 20 em 5min | — | Investigar brute force |
| DB errors | — | 3 em 60s | Verificar conexão DB |
| Slow queries | > 200ms | > 1000ms | Analisar índices |
| Memória heap | > 70% | > 85% | Reiniciar container |
| Conexões DB esperando | > 0 | > 5 | Verificar pool |
| WS auth failure | 10 em 60s | — | Investigar cliente |

---

## Endpoints de Monitoramento

```bash
# Público (sem auth)
GET /health              # Load balancer probe
GET /health/live         # Liveness probe
GET /health/ready        # Readiness probe (DB, Redis, SMTP, RLS, BullMQ)
GET /legal/current-versions  # Versões legais vigentes

# Requer JWT válido
GET /health/metrics      # Memória, CPU, uptime detalhado

# Requer ADMIN ou SUPER_ADMIN
GET /internal/status     # Painel operacional completo
```

---

## Comandos Docker Úteis

```bash
# Ver logs em tempo real
docker logs -f pub-backend

# Ver últimas 100 linhas
docker logs --tail 100 pub-backend

# Filtrar por nível
docker logs pub-backend 2>&1 | grep -E "ERRO|ERROR|WARN|warn"

# Verificar slow queries
docker logs pub-backend 2>&1 | grep "SLOW QUERY"

# Verificar erros 500
docker logs pub-backend 2>&1 | grep "ERRO INTERNO"

# Uso de recursos
docker stats pub-backend pub-postgres

# Status dos containers
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

# Reiniciar backend (sem parar postgres)
docker restart pub-backend

# Ver uso de disco do volume
docker system df -v | grep infra_postgres_data
```

---

## Uptime Monitors Recomendados (gratuitos)

| Serviço | URL monitorada | Intervalo sugerido |
|---------|---------------|-------------------|
| UptimeRobot (free) | `https://api.pubsystem.com.br/health` | 5 min |
| Better Uptime | `https://api.pubsystem.com.br/health/live` | 1 min |
| GitHub Actions (cron) | Script de verificação | Diário |

---

## Integração com Alertas

```bash
# Configurar webhook para Slack/Discord
ALERT_WEBHOOK_URL=https://hooks.slack.com/services/T.../B.../xxx

# Verificar se alertas estão funcionando
curl -X POST $ALERT_WEBHOOK_URL \
  -H 'Content-type: application/json' \
  -d '{"text":"🧪 Teste de alerta Pub System"}'
```
