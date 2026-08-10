# Blue-Green Deployment — Pub System (ZD3)

**Documento:** Estratégia de Blue-Green Deploy  
**Versão:** 3.0  
**Data:** 30/05/2026  
**Status:** ✅ **Deploy Padrão Manual Explícito (ZD3 ativo)**

> **ZD3:** Blue-green é o deploy padrão de produção, mas exige execução manual explícita via `workflow_dispatch` com `deploy_strategy=blue-green`. Push para `main` executa CI/checks e não autoriza deploy de produção. Rollback global em ~3s via troca de upstream Nginx sem tocar banco.

---

## Implementação ZD2 (Real)

Esta seção documenta a implementação **concreta** do Blue-Green no Pub System.

### Scripts Disponíveis

| Script | Propósito | Local |
|--------|-----------|-------|
| `deploy-blue-green.sh` | Deploy completo com switch automático | `scripts/deploy-blue-green.sh` |
| `rollback-global.sh` | Rollback imediato (segundos) | `scripts/rollback-global.sh` |
| `emergency-flags.sh` | Kill switch sem depender do painel | `scripts/emergency-flags.sh` |

### Arquivos de Estado

```
~/pub-system/deploy/
├── active-color           # "blue" ou "green"
├── releases.json          # Registro de releases
├── deploy.log             # Log de deploys
├── rollback.log           # Log de rollbacks
└── emergency-flags.env    # Feature flags de emergência
```

### Configuração Nginx

```bash
# Arquivo gerenciado automaticamente
/etc/nginx/conf.d/backend-upstream.conf

# Conteúdo exemplo:
upstream backend {
    server 127.0.0.1:3001;  # blue ou green
}
```

Template: `infra/nginx/backend-blue-green.conf.example`

---

## 1. Visão Geral

O **Blue-Green Deployment** é a evolução do pattern de **Container Candidato** já implementado no Pub System. Enquanto o candidato valida antes de promover, o Blue-Green mantém dois ambientes completos (blue = atual, green = novo) e troca o tráfego instantaneamente após validação.

### Diferenças

| Aspecto | Container Candidato | Blue-Green |
|---------|---------------------|------------|
| Ambientes | 1 produção + 1 candidato | 2 produções idênticas (blue/green) |
| Portas | 3000 (prod), 3001 (cand) | 3000 (blue), 3001 (green) ou subdomínios |
| Switch | Docker rename + recreate | Nginx proxy_pass swap |
| Rollback | 30s (recreate container) | 5s (switch nginx config) |
| Recursos | Menor (um container extra) | Maior (dois ambientes completos) |
| Banco | Compartilhado | Compartilhado (atenção!) |

---

## 2. Arquitetura Blue-Green

```
┌─────────────────────────────────────────────────────────────────────┐
│                           USERS                                      │
└─────────────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────────────┐
│                        CLOUDFLARE                                   │
│                   (api.pubsystem.com.br)                            │
└─────────────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────────────┐
│                         NGINX (VM Oracle)                           │
│  ┌─────────────────┐                                              │
│  │  Location /api  │ ──► proxy_pass decision                      │
│  │                 │     (blue:3000 ou green:3001)                │
│  └─────────────────┘                                              │
└─────────────────────────────────────────────────────────────────────┘
                      ↓                           ↓
            ┌──────────────┐              ┌──────────────┐
            │   BLUE       │              │   GREEN      │
            │  (Active)    │              │  (Staging)   │
            │  :3000       │              │  :3001       │
            │              │              │              │
            │  pub-backend │              │  pub-backend │
            │  -blue       │              │  -green      │
            └──────────────┘              └──────────────┘
                      │                           │
                      └───────────┬───────────────┘
                                  ↓
                    ┌──────────────────────┐
                    │   PostgreSQL         │
                    │   (Shared DB)        │
                    │                      │
                    │   pub-postgres       │
                    └──────────────────────┘
```

---

## 3. Fluxo de Deploy Blue-Green

### Fase 1: Preparação (Pre-Deploy)

```bash
# Status inicial: BLUE ativo, GREEN inativo (ou com versão anterior)
VM$ docker ps
# pub-backend-blue   :3000    ← ATIVO (recebe tráfego)
# pub-backend-green  :3001   ← INATIVO ou versão antiga
```

### Fase 2: Deploy para GREEN

```bash
# 1. Build e push da nova imagem
CI/CD ──► pub-backend:candidate

# 2. Deploy para GREEN (não afeta tráfego)
VM$ docker stop pub-backend-green 2>/dev/null || true
VM$ docker rm pub-backend-green 2>/dev/null || true
VM$ docker run -d --name pub-backend-green \
  -p 3001:3000 \
  --env-file ~/pub-system/.env \
  pub-backend:candidate

# 3. Validar GREEN
VM$ curl -sf http://localhost:3001/health || echo "❌ Green health FAIL"
VM$ npm run smoke:critical  # apontar para :3001
```

