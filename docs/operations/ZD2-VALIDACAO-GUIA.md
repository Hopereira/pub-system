# Guia de Validação ZD2 — Execução na VM

**Objetivo:** Validar que Blue-Green e Rollback Global funcionam antes de ativar em produção.

---

## ⚠️ IMPORTANTE

**NÃO execute em produção sem simulação prévia em staging.**

Este guia assume que você está executando na VM Oracle (IP: 134.65.248.235).

---

## Passo 0: Acessar a VM

```bash
# No terminal local (Linux/Mac/Git Bash)
ssh -i "private Key" ubuntu@134.65.248.235

# Ou se estiver no Windows com WSL:
# Copie a chave para WSL primeiro
cp "/mnt/d/Ficando_rico/Projetos/private Key" ~/.ssh/oracle_key
chmod 600 ~/.ssh/oracle_key
ssh -i ~/.ssh/oracle_key ubuntu@134.65.248.235
```

---

## Passo 1: Auditoria Inicial

Execute na VM:

```bash
cd ~/pub-system

# Verificar containers atuais
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'

# Saída esperada:
# NAMES                 STATUS          PORTS
# pub-postgres          Up X days       5432/tcp
# pub-backend           Up X hours      0.0.0.0:3000->3000/tcp   # ou pub-backend-blue

# Verificar imagens
docker images | grep pub-backend

# Verificar rede
docker network ls | grep pub

# Verificar espaço em disco
df -h /

# Verificar Nginx
sudo nginx -t
```

**Se `sudo nginx -t` falhar, PARE aqui.** Resolva o Nginx primeiro.

---

## Passo 2: Inicializar Blue-Green

```bash
cd ~/pub-system

# Verificar se scripts existem
ls -la scripts/deploy-blue-green.sh scripts/rollback-global.sh scripts/emergency-flags.sh scripts/init-blue-green.sh

# Executar inicialização
bash scripts/init-blue-green.sh

# Saída esperada:
# [INIT] Inicializando Blue-Green na VM...
# [INIT] Criando diretório /home/ubuntu/pub-system/deploy...
# [INIT] Detectado container na porta 3000
# [INIT] Estado inicial: blue (porta 3001)
# [INIT] releases.json criado
# [INIT] Nginx upstream já existe ou foi criado

# Verificar estado criado
cat ~/pub-system/deploy/active-color
cat ~/pub-system/deploy/releases.json
ls -la /etc/nginx/conf.d/backend-upstream.conf
```

---

## Passo 3: Testar Health Checks

```bash
# Verificar qual cor está ativa
ACTIVE=$(cat ~/pub-system/deploy/active-color)
echo "Ativo: $ACTIVE"

# Testar porta ativa
if [[ "$ACTIVE" == "blue" ]]; then
    curl -f http://localhost:3001/health && echo "✓ Blue OK"
else
    curl -f http://localhost:3002/health && echo "✓ Green OK"
fi

# Testar via Nginx (domínio interno)
curl -f http://localhost/health && echo "✓ Nginx OK"
```

---

## Passo 4: Simulação — Candidate Saudável

### 4.1 Preparar Nova Imagem (simulação)

```bash
# Se tiver uma nova imagem para testar:
docker images | grep pub-backend

# Usar a imagem mais recente (diferente da ativa)
# ou criar uma tag específica para teste:
docker tag pub-backend:latest pub-backend:test-green
```

### 4.2 Subir Candidate (Manual)

```bash
# Descobrir cor inativa
ACTIVE=$(cat ~/pub-system/deploy/active-color)
if [[ "$ACTIVE" == "blue" ]]; then
    INACTIVE="green"
    INACTIVE_PORT="3002"
else
    INACTIVE="blue"
    INACTIVE_PORT="3001"
fi

echo "Ativo: $ACTIVE | Inativo (candidate): $INACTIVE na porta $INACTIVE_PORT"

# Subir candidate na porta inativa (NÃO muda Nginx ainda)
docker run -d --name pub-backend-${INACTIVE} \
  -p ${INACTIVE_PORT}:3000 \
  --env-file ~/pub-system/.env \
  --network pub-network \
  --restart unless-stopped \
  pub-backend:test-green  # ou :latest

# Aguardar startup
sleep 10

# Testar health do candidate
curl -f http://localhost:${INACTIVE_PORT}/health && echo "✓ Candidate health OK"

# Testar readiness
curl -f http://localhost:${INACTIVE_PORT}/health/ready && echo "✓ Candidate ready OK"
```

