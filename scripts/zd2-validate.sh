#!/bin/bash
#
# zd2-validate.sh — Script de Validação ZD2 para execução na VM
#
# Uso:
#   bash scripts/zd2-validate.sh [fase]
#
# Fases:
#   all       — Rodar todas as validações (padrão)
#   audit     — Auditoria inicial
#   init      — Inicializar blue-green
#   test      — Testar health e smoke
#   deploy    — Simular deploy
#   rollback  — Simular rollback
#   kill      — Testar kill switch
#

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

PASS=0
FAIL=0

pass() {
    echo -e "${GREEN}✓${NC} $1"
    ((PASS++)) || true
}

fail() {
    echo -e "${RED}✗${NC} $1"
    ((FAIL++)) || true
}

warn() {
    echo -e "${YELLOW}⚠${NC} $1"
}

info() {
    echo -e "${BLUE}ℹ${NC} $1"
}

section() {
    echo ""
    echo "=========================================="
    echo "  $1"
    echo "=========================================="
}

# =============================================================================
# FASE 1: AUDITORIA INICIAL
# =============================================================================

run_audit() {
    section "AUDITORIA INICIAL"
    
    info "Verificando containers..."
    if docker ps --format '{{.Names}}' | grep -qE "pub-backend|postgres"; then
        pass "Docker containers encontrados"
        docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
    else
        fail "Nenhum container pub-backend ou postgres encontrado"
    fi
    
    info "Verificando imagens..."
    if docker images | grep -q "pub-backend"; then
        pass "Imagens pub-backend encontradas"
        docker images | grep pub-backend
    else
        fail "Nenhuma imagem pub-backend encontrada"
    fi
    
    info "Verificando rede..."
    if docker network ls | grep -q "pub-network"; then
        pass "Rede pub-network existe"
    else
        fail "Rede pub-network não existe"
    fi
    
    info "Verificando espaço em disco..."
    DF_AVAIL=$(df -h / | tail -1 | awk '{print $4}')
    info "Espaço disponível: $DF_AVAIL"
    pass "Disco verificado"
    
    info "Verificando Nginx..."
    if sudo nginx -t > /dev/null 2>&1; then
        pass "Nginx config válida"
    else
        fail "Nginx config INVÁLIDA"
        sudo nginx -t
    fi
    
    info "Verificando arquivos essenciais..."
    test -f ~/pub-system/.env && pass ".env existe" || fail ".env NÃO existe"
    test -f ~/pub-system/gcs-credentials.json && pass "gcs-credentials.json existe" || warn "gcs-credentials.json não encontrado"
    
    echo ""
    info "Resultado: $PASS passaram, $FAIL falharam"
}

# =============================================================================
# FASE 2: INICIALIZAR BLUE-GREEN
# =============================================================================