### Fase 3: Smoke Tests em GREEN

```bash
# Smoke tests intensivos no GREEN antes de trocar tráfego
# - Health check completo
# - Login flow
# - CRUD crítico
# - Performance baseline

VM$ SMOKE_API_URL=http://localhost:3001 npm run smoke:critical
# Se PASS → prosseguir para switch
# Se FAIL → manter BLUE, investigar GREEN
```

### Fase 4: Switch de Tráfego

```bash
# 1. Atualizar Nginx para apontar para GREEN (:3001)
VM$ sudo tee /etc/nginx/sites-available/api << 'EOF'
upstream backend {
    server localhost:3001;  # ← Switch para GREEN
    # server localhost:3000;  # BLUE (backup)
}

server {
    listen 443 ssl;
    server_name api.pubsystem.com.br;
    
    location /api {
        proxy_pass http://backend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        
        # Timeouts para cold start
        proxy_connect_timeout 30s;
        proxy_send_timeout 30s;
        proxy_read_timeout 30s;
    }
}
EOF

# 2. Reload nginx (zero-downtime switch)
VM$ sudo nginx -t && sudo nginx -s reload

# 3. GREEN agora é PRODUÇÃO
```

### Fase 5: Monitoramento e Cleanup

```bash
# 1. Monitorar por 5-15 minutos
VM$ watch -n 5 'curl -sf https://api.pubsystem.com.br/health && echo "OK" || echo "FAIL"'

# 2. Se tudo OK, BLUE vira "standby" (versão anterior para rollback rápido)
VM$ docker rename pub-backend-blue pub-backend-previous

# 3. Se problema detectado → rollback instantâneo (veja seção 5)
```

---

## 4. Configuração Nginx para Blue-Green

### nginx.conf — Configuração Ativa

```nginx
# /etc/nginx/sites-available/api.pubsystem.com.br

upstream backend_active {
    server localhost:3000;  # BLUE
}

upstream backend_staging {
    server localhost:3001;  # GREEN
}

# Health check endpoint interno
server {
    listen 127.0.0.1:8080;
    
    location /health/blue {
        proxy_pass http://backend_active/health;
        access_log off;
    }
    
    location /health/green {
        proxy_pass http://backend_staging/health;
        access_log off;
    }
}

# API principal
server {
    listen 443 ssl http2;
    server_name api.pubsystem.com.br;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    # Rate limiting
    limit_req_zone $binary_remote_addr zone=api:10m rate=100r/s;
    
    location /api {
        limit_req zone=api burst=20 nodelay;
        
        # Switch dinâmico via map ou hardcoded
        proxy_pass http://backend_active;
        
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Timeouts
        proxy_connect_timeout 30s;
        proxy_send_timeout 30s;
        proxy_read_timeout 30s;
    }
    
    # Status endpoint para monitoramento
    location /nginx_status {
        stub_status on;
        allow 127.0.0.1;
        deny all;
    }
}
```

### Script de Switch

```bash
#!/bin/bash
# /home/ubuntu/pub-system/scripts/switch-traffic.sh

# switch-traffic.sh [blue|green]

TARGET=$1

if [ "$TARGET" != "blue" ] && [ "$TARGET" != "green" ]; then
    echo "Usage: $0 [blue|green]"
    exit 1
fi

NGINX_CONF="/etc/nginx/sites-available/api"

echo "🔄 Switching traffic to $TARGET..."

if [ "$TARGET" == "blue" ]; then
    sudo sed -i 's/server localhost:3001/server localhost:3000/' $NGINX_CONF
else
    sudo sed -i 's/server localhost:3000/server localhost:3001/' $NGINX_CONF
fi

# Test nginx config
if sudo nginx -t; then
    sudo nginx -s reload
    echo "✅ Traffic switched to $TARGET"
    
    # Log the switch
    echo "$(date): Switched to $TARGET" >> ~/pub-system/logs/traffic-switches.log
else
    echo "❌ Nginx config test failed — no changes made"
    exit 1
fi
```

---

## 5. Rollback Blue-Green

### 5.1 Rollback Instantâneo (5 segundos)

```bash
# Se detectar problema após switch para GREEN:
VM$ sudo ~/pub-system/scripts/switch-traffic.sh blue

# BLUE (versão anterior) continua rodando na :3000
# GREEN (nova versão) continua na :3001 para investigação
```

### 5.2 Rollback com Verificação

```bash
#!/bin/bash
# rollback-bluegreen.sh

GREEN_HEALTH=$(curl -sf http://localhost:3001/health > /dev/null && echo "OK" || echo "FAIL")

if [ "$GREEN_HEALTH" == "FAIL" ]; then
    echo "🚨 GREEN health FAIL — initiating rollback..."
    ~/pub-system/scripts/switch-traffic.sh blue
    
    # Notificar
    curl -X POST $SLACK_WEBHOOK_URL \
      -d '{"text":"🚨 Rollback executed — GREEN unhealthy, switched to BLUE"}' 2>/dev/null || true
    
    exit 1
fi

echo "✅ GREEN healthy"
```

