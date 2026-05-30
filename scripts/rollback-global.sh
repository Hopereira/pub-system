#!/bin/bash
#
# rollback-global.sh — Rollback global imediato para versão anterior (ZD2)
#
# Este script troca o tráfego do Nginx de volta para a versão anterior
# em segundos, sem restaurar banco de dados.
#
# Uso:
#   bash scripts/rollback-global.sh [opções]
#
# Opções:
#   --force        — Não pedir confirmação
#   --skip-smoke   — Pular smoke test pós-rollback
#   --verbose, -v  — Mostrar mais detalhes
#

set -euo pipefail

DEPLOY_DIR="${HOME}/pub-system/deploy"
ACTIVE_COLOR_FILE="${DEPLOY_DIR}/active-color"
RELEASES_FILE="${DEPLOY_DIR}/releases.json"
LOG_FILE="${DEPLOY_DIR}/rollback.log"

BLUE_PORT=3001
GREEN_PORT=3002
BLUE_NAME="pub-backend-blue"
GREEN_NAME="pub-backend-green"

FORCE=0
SKIP_SMOKE=0
VERBOSE=0

# URL interna para notificações operacionais (best-effort)
INTERNAL_OPS_URL="${INTERNAL_OPERATIONS_URL:-http://localhost:3000/internal/operations}"

notify_internal_rollback() {
  local event="$1"
  local from_color="$2"
  local to_color="$3"
  local reason="${4:-manual_p0}"
  local secret="${INTERNAL_ALERTS_SECRET:-}"
  if [[ -z "${secret}" ]]; then return 0; fi
  local payload
  payload=$(printf '{"event":"%s","source":"rollback-global.sh","fromColor":"%s","toColor":"%s","reason":"%s","timestamp":"%s"}' \
    "${event}" "${from_color}" "${to_color}" "${reason}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
  curl -sS -m 5 -X POST "${INTERNAL_OPS_URL}/rollback-event" \
    -H "Content-Type: application/json" \
    -H "X-Internal-Secret: ${secret}" \
    -d "${payload}" >/dev/null 2>&1 || true
}

log() {
    local message="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo -e "${message}" | tee -a "${LOG_FILE}"
}

error() {
    echo -e "[ERRO] $1" | tee -a "${LOG_FILE}"
}

success() {
    echo -e "[OK] $1" | tee -a "${LOG_FILE}"
}

warn() {
    echo -e "[AVISO] $1" | tee -a "${LOG_FILE}"
}

# Parse argumentos
while [[ $# -gt 0 ]]; do
    case $1 in
        --force)
            FORCE=1
            shift
            ;;
        --skip-smoke)
            SKIP_SMOKE=1
            shift
            ;;
        --verbose|-v)
            VERBOSE=1
            shift
            ;;
        -h|--help)
            echo "Uso: $0 [opções]"
            echo ""
            echo "Opções:"
            echo "  --force        — Não pedir confirmação"
            echo "  --skip-smoke   — Pular smoke test pós-rollback"
            echo "  --verbose, -v  — Mostrar mais detalhes"
            exit 0
            ;;
        *)
            error "Opção desconhecida: $1"
            exit 1
            ;;
    esac
done

mkdir -p "${DEPLOY_DIR}"

get_active_color() {
    if [[ -f "${ACTIVE_COLOR_FILE}" ]]; then
        cat "${ACTIVE_COLOR_FILE}"
    else
        echo "blue"
    fi
}

get_other_color() {
    local active="$1"
    if [[ "${active}" == "blue" ]]; then
        echo "green"
    else
        echo "blue"
    fi
}

get_port_for_color() {
    local color="$1"
    if [[ "${color}" == "blue" ]]; then
        echo "${BLUE_PORT}"
    else
        echo "${GREEN_PORT}"
    fi
}

check_container_health() {
    local color="$1"
    local port
    port=$(get_port_for_color "${color}")
    curl -sf "http://localhost:${port}/health" > /dev/null 2>&1
}

update_nginx() {
    local new_color="$1"
    log "Atualizando Nginx para ${new_color}..."
    
    local nginx_conf="/etc/nginx/conf.d/backend-upstream.conf"
    local upstream_port
    upstream_port=$(get_port_for_color "${new_color}")
    
    sudo tee "${nginx_conf}" > /dev/null <<EOF
upstream backend {
    server 127.0.0.1:${upstream_port};
}
EOF
    
    if sudo nginx -t > /dev/null 2>&1 && sudo systemctl reload nginx > /dev/null 2>&1; then
        success "Nginx recarregado (apontando para ${new_color}:${upstream_port})"
        return 0
    else
        error "Falha ao recarregar Nginx"
        return 1
    fi
}

smoke_via_domain() {
    log "Rodando smoke crítico..."
    export SMOKE_API_URL="https://api.pubsystem.com.br"
    if (cd "${HOME}/pub-system/backend" && npm run smoke:critical > /dev/null 2>&1); then
        success "Smoke passou"
        return 0
    else
        error "Smoke FALHOU"
        return 1
    fi
}

