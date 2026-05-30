#!/bin/bash
#
# emergency-flags.sh — Kill switch externo sem depender do Super Admin (ZD2)
#
# Este script permite desligar rapidamente feature flags perigosas
# via CLI SSH, sem precisar acessar o painel Super Admin.
#
# Uso:
#   bash scripts/emergency-flags.sh <comando> [flag]
#
# Comandos:
#   list                    — Listar todas as flags e seus valores
#   disable <FLAG>            — Desabilitar uma flag
#   enable <FLAG>             — Habilitar uma flag
#   status <FLAG>             — Verificar status de uma flag
#   reload                    — Recarregar backend para aplicar mudanças
#   smoke                     — Rodar smoke crítico após alteração
#
# Exemplos:
#   bash scripts/emergency-flags.sh disable AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED
#   bash scripts/emergency-flags.sh list
#   bash scripts/emergency-flags.sh reload
#

set -euo pipefail

# Configurações
DEPLOY_DIR="${HOME}/pub-system/deploy"
FLAGS_FILE="${DEPLOY_DIR}/emergency-flags.env"
LOG_FILE="${DEPLOY_DIR}/emergency-flags.log"
ACTIVE_COLOR_FILE="${DEPLOY_DIR}/active-color"

# Flags críticas conhecidas
KNOWN_FLAGS=(
    "AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED"
    "FUNCIONARIOS_WS_ENABLED"
    "ONBOARDING_PREPARO_REQUIRED_ENABLED"
    "TRIAL_LIFECYCLE_ENABLED"
    "NEW_ORDER_FLOW_ENABLED"
    "NEW_CHECKOUT_FLOW_ENABLED"
    "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE"
    "PUSH_NOTIFICATIONS_ENABLED"
    "SMS_ENABLED"
    "ADVANCED_ANALYTICS_ENABLED"
)

# URL interna para notificações operacionais (best-effort)
INTERNAL_OPS_URL="${INTERNAL_OPERATIONS_URL:-http://localhost:3000/internal/operations}"