---

## 6. Vantagens vs Container Candidato

| Cenário | Container Candidato | Blue-Green |
|---------|---------------------|------------|
| Rollback time | 30s (recreate) | 5s (nginx reload) |
| Zero-downtime deploy | ✅ Sim | ✅ Sim (melhor) |
| Testes em "quase-produção" | ✅ Porta 3001 | ✅ Porta 3001 (isolado) |
| Rollback automático | ✅ Health fail → remove | ✅ Health fail → switch |
| Investigação pós-falha | Logs do candidato removido | GREEN preservado para debug |
| Complexidade | Baixa | Média (requer nginx config) |
| Recursos extra | 1 container temporário | 1 container permanente (standby) |
| Hot-swap de versões | ❌ Não | ✅ Sim (blue ↔ green instantâneo) |

---

## 7. Implementação no Pub System

### Fase Atual: Container Candidato ✅

O Pub System já implementa o pattern de **Container Candidato** (ZD-GLOBAL):

```yaml
# CI/CD:
1. Deploy candidato na :3001
2. Smoke tests na :3001
3. Se OK: parar :3000, promover :3001 → :3000
4. Se FAIL: remover candidato, manter :3000
```

### Próxima Fase: Blue-Green (Opcional)

Para implementar Blue-Green completo:

1. **Mudança na arquitetura:**
   - Manter sempre dois containers: `:3000` (ativo) e `:3001` (standby/previous)
   - Nginx como reverse proxy com upstream dinâmico
   - Script de switch automático

2. **Benefícios adicionais:**
   - Rollback em 5s vs 30s
   - A/B testing possível (10% tráfego para green)
   - Canary releases

3. **Trade-offs:**
   - Mais complexidade operacional
   - Mais uso de memória (2 containers)
   - Necessita manutenção do nginx config

---

## 8. Decisão: Candidato vs Blue-Green

### Recomendação para Pub System

| Critério | Avaliação |
|----------|-----------|
| Volume de deploys | 2-3 por semana → Container Candidato suficiente |
| Criticalidade | Alta (P0 downtime custa caro) → Blue-Green justificado |
| Recursos VM | 1GB RAM → Container Candidato (dois containers = ~700MB usado) |
| Time SRE | Pequeno → Container Candidato mais simples |

**Veredito:** Manter **Container Candidato** como padrão. Blue-Green como evolução futura se necessário.

### Quando Evoluir para Blue-Green?

- [ ] Volume de deploys aumenta para 10+ por semana
- [ ] Rollback de 30s se torna problemático
- [ ] Necessidade de A/B testing ou canary releases
- [ ] VM tem recursos sobrando (2GB+ RAM)

---

## 9. Monitoramento Blue-Green

### Métricas Importantes

```bash
# Comando: Verificar split de tráfego (se houver)
VM$ tail -1000 /var/log/nginx/access.log | \
  awk '{print $7}' | \
  grep -E ':(3000|3001)' | \
  sort | uniq -c

# Saída esperada:
#   523 localhost:3000   ← Blue
#    47 localhost:3001   ← Green (recentemente ativado)
```

### Alertas

| Alerta | Condição | Ação |
|--------|----------|------|
| `green_health_fail` | `/health` na :3001 falha | Não fazer switch, investigar |
| `blue_health_fail` | `/health` na :3000 falha | Switch imediato para green |
| `traffic_imbalance` | >90% em um lado após switch | Verificar nginx config |

---

## 10. Resumo de Comandos

```bash
# Verificar status dos dois ambientes
VM$ docker ps | grep pub-backend

# Health check de ambos
VM$ curl -sf http://localhost:3000/health && echo "BLUE OK" || echo "BLUE FAIL"
VM$ curl -sf http://localhost:3001/health && echo "GREEN OK" || echo "GREEN FAIL"

# Switch manual
VM$ sudo ~/pub-system/scripts/switch-traffic.sh green
VM$ sudo ~/pub-system/scripts/switch-traffic.sh blue

# Smoke test no green
VM$ SMOKE_API_URL=http://localhost:3001 npm run smoke:critical
```

---

## 11. Referências

- [Martin Fowler — Blue-Green Deployment](https://martinfowler.com/bliki/BlueGreenDeployment.html)
- [Martin Fowler — Canary Release](https://martinfowler.com/bliki/CanaryRelease.html)
- [Nginx Load Balancing](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/)
- [Incident Runbook](./INCIDENT_RUNBOOK.md) — Rollback procedures
- [Feature Flags](./FEATURE_FLAGS.md) — Kill switches

---

**Data de criação:** 28/05/2026  
**Última atualização:** 28/05/2026  
**Responsável:** SRE / Arquitetura