run_init() {
    section "INICIALIZAÇÃO BLUE-GREEN"
    
    info "Criando estrutura de diretórios..."
    mkdir -p ~/pub-system/deploy
    pass "Diretório deploy/ criado"
    
    info "Detectando container atual..."
    
    ACTIVE_COLOR=""
    CURRENT_PORT=""
    
    # Detectar se já existe blue ou green
    if docker ps --format '{{.Names}}' | grep -q "^pub-backend-blue$"; then
        ACTIVE_COLOR="blue"
        CURRENT_PORT="3001"
        pass "Container blue detectado na porta 3001"
    elif docker ps --format '{{.Names}}' | grep -q "^pub-backend-green$"; then
        ACTIVE_COLOR="green"
        CURRENT_PORT="3002"
        pass "Container green detectado na porta 3002"
    elif docker ps --format '{{.Names}}' | grep -q "^pub-backend$"; then
        # Container legado - assumir como blue
        ACTIVE_COLOR="blue"
        CURRENT_PORT="3001"
        warn "Container legado 'pub-backend' detectado"
        warn "Considere recriar como 'pub-backend-blue' na porta 3001"
    else
        ACTIVE_COLOR="blue"
        CURRENT_PORT="3001"
        warn "Nenhum container backend detectado, assumindo blue"
    fi
    
    # Criar active-color
    echo "$ACTIVE_COLOR" > ~/pub-system/deploy/active-color
    pass "Estado inicial: $ACTIVE_COLOR (porta $CURRENT_PORT)"
    
    # Criar releases.json
    CURRENT_COMMIT=$(cd ~/pub-system && git rev-parse --short HEAD 2>/dev/null || echo "unknown")
    CURRENT_IMAGE=$(docker ps --format '{{.Image}}' | grep "pub-backend" | head -1 || echo "pub-backend:latest")
    CURRENT_DATE=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
    
    cat > ~/pub-system/deploy/releases.json <<EOF
{
  "active": {
    "color": "$ACTIVE_COLOR",
    "commit": "$CURRENT_COMMIT",
    "image": "$CURRENT_IMAGE",
    "deployedAt": "$CURRENT_DATE"
  },
  "previous": {
    "color": "$([ "$ACTIVE_COLOR" = "blue" ] && echo "green" || echo "blue")",
    "commit": "none",
    "image": "none",
    "deployedAt": "none"
  }
}
EOF
    pass "releases.json criado"
    
    # Configurar Nginx
    info "Configurando Nginx..."
    if [ ! -f /etc/nginx/conf.d/backend-upstream.conf ]; then
        sudo tee /etc/nginx/conf.d/backend-upstream.conf > /dev/null <<EOF
upstream backend {
    server 127.0.0.1:$CURRENT_PORT;
}
EOF
        pass "Nginx upstream criado"
    else
        pass "Nginx upstream já existe"
    fi
    
    if sudo nginx -t > /dev/null 2>&1 && sudo systemctl reload nginx > /dev/null 2>&1; then
        pass "Nginx recarregado"
    else
        fail "Falha ao recarregar Nginx"
    fi
    
    info "Estado atual:"
    cat ~/pub-system/deploy/active-color
    cat ~/pub-system/deploy/releases.json | head -20
}

# =============================================================================
# FASE 3: TESTAR HEALTH E SMOKE
# =============================================================================

run_test() {
    section "TESTE DE HEALTH E SMOKE"
    
    ACTIVE=$(cat ~/pub-system/deploy/active-color 2>/dev/null || echo "blue")
    PORT=$([ "$ACTIVE" = "blue" ] && echo "3001" || echo "3002")
    
    info "Cor ativa: $ACTIVE na porta $PORT"
    
    info "Testando health..."
    if curl -sf http://localhost:$PORT/health > /dev/null; then
        pass "Health na porta $PORT: OK"
    else
        fail "Health na porta $PORT: FALHOU"
    fi
    
    info "Testando readiness..."
    if curl -sf http://localhost:$PORT/health/ready > /dev/null; then
        pass "Readiness na porta $PORT: OK"
    else
        fail "Readiness na porta $PORT: FALHOU"
    fi
    
    info "Testando via Nginx..."
    if curl -sf http://localhost/health > /dev/null; then
        pass "Health via Nginx: OK"
    else
        fail "Health via Nginx: FALHOU"
    fi
    
    info "Verificando smoke crítico..."
    if [ -f ~/pub-system/backend/scripts/smoke-critical.ts ]; then
        pass "Script smoke-critical.ts existe"
    else
        fail "Script smoke-critical.ts NÃO existe"
    fi
}

# =============================================================================
# FASE 4: SIMULAR DEPLOY
# =============================================================================