notify_internal_kill_switch() {
  local action="$1"
  local flag="$2"
  local old_val="$3"
  local new_val="$4"
  local secret="${INTERNAL_ALERTS_SECRET:-}"
  if [[ -z "${secret}" ]]; then return 0; fi
  local payload
  payload=$(printf '{"event":"kill_switch_changed","source":"emergency-flags.sh","flag":"%s","oldValue":"%s","newValue":"%s","action":"%s","timestamp":"%s"}' \
    "${flag}" "${old_val}" "${new_val}" "${action}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
  curl -sS -m 5 -X POST "${INTERNAL_OPS_URL}/kill-switch-event" \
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

# Inicializar arquivo de flags se não existir
init_flags_file() {
    mkdir -p "${DEPLOY_DIR}"
    
    if [[ ! -f "${FLAGS_FILE}" ]]; then
        log "Criando arquivo de flags de emergência..."
        cat > "${FLAGS_FILE}" <<'EOF'
# Emergency Feature Flags — Pub System
# Este arquivo é lido pelo backend para kill switches
# Última atualização: nunca
#
# Formato: FLAG_NAME=true|false

# P0 — Sistema Crítico
AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED=true
FUNCIONARIOS_WS_ENABLED=true
ONBOARDING_PREPARO_REQUIRED_ENABLED=true
TRIAL_LIFECYCLE_ENABLED=true

# P1 — Funcionalidades de Negócio
NEW_ORDER_FLOW_ENABLED=true
NEW_CHECKOUT_FLOW_ENABLED=true
PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true
PUSH_NOTIFICATIONS_ENABLED=true
SMS_ENABLED=true
ADVANCED_ANALYTICS_ENABLED=true
EOF
        success "Arquivo de flags criado em ${FLAGS_FILE}"
    fi
}

# Listar todas as flags
list_flags() {
    log "Flags de emergência atuais:"
    echo ""
    
    if [[ -f "${FLAGS_FILE}" ]]; then
        grep -E '^[A-Z_]+=' "${FLAGS_FILE}" | while read -r line; do
            local flag_name=$(echo "$line" | cut -d= -f1)
            local flag_value=$(echo "$line" | cut -d= -f2)
            
            if [[ "${flag_value}" == "true" ]]; then
                echo "  ✅ ${flag_name} = ${flag_value}"
            else
                echo "  ❌ ${flag_name} = ${flag_value}"
            fi
        done
    else
        warn "Arquivo de flags não encontrado"
    fi
    
    echo ""
    log "Flags conhecidas:"
    for flag in "${KNOWN_FLAGS[@]}"; do
        local current_value
        current_value=$(grep "^${flag}=" "${FLAGS_FILE}" 2>/dev/null | cut -d= -f2 || echo "unknown")
        echo "  ${flag} = ${current_value}"
    done
}

# Obter valor de uma flag
get_flag() {
    local flag_name="$1"
    
    if [[ -f "${FLAGS_FILE}" ]]; then
        grep "^${flag_name}=" "${FLAGS_FILE}" 2>/dev/null | cut -d= -f2 || echo "not_set"
    else
        echo "file_not_found"
    fi
}

# Setar valor de uma flag
set_flag() {
    local flag_name="$1"
    local flag_value="$2"
    
    # Validar nome da flag
    if [[ ! "${flag_name}" =~ ^[A-Z_][A-Z0-9_]*$ ]]; then
        error "Nome de flag inválido: ${flag_name}"
        return 1
    fi
    
    # Validar valor
    if [[ "${flag_value}" != "true" && "${flag_value}" != "false" ]]; then
        error "Valor deve ser 'true' ou 'false', não '${flag_value}'"
        return 1
    fi
    
    init_flags_file
    
    local old_value
    old_value=$(get_flag "${flag_name}")
    
    # Atualizar ou adicionar flag
    if grep -q "^${flag_name}=" "${FLAGS_FILE}" 2>/dev/null; then
        # Substituir linha existente
        sed -i "s/^${flag_name}=.*/${flag_name}=${flag_value}/" "${FLAGS_FILE}"
    else
        # Adicionar nova flag
        echo "${flag_name}=${flag_value}" >> "${FLAGS_FILE}"
    fi
    
    # Atualizar timestamp
    sed -i "s/Última atualização:.*/Última atualização: $(date '+%Y-%m-%d %H:%M:%S')/" "${FLAGS_FILE}"
    
    success "Flag ${flag_name} alterada: ${old_value} -> ${flag_value}"
    log "Alteração: ${flag_name} = ${flag_value} (anterior: ${old_value})"
    
    return 0
}

# Desabilitar flag
disable_flag() {
    local flag_name="$1"
    local old_val
    old_val=$(get_flag "${flag_name}")
    
    log "Desabilitando flag: ${flag_name}"
    
    if set_flag "${flag_name}" "false"; then
        notify_internal_kill_switch "disable" "${flag_name}" "${old_val}" "false"
        warn "⚠️  Flag ${flag_name} DESABILITADA"
        warn "   Isso pode afetar funcionalidades do sistema"
        warn "   Considere recarregar o backend: bash $0 reload"
    fi
}

# Habilitar flag
enable_flag() {
    local flag_name="$1"
    local old_val
    old_val=$(get_flag "${flag_name}")
    
    log "Habilitando flag: ${flag_name}"
    
    if set_flag "${flag_name}" "true"; then
        notify_internal_kill_switch "enable" "${flag_name}" "${old_val}" "true"
        success "Flag ${flag_name} HABILITADA"
        warn "   Considere recarregar o backend: bash $0 reload"
    fi
}

# Status de uma flag
flag_status() {
    local flag_name="$1"
    local value
    value=$(get_flag "${flag_name}")
    
    log "Status de ${flag_name}:"
    echo "  Valor atual: ${value}"
    
    if [[ "${value}" == "true" ]]; then
        echo "  Status: ATIVA"
    elif [[ "${value}" == "false" ]]; then
        echo "  Status: DESATIVADA"
    else
        echo "  Status: NÃO CONFIGURADA"
    fi
}

# Recarregar backend
reload_backend() {
    log "Recarregando backend para aplicar mudanças de flags..."
    
    local active_color
    active_color=$(cat "${ACTIVE_COLOR_FILE}" 2>/dev/null || echo "blue")
    
    local container_name
    if [[ "${active_color}" == "blue" ]]; then
        container_name="pub-backend-blue"
    else
        container_name="pub-backend-green"
    fi
    
    # Verificar se container existe
    if ! docker ps --format '{{.Names}}' | grep -q "^${container_name}$"; then
        error "Container ${container_name} não está rodando!"
        return 1
    fi
    
    # Copiar arquivo de flags para dentro do container
    if docker cp "${FLAGS_FILE}" "${container_name}:/app/.env.flags" 2>/dev/null; then
        success "Arquivo de flags copiado para ${container_name}"
    else
        warn "Não foi possível copiar flags para o container"
    fi
    
    # Reiniciar container
    log "Reiniciando ${container_name}..."
    if docker restart "${container_name}" > /dev/null 2>&1; then
        success "Container ${container_name} reiniciado"
        
        # Aguardar health check
        log "Aguardando health check..."
        sleep 5
        
        local port
        if [[ "${active_color}" == "blue" ]]; then
            port=3001
        else
            port=3002
        fi
        
        local attempt=1
        while [[ ${attempt} -le 15 ]]; do
            if curl -sf "http://localhost:${port}/health" > /dev/null 2>&1; then
                success "Backend saudável após reload"
                return 0
            fi
            sleep 2
            ((attempt++))
        done
        
        error "Backend não ficou saudável após reload"
        return 1
    else
        error "Falha ao reiniciar ${container_name}"
        return 1
    fi
}

# Rodar smoke crítico
run_smoke() {
    log "Rodando smoke crítico..."
    
    export SMOKE_API_URL="https://api.pubsystem.com.br"
    
    if (cd "${HOME}/pub-system/backend" && npm run smoke:critical 2>&1 | tee -a "${LOG_FILE}"); then
        success "Smoke crítico passou"
        return 0
    else
        error "Smoke crítico FALHOU"
        return 1
    fi
}

# Comando de ajuda
show_help() {
    cat << 'EOF'
Emergency Flags — Kill Switch Externo (ZD2)

Uso: bash scripts/emergency-flags.sh <comando> [flag]

Comandos:
  list                    Listar todas as flags
  disable <FLAG>          Desabilitar uma flag
  enable <FLAG>           Habilitar uma flag
  status <FLAG>           Ver status de uma flag
  reload                  Recarregar backend
  smoke                   Rodar smoke crítico

Flags críticas:
  AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED
  FUNCIONARIOS_WS_ENABLED
  ONBOARDING_PREPARO_REQUIRED_ENABLED
  TRIAL_LIFECYCLE_ENABLED
  NEW_ORDER_FLOW_ENABLED
  NEW_CHECKOUT_FLOW_ENABLED
  PAYMENT_WEBHOOK_REQUIRE_SIGNATURE

Exemplos:
  bash scripts/emergency-flags.sh list
  bash scripts/emergency-flags.sh disable NEW_ORDER_FLOW_ENABLED
  bash scripts/emergency-flags.sh reload
  bash scripts/emergency-flags.sh smoke
EOF
}

# === MAIN ===

# Inicializar arquivo de flags
init_flags_file

# Parse comando
COMMAND="${1:-help}"
FLAG_NAME="${2:-}"

case "${COMMAND}" in
    list|ls)
        list_flags
        ;;
    disable|off)
        if [[ -z "${FLAG_NAME}" ]]; then
            error "Uso: $0 disable <FLAG_NAME>"
            exit 1
        fi
        disable_flag "${FLAG_NAME}"
        ;;
    enable|on)
        if [[ -z "${FLAG_NAME}" ]]; then
            error "Uso: $0 enable <FLAG_NAME>"
            exit 1
        fi
        enable_flag "${FLAG_NAME}"
        ;;
    status|get)
        if [[ -z "${FLAG_NAME}" ]]; then
            error "Uso: $0 status <FLAG_NAME>"
            exit 1
        fi
        flag_status "${FLAG_NAME}"
        ;;
    reload|restart)
        reload_backend
        ;;
    smoke|test)
        run_smoke
        ;;
    help|-h|--help)
        show_help
        ;;
    *)
        error "Comando desconhecido: ${COMMAND}"
        show_help
        exit 1
        ;;
esac
