#!/bin/bash
#
# rollback-global.sh — Rollback blue-green fail-closed (ZD2)
#
# Model B: o candidate anterior permanece presente e parado. O rollback apenas
# inicia esse container, valida health/readiness, troca o Nginx e estaciona o
# container que estava ativo. Nenhuma imagem é recriada, baixada ou inferida.
#
# Uso:
#   bash scripts/rollback-global.sh --force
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
VERBOSE=0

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
        -d "${payload}" > /dev/null 2>&1 || true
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

get_active_color() {
    local color
    [[ -f "${ACTIVE_COLOR_FILE}" ]] || {
        error "active-color ausente; rollback candidate não pode ser determinado"
        return 1
    }
    color=$(tr -d '\r\n' < "${ACTIVE_COLOR_FILE}")
    case "${color}" in
        blue|green) printf '%s\n' "${color}" ;;
        *)
            error "active-color inválido: ${color}"
            return 1
            ;;
    esac
}

get_other_color() {
    case "$1" in
        blue) printf '%s\n' green ;;
        green) printf '%s\n' blue ;;
        *) error "cor inválida: $1"; return 1 ;;
    esac
}

get_port_for_color() {
    case "$1" in
        blue) printf '%s\n' "${BLUE_PORT}" ;;
        green) printf '%s\n' "${GREEN_PORT}" ;;
        *) error "cor inválida: $1"; return 1 ;;
    esac
}

get_container_name_for_color() {
    case "$1" in
        blue) printf '%s\n' "${BLUE_NAME}" ;;
        green) printf '%s\n' "${GREEN_NAME}" ;;
        *) error "cor inválida: $1"; return 1 ;;
    esac
}

container_status() {
    local container_name="$1"
    docker inspect "${container_name}" --format '{{.State.Status}}'
}

check_container_health() {
    local color="$1"
    curl -sf "http://localhost:$(get_port_for_color "${color}")/health" > /dev/null 2>&1
}

check_container_ready() {
    local color="$1"
    curl -sf "http://localhost:$(get_port_for_color "${color}")/health/ready" > /dev/null 2>&1
}

wait_for_local_readiness() {
    local color="$1"
    local max_attempts="${2:-30}"
    local attempt=1
    while [[ ${attempt} -le ${max_attempts} ]]; do
        if check_container_health "${color}"; then
            success "Rollback health OK em ${color}"
            if check_container_ready "${color}"; then
                success "Rollback readiness OK em ${color}"
                return 0
            fi
        fi
        sleep 2
        ((attempt++)) || true
    done
    error "Rollback health/readiness falhou em ${color}"
    return 1
}

start_previous_container() {
    local color="$1"
    local container_name
    local status
    container_name=$(get_container_name_for_color "${color}")
    if ! status=$(container_status "${container_name}" 2>/dev/null); then
        error "rollback candidate unavailable: ${container_name} ausente"
        return 1
    fi
    case "${status}" in
        running)
            log "Rollback candidate ${container_name} já está running"
            ;;
        exited|stopped)
            log "Iniciando rollback candidate parado ${container_name}"
            docker start "${container_name}" > /dev/null
            ;;
        *)
            error "rollback candidate ${container_name} em estado não suportado: ${status}"
            return 1
            ;;
    esac
}

assert_previous_release_image_id() {
    local container_name="$1"
    local expected_image_id="$2"
    local actual_image_id

    [[ "${expected_image_id}" =~ ^sha256:[0-9a-f]{64}$ ]] || {
        error "rollback metadata lacks a valid previous.imageId; refusing unidentified candidate"
        return 1
    }
    actual_image_id=$(docker inspect "${container_name}" --format '{{.Image}}' 2>/dev/null) || {
        error "could not inspect rollback candidate image ID"
        return 1
    }
    [[ "${actual_image_id}" == "${expected_image_id}" ]] || {
        error "rollback candidate image ID differs from releases.json previous.imageId"
        return 1
    }
}

update_nginx() {
    local new_color="$1"
    local nginx_conf="/etc/nginx/conf.d/backend-upstream.conf"
    local upstream_port
    upstream_port=$(get_port_for_color "${new_color}")

    log "Atualizando Nginx para ${new_color}..."
    sudo tee "${nginx_conf}" > /dev/null <<EOF
upstream backend {
    server 127.0.0.1:${upstream_port};
}
EOF

    if ! sudo nginx -t > /dev/null 2>&1; then
        error "nginx -t falhou; tráfego não foi trocado"
        return 1
    fi
    if ! sudo systemctl reload nginx > /dev/null 2>&1; then
        error "reload do Nginx falhou; tráfego não foi considerado trocado"
        return 1
    fi
    success "Nginx recarregado apontando para ${new_color}:${upstream_port}"
}

write_active_color() {
    local color="$1"
    local temp_file
    temp_file=$(mktemp "${ACTIVE_COLOR_FILE}.tmp.XXXXXX")
    printf '%s\n' "${color}" > "${temp_file}"
    mv -f "${temp_file}" "${ACTIVE_COLOR_FILE}"
}

external_health_check() {
    local max_attempts=12
    local attempt=1
    while [[ ${attempt} -le ${max_attempts} ]]; do
        if curl -sf "https://api.pubsystem.com.br/health" > /dev/null 2>&1 \
            && curl -sf "https://api.pubsystem.com.br/health/ready" > /dev/null 2>&1; then
            success "Health externo e readiness externos OK"
            return 0
        fi
        sleep 5
        ((attempt++)) || true
    done
    error "Health/readiness externos falharam após rollback"
    return 1
}