### 4.3 Rodar Smoke no Candidate

```bash
# Rodar smoke crítico contra o candidate
export SMOKE_API_URL="http://localhost:${INACTIVE_PORT}"
cd ~/pub-system/backend
npm run smoke:critical

# Se passar, podemos prosseguir
# Se falhar, REMOVER candidate e investigar
```

### 4.4 Trocar Nginx (Simulação de Deploy)

```bash
# Atualizar Nginx para apontar para candidate
sudo tee /etc/nginx/conf.d/backend-upstream.conf <<EOF
upstream backend {
    server 127.0.0.1:${INACTIVE_PORT};
}
EOF

# Testar config
sudo nginx -t

# Recarregar
sudo systemctl reload nginx

# Atualizar estado
echo "$INACTIVE" > ~/pub-system/deploy/active-color

# Atualizar releases.json (simplificado)
cat > ~/pub-system/deploy/releases.json <<EOF
{
  "active": {
    "color": "$INACTIVE",
    "commit": "test123",
    "image": "pub-backend:test-green",
    "deployedAt": "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  },
  "previous": {
    "color": "$ACTIVE",
    "commit": "original",
    "image": "pub-backend:latest",
    "deployedAt": "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  }
}
EOF

# Verificar
cat ~/pub-system/deploy/active-color
curl -f http://localhost/health && echo "✓ Switch OK"
```

---

## Passo 5: Simulação — Rollback Global

Agora vamos testar o rollback (voltar para a versão anterior):

```bash
# Antes do rollback
echo "=== ANTES ==="
cat ~/pub-system/deploy/active-color
curl -s http://localhost/health | head -1

# Executar rollback
bash ~/pub-system/scripts/rollback-global.sh --force

# Depois do rollback
echo "=== DEPOIS ==="
cat ~/pub-system/deploy/active-color
curl -s http://localhost/health | head -1

# Verificar logs
cat ~/pub-system/deploy/rollback.log

# Resultado esperado:
# - active-color mudou de volta
# - Nginx aponta para porta anterior
# - Smoke passou
# - Tempo: ~5-10 segundos
```

---

## Passo 6: Simulação — Candidate Quebrado

Vamos provar que candidate ruim NÃO recebe tráfego:

```bash
# Limpar candidates anteriores
docker stop pub-backend-green pub-backend-blue 2>/dev/null || true
docker rm pub-backend-green pub-backend-blue 2>/dev/null || true

# Resetar para estado inicial
bash ~/pub-system/scripts/init-blue-green.sh

# Criar candidate QUEBRADO (configuração inválida)
docker run -d --name pub-backend-green \
  -p 3002:3000 \
  -e DATABASE_URL="postgresql://wrong:wrong@localhost/broken" \
  --network pub-network \
  pub-backend:latest

# Aguardar
sleep 5

# Verificar que está quebrado
curl -f http://localhost:3002/health 2>&1 && echo "ERRO: Deveria falhar" || echo "✓ Candidate quebrado confirmado"

# Tentar rodar smoke (deve FALHAR)
export SMOKE_API_URL="http://localhost:3002"
cd ~/pub-system/backend
npm run smoke:critical 2>&1 && echo "ERRO: Smoke deveria falhar" || echo "✓ Smoke falhou como esperado"

# PROVA: Se tivéssemos usado deploy-blue-green.sh, ele NÃO teria trocado o Nginx
# porque o smoke falhou antes do switch

# Limpar candidate quebrado
docker stop pub-backend-green && docker rm pub-backend-green
```

---

## Passo 7: Testar Kill Switch

```bash
# Verificar estado atual das flags
bash ~/pub-system/scripts/emergency-flags.sh list

# Desabilitar flag de teste (em staging)
bash ~/pub-system/scripts/emergency-flags.sh disable NEW_ORDER_FLOW_ENABLED

# Verificar mudança
bash ~/pub-system/scripts/emergency-flags.sh status NEW_ORDER_FLOW_ENABLED

# Recarregar backend (requer implementação no backend)
bash ~/pub-system/scripts/emergency-flags.sh reload

# Rodar smoke
bash ~/pub-system/scripts/emergency-flags.sh smoke

# Reabilitar
bash ~/pub-system/scripts/emergency-flags.sh enable NEW_ORDER_FLOW_ENABLED
```