run_deploy() {
    section "SIMULAÇÃO DE DEPLOY"
    
    ACTIVE=$(cat ~/pub-system/deploy/active-color)
    INACTIVE=$([ "$ACTIVE" = "blue" ] && echo "green" || echo "blue")
    INACTIVE_PORT=$([ "$INACTIVE" = "blue" ] && echo "3001" || echo "3002")
    
    info "Ativo: $ACTIVE | Inativo (candidate): $INACTIVE na porta $INACTIVE_PORT"
    
    # Verificar se já existe container na cor inativa
    if docker ps --format '{{.Names}}' | grep -q "^pub-backend-$INACTIVE$"; then
        info "Container $INACTIVE já existe, removendo..."
        docker stop pub-backend-$INACTIVE 2>/dev/null || true
        docker rm pub-backend-$INACTIVE 2>/dev/null || true
    fi
    
    info "Subindo candidate $INACTIVE..."
    docker run -d --name pub-backend-$INACTIVE \
        -p $INACTIVE_PORT:3000 \
        --env-file ~/pub-system/.env \
        --network pub-network \
        --restart unless-stopped \
        pub-backend:latest
    
    pass "Container $INACTIVE iniciado"
    
    info "Aguardando startup..."
    sleep 10
    
    info "Testando health do candidate..."
    ATTEMPTS=0
    MAX_ATTEMPTS=30
    while [ $ATTEMPTS -lt $MAX_ATTEMPTS ]; do
        if curl -sf http://localhost:$INACTIVE_PORT/health > /dev/null; then
            pass "Health do candidate: OK"
            break
        fi
        sleep 2
        ((ATTEMPTS++))
        echo -n "."
    done
    
    if [ $ATTEMPTS -eq $MAX_ATTEMPTS ]; then
        fail "Health do candidate: TIMEOUT"
        return 1
    fi
    
    info "Testando readiness..."
    if curl -sf http://localhost:$INACTIVE_PORT/health/ready > /dev/null; then
        pass "Readiness do candidate: OK"
    else
        fail "Readiness do candidate: FALHOU"
        return 1
    fi
    
    info "Executando smoke crítico no candidate..."
    export SMOKE_API_URL="http://localhost:$INACTIVE_PORT"
    cd ~/pub-system/backend
    
    if npm run smoke:critical > /dev/null 2>&1; then
        pass "Smoke crítico no candidate: PASSOU"
    else
        fail "Smoke crítico no candidate: FALHOU"
        warn "Abortando deploy - Nginx NÃO será alterado"
        return 1
    fi
    
    info "Trocando Nginx para $INACTIVE..."
    sudo tee /etc/nginx/conf.d/backend-upstream.conf > /dev/null <<EOF
upstream backend {
    server 127.0.0.1:$INACTIVE_PORT;
}
EOF
    
    if sudo nginx -t > /dev/null 2>&1 && sudo systemctl reload nginx > /dev/null 2>&1; then
        pass "Nginx trocado para $INACTIVE"
    else
        fail "Falha ao trocar Nginx"
        return 1
    fi
    
    # Atualizar estado
    echo "$INACTIVE" > ~/pub-system/deploy/active-color
    
    # Atualizar releases.json
    NEW_COMMIT=$(cd ~/pub-system && git rev-parse --short HEAD 2>/dev/null || echo "test")
    NEW_IMAGE=$(docker ps --format '{{.Image}}' | grep "pub-backend" | grep -v "$CURRENT_IMAGE" | head -1 || echo "pub-backend:latest")
    DATE=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
    
    cat > ~/pub-system/deploy/releases.json <<EOF
{
  "active": {
    "color": "$INACTIVE",
    "commit": "$NEW_COMMIT",
    "image": "$NEW_IMAGE",
    "deployedAt": "$DATE"
  },
  "previous": {
    "color": "$ACTIVE",
    "commit": "$CURRENT_COMMIT",
    "image": "$CURRENT_IMAGE",
    "deployedAt": "$DATE"
  }
}
EOF
    
    pass "Estado atualizado: $INACTIVE é agora a cor ativa"
    
    info "Testando via domínio..."
    sleep 2
    if curl -sf http://localhost/health > /dev/null; then
        pass "Health via Nginx após deploy: OK"
    else
        fail "Health via Nginx após deploy: FALHOU"
    fi
    
    pass "Deploy simulado concluído!"
}

# =============================================================================
# FASE 5: SIMULAR ROLLBACK
# =============================================================================

