# Incidente P0 Global — Sistema Inteiro Quebrado

**Runbook ZD3 — Rollback Global Imediato**  
**Atualizado:** 30/05/2026 — ZD3 ativo (blue-green automático em push/main)

---

## Quando Usar Este Runbook

Execute este runbook quando:

- ✅ Todos os tenants começam a falhar simultaneamente
- ✅ Painel Super Admin quebra (inacessível ou erro 500)
- ✅ Login global para de funcionar
- ✅ API retorna 500 em todas as rotas
- ✅ Pedidos, comandas, caixa ficam indisponíveis
- ✅ Deploy recém-publicado com impacto geral evidente

**NÃO use para:**
- Problema isolado em um único tenant → Use runbook específico
- Bug funcional não-crítico → Fix forward (hotfix)
- Performance degradada mas sistema funcionando → Monitorar e otimizar

---

## Ação Imediata (Primeiros 5 minutos)

### 1. Congelar Novos Deploys

```bash
# No GitHub Actions: Cancelar pipelines em execução
# Ou bloquear merges na branch main temporariamente
```

### 2. Identificar Status Atual

```bash
ssh -i "private Key" ubuntu@134.65.248.235
cd ~/pub-system
cat deploy/active-color
cat deploy/releases.json | jq '.active, .previous'
```

### 3. Verificar Saúde dos Containers

```bash
# Verificar se blue e green estão rodando
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' | grep pub-backend

# Health check rápido
curl -s http://localhost:3001/health | jq .
curl -s http://localhost:3002/health | jq .
```

---

## Rollback Global Backend (Segundos)

### Opção A: Rollback Automático (Recomendado)

```bash
ssh -i "private Key" ubuntu@134.65.248.235
cd ~/pub-system

# Rollback imediato para versão anterior (code-only)
bash scripts/rollback-global.sh --force
```

**Tempo esperado:** 5-10 segundos

### Opção B: Rollback Manual (Emergência)

Se o script falhar, execute manualmente:

```bash
# 1. Descobrir cor ativa e anterior
ACTIVE=$(cat ~/pub-system/deploy/active-color)
if [ "$ACTIVE" = "blue" ]; then
    PREVIOUS="green"
    PREVIOUS_PORT=3002
else
    PREVIOUS="blue"
    PREVIOUS_PORT=3001
fi

# 2. Verificar se anterior está saudável
curl -sf "http://localhost:${PREVIOUS_PORT}/health" || {
    echo "ERRO: Container anterior não está saudável!"
    exit 1
}

# 3. Trocar Nginx
sudo tee /etc/nginx/conf.d/backend-upstream.conf > /dev/null <<EOF
upstream backend {
    server 127.0.0.1:${PREVIOUS_PORT};
}
EOF

# 4. Recarregar Nginx
sudo nginx -t && sudo systemctl reload nginx

# 5. Atualizar arquivo de estado
echo "$PREVIOUS" > ~/pub-system/deploy/active-color

# 6. Validar
curl -s https://api.pubsystem.com.br/health | jq .
```

---

## Rollback Frontend Vercel

### Se o Frontend Também Estiver Quebrado

1. **Acessar Vercel Dashboard**
   - URL: https://vercel.com/dashboard
   - Projeto: pub-system-frontend

2. **Identificar Deployment Saudável**
   - Ir em "Deployments"
   - Encontrar último deployment antes do problema
   - Verificar se "Preview" funciona

3. **Promover Deployment Anterior**
   - Click nos "..." do deployment saudável
   - Selecionar "Promote to Production"
   - Confirmar

4. **Validar**
   - https://app.pubsystem.com.br/login
   - https://app.pubsystem.com.br/super-admin

### Via CLI (Se tiver acesso)

```bash
# Listar deployments
vercel --version  # Verificar CLI instalado
vercel list

# Promover deployment específico
vercel promote <deployment-url>
```

---

## Kill Switch — Desligar Feature Flags

Se o problema for causado por uma feature específica:

```bash
ssh -i "private Key" ubuntu@134.65.248.235
cd ~/pub-system

# Listar flags atuais
bash scripts/emergency-flags.sh list

# Desligar flag suspeita (exemplo: novo fluxo de pedidos)
bash scripts/emergency-flags.sh disable NEW_ORDER_FLOW_ENABLED

# Recarregar backend
bash scripts/emergency-flags.sh reload

# Validar
bash scripts/emergency-flags.sh smoke
```

**Flags que podem ser desligadas em emergência:**

| Flag | Impacto de Desligar |
|------|---------------------|
| `AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED` | Funcionários precisarão ativação manual |
| `FUNCIONARIOS_WS_ENABLED` | Notificações em tempo real param |
| `NEW_ORDER_FLOW_ENABLED` | Volta para fluxo antigo de pedidos |
| `NEW_CHECKOUT_FLOW_ENABLED` | Volta para checkout antigo |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | Webhooks menos seguros (aceitável temporariamente) |
| `PUSH_NOTIFICATIONS_ENABLED` | Push notifications param |

---

## Validação Pós-Rollback

### Checklist Obrigatório

Após qualquer rollback, verificar:

```bash
# 1. Health check geral
curl -s https://api.pubsystem.com.br/health | jq '.status'
# Esperado: "ok"

# 2. Readiness check
curl -s https://api.pubsystem.com.br/health/ready | jq '.status'
# Esperado: "ok"

# 3. Login Super Admin (via smoke test)
cd ~/pub-system/backend
SMOKE_API_URL=https://api.pubsystem.com.br npm run smoke:critical
# Esperado: Todos os testes passam
```

