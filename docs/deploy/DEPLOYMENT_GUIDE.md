# Guia de Deploy — Pub System

**Infraestrutura:** VM Oracle (backend + banco) + Vercel (frontend)  
**Deploy automático:** Push em `main` → GitHub Actions → VM Oracle + Vercel

---

## 1. Visão Geral do Pipeline CI/CD

```
Push em main
  │
  ├─ Job: backend        → tsc + build + schema:sync + test
  ├─ Job: tenant-isolation → RLS tests + readiness check
  ├─ Job: frontend       → build Next.js
  ├─ Job: security       → npm audit
  │
  └─ Job: deploy-staging (apenas em push no main, após todos os jobs)
       ├─ Build imagem Docker (pub-backend:latest)
       ├─ Enviar repo.bundle via SSH para VM
       ├─ Enviar imagem via scp
       ├─ docker kill + docker rm pub-backend
       ├─ docker run pub-backend:latest
       ├─ Health check (15 tentativas × 10s = 150s timeout)
       ├─ Smoke test
       └─ Rollback automático em falha
```

---

## 2. Primeiro Deploy (nova VM)

### 2.1 Pré-requisitos na VM

```bash
# 1. Instalar Docker
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker ubuntu

# 2. Criar diretório do projeto
mkdir -p ~/pub-system
mkdir -p ~/backups
mkdir -p ~/gcs-credentials

# 3. Clonar repositório (ou enviar via bundle)
git clone https://github.com/Hopereira/pub-system.git ~/pub-system

# 4. Configurar .env
cp ~/pub-system/.env.example ~/pub-system/.env
nano ~/pub-system/.env   # Preencher todas as variáveis
```

### 2.2 Configurar .env de Produção

Variáveis obrigatórias:

```env
# Banco (usar POSTGRES_* para o container do banco)
POSTGRES_USER=pubuser
POSTGRES_PASSWORD=<SENHA_FORTE_GERADA>
POSTGRES_DB=pubsystem

# Backend (DB_* para o NestJS)
DB_HOST=postgres
DB_PORT=5432
DB_USER=pubuser
DB_PASSWORD=<MESMA_SENHA>
DB_DATABASE=pubsystem
DB_SSL=false

# Auth
JWT_SECRET=<MINIMO_64_CARACTERES_ALEATORIOS>
ADMIN_EMAIL=admin@seudominio.com.br
ADMIN_SENHA=<SENHA_FORTE>

# App
NODE_ENV=production
FRONTEND_URL=https://pubsystem.com.br
BACKEND_URL=https://api.pubsystem.com.br

# E-mail (opcional)
EMAIL_ENABLED=false

# Backup
BACKUP_DIR=/home/ubuntu/backups
BACKUP_MAX_AGE_HOURS=26

# RLS (iniciar com legacy em produção nova)
TENANT_SECURITY_MODE=legacy
RLS_ENABLED=false
RLS_DRY_RUN=false
```

### 2.3 Subir o banco primeiro

```bash
cd ~/pub-system

# Criar rede Docker
docker network create pub-network

# Subir PostgreSQL
docker run -d --name pub-postgres \
  --network pub-network \
  --network-alias postgres \
  -p 5432:5432 \
  -e POSTGRES_USER=pubuser \
  -e POSTGRES_PASSWORD=<SENHA> \
  -e POSTGRES_DB=pubsystem \
  -v pub-postgres-data:/var/lib/postgresql/data \
  --restart unless-stopped \
  postgres:17-alpine

# Subir Redis
docker run -d --name pub-redis \
  --network pub-network \
  --network-alias redis \
  -p 6379:6379 \
  -v pub-redis-data:/data \
  --restart unless-stopped \
  redis:7-alpine

# Verificar
docker ps
```

### 2.4 Build e start do backend

```bash
cd ~/pub-system
docker build -f backend/Dockerfile.micro -t pub-backend:latest ./backend

docker run -d --name pub-backend \
  --network pub-network \
  -p 3000:3000 \
  --env-file ~/pub-system/.env \
  -e NODE_ENV=production \
  -e DB_HOST=postgres \
  -e REDIS_HOST=redis \
  -v ~/pub-system/gcs-credentials.json:/app/gcs-credentials.json:ro \
  --restart unless-stopped \
  pub-backend:latest

# Verificar health
sleep 20 && curl http://localhost:3000/health
```