quick_smoke() {
    local max_attempts=10
    local attempt=1
    while [[ ${attempt} -le ${max_attempts} ]]; do
        if curl -sf "https://api.pubsystem.com.br/health" > /dev/null 2>&1; then
            success "Smoke rápido passou"
            return 0
        fi
        sleep 1
        ((attempt++))
    done
    error "Smoke rápido FALHOU"
    return 1
}

register_rollback() {
    local from_color="$1"
    local to_color="$2"
    local timestamp
    timestamp=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
    
    log "ROLLBACK REGISTRADO: ${from_color} -> ${to_color} em ${timestamp}"
    
    if [[ -f "${RELEASES_FILE}" ]] && command -v jq > /dev/null 2>&1; then
        local temp_file="${RELEASES_FILE}.tmp"
        jq --arg ts "${timestamp}" --arg from "${from_color}" --arg to "${to_color}" \
           '. + {rollback: {timestamp: $ts, from: $from, to: $to}}' \
           "${RELEASES_FILE}" > "${temp_file}" && mv "${temp_file}" "${RELEASES_FILE}" 2>/dev/null || true
    fi
}

show_status() {
    local active_color
    active_color=$(get_active_color)
    local previous_color
    previous_color=$(get_other_color "${active_color}")
    
    echo "Status: Ativo=${active_color}, Anterior=${previous_color}"
    
    if check_container_health "${active_color}"; then
        echo "  Health ${active_color}: OK"
    else
        echo "  Health ${active_color}: FALHA"
    fi
    
    if check_container_health "${previous_color}"; then
        echo "  Health ${previous_color}: OK"
    else
        echo "  Health ${previous_color}: Não disponível"
    fi
}

# FLUXO PRINCIPAL
log "=========================================="
log "ROLLBACK GLOBAL IMEDIATO (ZD2)"
log "=========================================="

show_status

ACTIVE_COLOR=$(get_active_color)
PREVIOUS_COLOR=$(get_other_color "${ACTIVE_COLOR}")

log ""
log "Ação: Reverter de ${ACTIVE_COLOR} para ${PREVIOUS_COLOR}"

# Confirmação (se não --force)
if [[ ${FORCE} -eq 0 ]]; then
    echo ""
    echo "⚠️  ATENÇÃO: Rollback global imediato"
    echo "   De: ${ACTIVE_COLOR}"
    echo "   Para: ${PREVIOUS_COLOR}"
    echo ""
    echo "   Isso vai:"
    echo "   ✓ Trocar Nginx para ${PREVIOUS_COLOR}"
    echo "   ✓ Manter banco inalterado"
    echo "   ✓ Preservar containers (não apagar)"
    echo ""
    read -p "Continuar? (yes/no): " confirm
    if [[ "${confirm}" != "yes" ]]; then
        log "Rollback cancelado pelo usuário"
        exit 0
    fi
fi

# Verificar se cor anterior está saudável
if ! check_container_health "${PREVIOUS_COLOR}"; then
    notify_internal_rollback "rollback_failed" "${ACTIVE_COLOR}" "${PREVIOUS_COLOR}" "target_unhealthy"
    error "Container ${PREVIOUS_COLOR} não está saudável!"
    error "Rollback abortado para evitar downtime total."
    exit 1
fi

log ""
log "=== Executando Rollback ==="

# 1. Trocar Nginx
if ! update_nginx "${PREVIOUS_COLOR}"; then
    error "Falha ao trocar Nginx"
    exit 1
fi

# 2. Atualizar arquivo de cor ativa
echo "${PREVIOUS_COLOR}" > "${ACTIVE_COLOR_FILE}"
success "Cor ativa atualizada para ${PREVIOUS_COLOR}"

# 3. Aguardar propagação
sleep 3

# 4. Smoke pós-rollback
if [[ ${SKIP_SMOKE} -eq 0 ]]; then
    if ! quick_smoke; then
        error "Smoke pós-rollback FALHOU!"
        error "Sistema pode estar instável. Verifique manualmente."
        exit 1
    fi
    
    # Smoke crítico completo
    if ! smoke_via_domain; then
        warn "Smoke crítico apresentou falhas"
        warn "Verifique logs e considere investigar"
    fi
fi

# 5. Registrar rollback
register_rollback "${ACTIVE_COLOR}" "${PREVIOUS_COLOR}"
notify_internal_rollback "rollback_executed" "${ACTIVE_COLOR}" "${PREVIOUS_COLOR}" "manual_p0"

success "=========================================="
success "ROLLBACK CONCLUÍDO em segundos!"
success "Sistema agora em: ${PREVIOUS_COLOR}"
success "Banco: INALTERADO"
success "=========================================="

log ""
log "Próximos passos recomendados:"
log "1. Verificar /super-admin está acessível"
log "2. Verificar login de tenants funciona"
log "3. Verificar pedidos/comandas funcionam"
log "4. Investigar causa do rollback"
log "5. Corrigir e fazer novo deploy quando pronto"