---

## Passo 8: Limpeza e Reset

```bash
# Parar containers blue/green
docker stop pub-backend-blue pub-backend-green 2>/dev/null || true
docker rm pub-backend-blue pub-backend-green 2>/dev/null || true

# Resetar para container legado (se necessário)
docker run -d --name pub-backend \
  -p 3000:3000 \
  --env-file ~/pub-system/.env \
  --network pub-network \
  --restart unless-stopped \
  pub-backend:latest

# Resetar Nginx para porta 3000
sudo tee /etc/nginx/conf.d/backend-upstream.conf <<EOF
upstream backend {
    server 127.0.0.1:3000;
}
EOF
sudo nginx -t && sudo systemctl reload nginx

# Limpar estado blue-green
rm -rf ~/pub-system/deploy

echo "Reset completo. Sistema voltou ao modo legado."
```

---

## Passo 9: Ativação no CI (Após Validação)

Somente após todas as simulações passarem:

1. **Editar `.github/workflows/ci.yml`:**
   ```bash
   # Descomentar o job "Deploy Blue-Green (ZD2)"
   # e remover/comentar o job de deploy atual
   ```

2. **Testar em staging primeiro:**
   - Push para branch `staging`
   - Verificar deploy blue-green
   - Verificar rollback funciona

3. **Ativar em produção:**
   - Merge para `main`
   - Monitorar primeiro deploy

---

## Checklist de Validação

| Item | Status | Comando/Verificação |
|---|---|---|
| VM acessível | ☐ | `ssh ubuntu@134.65.248.235` |
| Docker funcionando | ☐ | `docker ps` |
| Nginx configurado | ☐ | `sudo nginx -t` |
| init-blue-green.sh executado | ☐ | `bash scripts/init-blue-green.sh` |
| active-color criado | ☐ | `cat ~/pub-system/deploy/active-color` |
| releases.json criado | ☐ | `cat ~/pub-system/deploy/releases.json` |
| Health OK | ☐ | `curl -f http://localhost:3001/health` |
| Candidate saudável testado | ☐ | Smoke passou na porta inativa |
| Candidate quebrado rejeitado | ☐ | Smoke falhou, Nginx NÃO trocou |
| Rollback global testado | ☐ | `rollback-global.sh --force` |
| Rollback < 10 segundos | ☐ | Medir tempo |
| Kill switch testado | ☐ | `emergency-flags.sh disable` |
| Banco não foi alterado | ☐ | Nenhum restore executado |
| Versão anterior preservada | ☐ | Container anterior ainda existe |

---

## Resolução de Problemas

### Problema: `docker: permission denied`

```bash
# Adicionar usuário ao grupo docker
sudo usermod -aG docker $USER
# Relogar ou:
newgrp docker
```

### Problema: `nginx: [emerg] bind() to 0.0.0.0:80 failed`

```bash
# Verificar se nginx está rodando
sudo systemctl status nginx

# Verificar portas em uso
sudo netstat -tlnp | grep :80

# Matar processo ocupando porta (se necessário)
sudo fuser -k 80/tcp
```

### Problema: Container não conecta ao postgres

```bash
# Verificar rede
docker network inspect pub-network

# Conectar manualmente
docker network connect pub-network pub-backend-blue
docker network connect pub-network pub-backend-green
```

---

## Resultado Esperado

Após validação bem-sucedida:

```
✅ Blue-Green funciona em staging
✅ Candidate ruim não recebe tráfego
✅ Rollback global foi executado com sucesso
✅ Kill switch funciona sem Super Admin
✅ Banco não é alterado no rollback
✅ Versão anterior fica preservada
✅ Smoke crítico roda depois do rollback
✅ Nginx reload funciona
✅ CI blue-green pode ser ativado manualmente
```

**SOMENTE então descomente o job no CI.**

---

**Guia criado:** 28/05/2026  
**Versão:** ZD2-VALIDAÇÃO  
**Próximo passo:** Executar simulações na VM