### Validação Manual (se smoke falhar)

1. **Acessar /super-admin**
   - Login deve funcionar
   - Dashboard deve carregar sem 500

2. **Acessar tenant demo**
   - https://app.pubsystem.com.br/login
   - Login com credenciais de teste

3. **Testar fluxo de pedido**
   - Criar pedido rápido
   - Verificar se aparece na cozinha

4. **Verificar caixa**
   - Acessar /caixa
   - Listar comandas abertas

---

## Smoke Crítico Pós-Rollback

### Executar Smoke Completo

```bash
ssh -i "private Key" ubuntu@134.65.248.235
cd ~/pub-system/backend

export SMOKE_SUPERADMIN_EMAIL="superadmin@pubsystem.com.br"
export SMOKE_SUPERADMIN_PASSWORD="***"  # De .env
export SMOKE_TENANT_ADMIN_EMAIL="admin@demo.pubsystem.com.br"
export SMOKE_TENANT_ADMIN_PASSWORD="***"
export SMOKE_API_URL="https://api.pubsystem.com.br"

npm run smoke:critical
```

### Se Smoke Falhar

1. **Registrar Incidente P0**
   - Slack: #incidents
   - Email: on-call@pubsystem.com.br

2. **Parar Automatizações**
   - Não executar mais rollbacks automáticos
   - Aguardar equipe senior

3. **Coletar Evidências**
   ```bash
   # Logs do backend
   docker logs pub-backend-blue --tail 500 > /tmp/rollback-failure-blue.log
   docker logs pub-backend-green --tail 500 > /tmp/rollback-failure-green.log
   
   # Logs do Nginx
   sudo tail -n 500 /var/log/nginx/pub-backend-error.log > /tmp/nginx-errors.log
   
   # Estado do sistema
   docker ps > /tmp/docker-state.log
   cat deploy/releases.json > /tmp/releases-state.log
   ```

---

## O Que NÃO Fazer

| ❌ NUNCA FAÇA | Motivo |
|---------------|--------|
| Restaurar banco automaticamente | Perda de dados dos clientes |
| Rodar migration down sem aprovação | Pode corromper dados |
| `git pull` na VM | Quebra o estado conhecido |
| `docker system prune --volumes` | Apaga dados persistentes |
| `docker build` na VM | Lento (30min) e consome RAM |
| Apagar logs | Perde evidências para investigação |
| Debugar por tentativa em produção | Piora o incidente |
| Depender do painel Super Admin para emergência | Painel pode estar quebrado |

---

## Comunicação Durante Incidente

### Template de Comunicação (Slack)

```
🚨 INCIDENTE P0 — Sistema Indisponível

Status: Investigando → Identificado → Rollback em andamento → Resolvido
Impacto: Todos os tenants / Login / Pedidos / Caixa

Ações tomadas:
- [X] Congelado deploys
- [X] Identificado causa: [deploy X / feature Y]
- [X] Rollback backend executado
- [X] Rollback frontend executado (se aplicável)
- [ ] Validação completa

ETA para resolução: 10 minutos

Atualizações a cada 5 minutos neste thread.
```

### Após Resolução

```
✅ RESOLVIDO — Incidente P0

Duração: XX minutos
Causa raiz: [Descrição técnica]
Ação corretiva: [O que foi feito]
Prevenção: [Como evitar no futuro]

Post-mortem em: docs/incidents/YYYY-MM-DD-p0-[descricao].md
```

---

## Recuperação Após Rollback

### Quando o Sistema Estável

1. **Investigar Causa Raiz**
   - Analisar logs do deployment que quebrou
   - Identificar commit problemático
   - Reproduzir em staging

2. **Correção**
   - Desenvolver hotfix
   - Testar em staging
   - Code review obrigatório

3. **Novo Deploy**
   - Usar o fluxo blue-green normal
   - Smoke crítico completo
   - Monitoramento intenso nas primeiras 30 min

4. **Post-Mortem**
   - Documentar o incidente
   - Identificar melhorias no processo
   - Atualizar runbooks se necessário

---

## Referências Rápidas

| Recurso | Local/Comando |
|---------|---------------|
| Active color | `cat ~/pub-system/deploy/active-color` |
| Releases | `cat ~/pub-system/deploy/releases.json` |
| Logs deploy | `cat ~/pub-system/deploy/deploy.log` |
| Logs rollback | `cat ~/pub-system/deploy/rollback.log` |
| Flags de emergência | `cat ~/pub-system/deploy/emergency-flags.env` |
| Script rollback-global | `bash ~/pub-system/scripts/rollback-global.sh` |
| Script emergency-flags | `bash ~/pub-system/scripts/emergency-flags.sh` |
| Nginx config | `/etc/nginx/conf.d/backend-upstream.conf` |
| VM IP | 134.65.248.235 |
| SSH Key | `D:\Ficando_rico\Projetos\private Key\` |

---

## Contatos

| Função | Contato |
|--------|---------|
| On-Call SRE | on-call@pubsystem.com.br |
| Tech Lead | tech-lead@pubsystem.com.br |
| Slack #incidents | https://pubsystem.slack.com/archives/incidents |

---

**Última atualização:** 2026-05-28  
**Versão:** ZD2  
**Próxima revisão:** Após primeiro incidente P0 ou trimestral