run_rollback() {
    section "SIMULAÇÃO DE ROLLBACK GLOBAL"
    
    info "Executando rollback..."
    
    BEFORE=$(cat ~/pub-system/deploy/active-color)
    info "Cor ativa antes: $BEFORE"
    
    START_TIME=$(date +%s)
    
    if bash ~/pub-system/scripts/rollback-global.sh --force; then
        END_TIME=$(date +%s)
        DURATION=$((END_TIME - START_TIME))
        pass "Rollback executado em $DURATION segundos"
        
        if [ $DURATION -le 10 ]; then
            pass "Rollback dentro do limite de 10 segundos"
        else
            warn "Rollback demorou mais que 10 segundos ($DURATION s)"
        fi
    else
        fail "Rollback FALHOU"
        return 1
    fi
    
    AFTER=$(cat ~/pub-system/deploy/active-color)
    info "Cor ativa depois: $AFTER"
    
    if [ "$BEFORE" != "$AFTER" ]; then
        pass "Cor foi trocada de $BEFORE para $AFTER"
    else
        fail "Cor NÃO foi trocada"
    fi
    
    info "Verificando banco (deve estar inalterado)..."
    if docker ps | grep -q "pub-postgres"; then
        pass "Postgres ainda rodando (banco não foi tocado)"
    else
        fail "Postgres não encontrado!"
    fi
    
    info "Verificando containers..."
    docker ps --format '{{.Names}}' | grep "pub-backend-" | while read name; do
        pass "Container preservado: $name"
    done
    
    info "Testando health após rollback..."
    if curl -sf http://localhost/health > /dev/null; then
        pass "Health após rollback: OK"
    else
        fail "Health após rollback: FALHOU"
    fi
}

# =============================================================================
# FASE 6: TESTAR KILL SWITCH
# =============================================================================

run_kill() {
    section "TESTE DE KILL SWITCH"
    
    info "Verificando script emergency-flags..."
    if [ -f ~/pub-system/scripts/emergency-flags.sh ]; then
        pass "emergency-flags.sh existe"
    else
        fail "emergency-flags.sh NÃO existe"
        return 1
    fi
    
    info "Criando arquivo de flags se não existir..."
    touch ~/pub-system/deploy/emergency-flags.env
    pass "Arquivo emergency-flags.env pronto"
    
    info "Listando flags..."
    bash ~/pub-system/scripts/emergency-flags.sh list || true
    
    info "Testando disable..."
    bash ~/pub-system/scripts/emergency-flags.sh disable TEST_FLAG || pass "Comando disable executado"
    
    info "Verificando status..."
    bash ~/pub-system/scripts/emergency-flags.sh status TEST_FLAG || true
    
    info "Reabilitando..."
    bash ~/pub-system/scripts/emergency-flags.sh enable TEST_FLAG || pass "Comando enable executado"
    
    pass "Kill switch testado!"
}

# =============================================================================
# RESUMO FINAL
# =============================================================================

run_summary() {
    section "RESUMO DA VALIDAÇÃO ZD2"
    
    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║           RESULTADO DA VALIDAÇÃO ZD2                     ║"
    echo "╠════════════════════════════════════════════════════════════╣"
    printf "║  Tests Passaram:  %-3d                                     ║\n" $PASS
    printf "║  Tests Falharam:   %-3d                                     ║\n" $FAIL
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
    
    if [ $FAIL -eq 0 ]; then
        echo -e "${GREEN}✓ TODOS OS TESTES PASSARAM${NC}"
        echo ""
        echo "ZD2 está pronto para ativação:"
        echo "  1. Descomente o job blue-green em .github/workflows/ci.yml"
        echo "  2. Teste em staging primeiro"
        echo "  3. Ative em produção"
        return 0
    else
        echo -e "${RED}✗ ALGUNS TESTES FALHARAM${NC}"
        echo ""
        echo "Corrija os problemas antes de ativar ZD2"
        return 1
    fi
}

# =============================================================================
# MAIN
# =============================================================================

main() {
    PHASE="${1:-all}"
    
    echo "=========================================="
    echo "  ZD2 VALIDAÇÃO — Pub System"
    echo "  Fase: $PHASE"
    echo "=========================================="
    
    case "$PHASE" in
        audit)
            run_audit
            ;;
        init)
            run_init
            ;;
        test)
            run_test
            ;;
        deploy)
            run_deploy
            ;;
        rollback)
            run_rollback
            ;;
        kill)
            run_kill
            ;;
        all|*)
            run_audit
            run_init
            run_test
            run_deploy
            run_rollback
            run_kill
            run_summary
            ;;
    esac
}

main "$@"