register_rollback() {
    local from_color="$1"
    local to_color="$2"
    local to_image_id="$3"
    local to_container_name="$4"
    local timestamp
    local temp_file

    [[ -f "${RELEASES_FILE}" ]] || {
        error "releases.json ausente; rollback metadata não pode ser reconciliado"
        return 1
    }
    command -v jq > /dev/null 2>&1 || {
        error "jq é obrigatório para reconcile de rollback metadata"
        return 1
    }
    timestamp=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
    temp_file=$(mktemp "${RELEASES_FILE}.tmp.XXXXXX")
    if ! jq --arg timestamp "${timestamp}" \
            --arg from "${from_color}" \
            --arg to "${to_color}" \
            --arg image_id "${to_image_id}" \
            --arg container_name "${to_container_name}" \
            '
            . as $root |
            if (($root.active | type) != "object") or (($root.previous | type) != "object") then
              error("active/previous release metadata missing")
            else
              .active = (($root.previous) + {
                color: $to,
                imageId: $image_id,
                containerName: $container_name
              })
              | .previous = (($root.active) + {
                  color: $from,
                  containerName: ($root.active.containerName // "")
                })
              | .rollback = {
                  event: "rollback",
                  timestamp: $timestamp,
                  from: $from,
                  to: $to
                }
              | .rollbackEvents = (($root.rollbackEvents // []) + [.rollback])
            end
            ' "${RELEASES_FILE}" > "${temp_file}"; then
        rm -f "${temp_file}"
        error "Falha ao reconciliar releases.json após rollback"
        return 1
    fi
    mv -f "${temp_file}" "${RELEASES_FILE}"
    success "Metadata active/previous reconciliada atomicamente após rollback"
}

park_demoted_container() {
    local color="$1"
    local container_name
    local status
    container_name=$(get_container_name_for_color "${color}")
    status=$(container_status "${container_name}" 2>/dev/null) || {
        error "Container demoted ${container_name} ausente; não foi possível preservá-lo"
        return 1
    }
    if [[ "${status}" == "running" ]]; then
        docker stop "${container_name}" > /dev/null
    fi
    status=$(container_status "${container_name}" 2>/dev/null) || {
        error "Não foi possível confirmar container demoted ${container_name}"
        return 1
    }
    case "${status}" in
        exited|stopped) success "Container demoted ${container_name} parado e preservado" ;;
        *) error "Container demoted ${container_name} não está parado (estado: ${status})"; return 1 ;;
    esac
}

show_status() {
    local active_color="$1"
    local previous_color="$2"
    echo "Status: Ativo=${active_color}, Anterior=${previous_color}"
    if check_container_health "${active_color}"; then echo "  Health ${active_color}: OK"; else echo "  Health ${active_color}: FALHA"; fi
    if check_container_health "${previous_color}"; then echo "  Health ${previous_color}: OK"; else echo "  Health ${previous_color}: indisponível"; fi
}

main() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --force) FORCE=1; shift ;;
            --verbose|-v) VERBOSE=1; shift ;;
            --skip-smoke)
                error "--skip-smoke não é permitido: rollback exige health externo"
                return 1
                ;;
            -h|--help)
                echo "Uso: $0 --force"
                echo "Rollback exige candidate presente, health/readiness local e externo."
                return 0
                ;;
            *) error "Opção desconhecida: $1"; return 1 ;;
        esac
    done

    mkdir -p "${DEPLOY_DIR}"
    local active_color previous_color previous_name previous_image_id expected_previous_image_id
    active_color=$(get_active_color)
    previous_color=$(get_other_color "${active_color}")
    previous_name=$(get_container_name_for_color "${previous_color}")

    log "=========================================="
    log "ROLLBACK GLOBAL FAIL-CLOSED"
    log "De: ${active_color} | Para: ${previous_color}"
    log "=========================================="
    show_status "${active_color}" "${previous_color}"

    if [[ ${FORCE} -eq 0 ]]; then
        read -r -p "Continuar rollback para ${previous_color}? (yes/no): " confirm
        [[ "${confirm}" == "yes" ]] || { log "Rollback cancelado"; return 0; }
    fi

    [[ -f "${RELEASES_FILE}" ]] || {
        error "releases.json ausente; rollback candidate não pode ser identificado"
        return 1
    }
    command -v jq > /dev/null 2>&1 || {
        error "jq é obrigatório para validar a identidade do rollback candidate"
        return 1
    }
    expected_previous_image_id=$(jq -er '.previous.imageId // empty' "${RELEASES_FILE}") || {
        error "releases.json previous.imageId ausente ou inválido"
        return 1
    }
    assert_previous_release_image_id "${previous_name}" "${expected_previous_image_id}" || return 1

    start_previous_container "${previous_color}"
    wait_for_local_readiness "${previous_color}"
    update_nginx "${previous_color}"
    write_active_color "${previous_color}"
    success "active-color atualizado para ${previous_color}"

    external_health_check

    previous_image_id=$(docker inspect "${previous_name}" --format '{{.Image}}')
    [[ -n "${previous_image_id}" ]] || {
        error "image ID do rollback candidate não comprovável"
        return 1
    }
    register_rollback "${active_color}" "${previous_color}" "${previous_image_id}" "${previous_name}"
    park_demoted_container "${active_color}"
    notify_internal_rollback "rollback_executed" "${active_color}" "${previous_color}" "manual_p0"

    success "=========================================="
    success "ROLLBACK CONCLUÍDO"
    success "Sistema agora em: ${previous_color}"
    success "Banco: INALTERADO"
    success "=========================================="
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