### 2.5 Configurar Nginx

```bash
# Copiar template
sudo cp ~/pub-system/nginx/pub-system.conf /etc/nginx/sites-available/pub-system
# Editar com os domínios corretos
sudo nano /etc/nginx/sites-available/pub-system
sudo ln -s /etc/nginx/sites-available/pub-system /etc/nginx/sites-enabled/
sudo nginx -t && sudo nginx -s reload
```

### 2.6 Configurar GitHub Secrets

No repositório GitHub → Settings → Secrets → Actions:

| Secret | Valor |
|--------|-------|
| `ORACLE_HOST` | IP ou hostname da VM |
| `ORACLE_USER` | `ubuntu` |
| `ORACLE_SSH_KEY` | Conteúdo da chave privada SSH |
| `CI_ADMIN_PASSWORD` | Senha do admin para testes E2E |
| `EMAIL_ENABLED` | `true` se quiser e-mails em produção |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Configurações SMTP |
| `FRONTEND_URL` | URL pública do frontend |
| `CLOUDFLARE_API_TOKEN` | Token da API Cloudflare |
| `CLOUDFLARE_ZONE_ID` | Zone ID do domínio no Cloudflare |

---

## 3. Deploy de Atualização

### Automático (recomendado)

```bash
git add .
git commit -m "feat: descrição da mudança"
git push origin main
# GitHub Actions cuida do resto
```

### Manual (emergência)

```bash
ssh -i ~/.ssh/oracle_key ubuntu@<HOST>
cd ~/pub-system

# Atualizar código
git pull origin main

# Rebuild
docker build -f backend/Dockerfile.micro -t pub-backend:latest ./backend

# Restart sem downtime
docker kill pub-backend && docker rm pub-backend
docker run -d --name pub-backend \
  --network pub-network \
  -p 3000:3000 \
  --env-file ~/pub-system/.env \
  -e NODE_ENV=production \
  -e DB_HOST=postgres \
  -e REDIS_HOST=redis \
  -v ~/pub-system/gcs-credentials.json:/app/gcs-credentials.json:ro \
  --restart unless-stopped \
  pub-backend:latest

# Health check
for i in {1..15}; do
  sleep 10
  curl -sf http://localhost:3000/health && echo "✅ OK" && break
  echo "Tentativa $i/15..."
done
```

---

## 4. Rollback

```bash
ssh -i ~/.ssh/oracle_key ubuntu@<HOST>
cd ~/pub-system
bash scripts/rollback.sh --force
```

O `rollback.sh` usa a imagem Docker anterior (`pub-backend:previous` tag).

**Para rollback de banco (CUIDADO — perda de dados):**
```bash
# Ver backups disponíveis
ls -lh ~/backups/

# Restore (destrói dados atuais)
docker exec -i pub-postgres pg_restore \
  -U pubuser -d pubsystem \
  --clean --if-exists \
  < ~/backups/pubsystem-YYYYMMDD-HHMM.dump
```

---

## 5. Frontend (Vercel)

O frontend é deployado automaticamente pelo Vercel ao detectar push em `main`.

**Variáveis de ambiente no Vercel** (Settings → Environment Variables):

```env
NEXT_PUBLIC_API_URL=https://api.pubsystem.com.br
NEXT_PUBLIC_LEGAL_ACCEPTANCE_V2_ENABLED=true
```

**Deploy manual via Vercel CLI:**
```bash
cd frontend
npx vercel --prod
```

---

## 6. Verificação Pós-Deploy

```bash
# 1. Health check
curl https://api.pubsystem.com.br/health

# 2. Readiness (banco + redis + jobs)
curl https://api.pubsystem.com.br/ready

# 3. Login funcional
curl -X POST https://api.pubsystem.com.br/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@seudominio.com.br","senha":"..."}'

# 4. Frontend carregando
curl -I https://pubsystem.com.br
```

---

## 7. Monitoramento Contínuo

- **Sentry:** `https://sentry.io/organizations/<org>/` — erros em tempo real
- **Health endpoint:** monitorar via UptimeRobot ou similar em `/health`
- **Logs:** `docker logs pub-backend -f` na VM
- **Super Admin:** `https://pubsystem.com.br/super-admin` — dashboard da plataforma
