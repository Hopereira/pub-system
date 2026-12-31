#!/bin/bash
#
# deploy-blue-green.sh — Deploy com Blue-Green backend (ZD2)
#
# Este script implementa deploy zero-downtime com dois ambientes paralelos:
# - pub-backend-blue  (porta 3001)
# - pub-backend-green (porta 3002)
#
# O Nginx aponta para apenas um ativo (via ~/pub-system/deploy/active-color)
#
# Uso:
#   bash scripts/deploy-blue-green.sh <IMAGE_TAG> [ENV_FILE] [MIGRATION_ENV_FILE]
#
# Exemplo:
#   bash scripts/deploy-blue-green.sh <full-sha> ~/pub-system/.env ~/pub-system/.env.migration
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Configurações
DEPLOY_DIR="${HOME}/pub-system/deploy"
ACTIVE_COLOR_FILE="${DEPLOY_DIR}/active-color"
RELEASES_FILE="${DEPLOY_DIR}/releases.json"
LOG_FILE="${DEPLOY_DIR}/deploy.log"
PREVIOUS_CODE_SCHEMA_COMPATIBILITY_FILE="${DEPLOY_DIR}/previous-code-schema-compatibility"

# Cores
BLUE_PORT=3001
GREEN_PORT=3002
BLUE_NAME="pub-backend-blue"
GREEN_NAME="pub-backend-green"

# Argumentos
IMAGE_TAG="${1:-latest}"
ENV_FILE="${2:-${HOME}/pub-system/.env}"
MIGRATION_ENV_FILE="${3:-${HOME}/pub-system/.env.migration}"
DOCKER_ENV_FILE=""
DOCKER_MIGRATION_ENV_FILE=""
EXPECTED_REVISION="${EXPECTED_IMAGE_REVISION:-}"
EXPECTED_IMAGE_ID="${EXPECTED_IMAGE_ID:-}"
EXPECTED_ARCHIVE_SHA256="${EXPECTED_ARCHIVE_SHA256:-}"
EXPECTED_PLATFORM="${EXPECTED_PLATFORM:-}"
BUILD_RUN_ID="${BUILD_RUN_ID:-}"
BUILD_RUN_URL="${BUILD_RUN_URL:-}"

# Caminho do arquivo de credenciais GCS
# Deve coincidir com GCS_CREDENTIALS_HOST_PATH no docker-compose.micro.yml
# Sobrescritível por variável de ambiente para consistência com o compose
GCS_CREDENTIALS_HOST_PATH="${GCS_CREDENTIALS_HOST_PATH:-${HOME}/pub-system/gcs-credentials.json}"

# Reset the per-attempt proof before provenance checks so stale success cannot
# authorize a later code-only rollback.
printf 'false\n' > "${PREVIOUS_CODE_SCHEMA_COMPATIBILITY_FILE}"

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log() {
    local message="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo -e "${message}" | tee -a "${LOG_FILE}"
}

error() {
    echo -e "${RED}[ERRO]${NC} $1" | tee -a "${LOG_FILE}"
}

success() {
    echo -e "${GREEN}[OK]${NC} $1" | tee -a "${LOG_FILE}"
}

warn() {
    echo -e "${YELLOW}[AVISO]${NC} $1" | tee -a "${LOG_FILE}"
}

# URL interna para notificações de eventos operacionais (best-effort)
INTERNAL_OPS_URL="${INTERNAL_OPERATIONS_URL:-http://localhost:3000/internal/operations}"

# Notificar evento operacional — best-effort, nunca falha o deploy
notify_internal_deploy() {
  local event="$1"
  local run_id="${GITHUB_RUN_ID:-unknown}"
  local commit="${IMAGE_TAG:-unknown}"
  local color_before="${ACTIVE_COLOR:-unknown}"
  local color_after="${INACTIVE_COLOR:-unknown}"
  local smoke_st="${DEPLOY_SMOKE_STATUS:-unknown}"
  local secret="${INTERNAL_ALERTS_SECRET:-}"
  if [[ -z "${secret}" ]]; then return 0; fi
  local payload
  payload=$(printf '{"event":"%s","source":"deploy-blue-green.sh","runId":"%s","commit":"%s","branch":"main","activeColorBefore":"%s","activeColorAfter":"%s","smokeStatus":"%s","timestamp":"%s"}' \
    "${event}" "${run_id}" "${commit}" "${color_before}" "${color_after}" "${smoke_st}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
  curl -sS -m 5 -X POST "${INTERNAL_OPS_URL}/deploy-event" \
    -H "Content-Type: application/json" \
    -H "X-Internal-Secret: ${secret}" \
    -d "${payload}" >/dev/null 2>&1 || true
}

# Criar diretório de deploy se não existir
mkdir -p "${DEPLOY_DIR}"

cleanup_docker_env_projection() {
    if [[ -n "${DOCKER_ENV_FILE}" && -f "${DOCKER_ENV_FILE}" ]]; then
        rm -f -- "${DOCKER_ENV_FILE}" || true
        DOCKER_ENV_FILE=""
    fi
    if [[ -n "${DOCKER_MIGRATION_ENV_FILE}" && -f "${DOCKER_MIGRATION_ENV_FILE}" ]]; then
        rm -f -- "${DOCKER_MIGRATION_ENV_FILE}" || true
        DOCKER_MIGRATION_ENV_FILE=""
    fi
}

trap cleanup_docker_env_projection EXIT

verify_release_provenance() {
    [[ "${DEPLOY_PROVENANCE_REQUIRED:-false}" == "true" ]] || return 0

    [[ "${EXPECTED_REVISION}" =~ ^[0-9a-f]{40}$ ]] || { error "Expected image revision must be a full commit SHA"; return 1; }
    [[ "${IMAGE_TAG}" == "${EXPECTED_REVISION}" ]] || { error "Image tag must equal the full commit SHA"; return 1; }
    [[ "${EXPECTED_IMAGE_ID}" =~ ^sha256:[0-9a-f]{64}$ ]] || { error "Expected image ID must be a SHA-256 digest"; return 1; }
    [[ "${EXPECTED_ARCHIVE_SHA256}" =~ ^[0-9a-f]{64}$ ]] || { error "Expected image archive checksum must be SHA-256"; return 1; }
    [[ "${EXPECTED_PLATFORM}" == "linux/amd64" ]] || { error "Release platform must be linux/amd64"; return 1; }
    [[ "${BUILD_RUN_ID}" =~ ^[0-9]+$ ]] || { error "Build run ID must be numeric"; return 1; }
    [[ "${BUILD_RUN_URL}" == "https://github.com/Hopereira/pub-system/actions/runs/${BUILD_RUN_ID}" ]] || { error "Build run URL does not match the release run ID"; return 1; }

    local actual_image_id actual_revision actual_platform checkout_revision
    actual_image_id=$(docker image inspect --format '{{.Id}}' "pub-backend:${IMAGE_TAG}") || { error "Immutable release image is missing"; return 1; }
    actual_revision=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "pub-backend:${IMAGE_TAG}") || { error "Could not read image revision label"; return 1; }
    actual_platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "pub-backend:${IMAGE_TAG}") || { error "Could not read image platform"; return 1; }
    checkout_revision=$(git -C "${HOME}/pub-system" rev-parse HEAD) || { error "Could not identify the deployment checkout"; return 1; }

    [[ "${actual_image_id}" == "${EXPECTED_IMAGE_ID}" ]] || { error "Loaded image ID differs from the build artifact"; return 1; }
    [[ "${actual_revision}" == "${EXPECTED_REVISION}" ]] || { error "OCI revision label differs from the build commit"; return 1; }
    [[ "${actual_platform}" == "${EXPECTED_PLATFORM}" ]] || { error "Loaded image platform differs from the build platform"; return 1; }
    [[ "${checkout_revision}" == "${EXPECTED_REVISION}" ]] || { error "Deployment checkout differs from the image revision"; return 1; }
}

verify_release_provenance || exit 1

# Descobrir cor ativa
get_active_color() {
    if [[ -f "${ACTIVE_COLOR_FILE}" ]]; then
        cat "${ACTIVE_COLOR_FILE}"
    else
        echo "blue"  # Default
    fi
}

# Descobrir cor inativa
get_inactive_color() {
    local active="$1"
    if [[ "${active}" == "blue" ]]; then
        echo "green"
    else
        echo "blue"
    fi
}

# Obter porta da cor
get_port_for_color() {
    local color="$1"
    if [[ "${color}" == "blue" ]]; then
        echo "${BLUE_PORT}"
    else
        echo "${GREEN_PORT}"
    fi
}

# Obter nome do container da cor
get_container_name_for_color() {
    local color="$1"
    if [[ "${color}" == "blue" ]]; then
        echo "${BLUE_NAME}"
    else
        echo "${GREEN_NAME}"
    fi
}

# Health check no container
health_check() {
    local port="$1"
    local max_attempts="${2:-30}"
    local attempt=1

    log "Health check na porta ${port} (max ${max_attempts} tentativas)..."

    while [[ ${attempt} -le ${max_attempts} ]]; do
        if curl -sf "http://localhost:${port}/health" > /dev/null 2>&1; then
            success "Health check passou na porta ${port} (tentativa ${attempt})"
            return 0
        fi
        echo -n "."
        sleep 2
        ((attempt++)) || true
    done

    echo ""  # Nova linha após os pontos
    error "Health check FALHOU na porta ${port} após ${max_attempts} tentativas"
    return 1
}

# Readiness check no container
readiness_check() {
    local port="$1"
    local max_attempts="${2:-20}"
    local attempt=1

    log "Readiness check na porta ${port} (max ${max_attempts} tentativas)..."

    while [[ ${attempt} -le ${max_attempts} ]]; do
        local response
        response=$(curl -sf "http://localhost:${port}/health/ready" 2>/dev/null || echo "{\"status\":\"fail\"}")

        if echo "${response}" | grep -q '"status":"ok"'; then
            success "Readiness check passou na porta ${port} (tentativa ${attempt})"
            return 0
        fi
        echo -n "."
        sleep 3
        ((attempt++)) || true
    done

    echo ""
    error "Readiness check FALHOU na porta ${port} após ${max_attempts} tentativas"
    return 1
}

# Smoke crítico no container
smoke_critical() {
    local port="$1"

    log "Rodando smoke crítico na porta ${port}..."

    # Smoke via curl (independente de dependências npm na VM).
    # /health/ready é um check composto (db+redis+bullmq+rls+smtp) que pode
    # oscilar em cold-start na micro instance (ex: conexão Redis ainda aquecendo),
    # portanto cada endpoint é validado com retry curto antes de abortar o deploy.
    local endpoints=("/health" "/health/ready")
    local failed=0
    local max_attempts=6

    for ep in "${endpoints[@]}"; do
        local ok=0
        local attempt=1
        while [[ ${attempt} -le ${max_attempts} ]]; do
            if curl -sf "http://localhost:${port}${ep}" > /dev/null 2>&1; then
                success "Smoke ${ep} OK na porta ${port} (tentativa ${attempt})"
                ok=1
                break
            fi
            sleep 3
            ((attempt++)) || true
        done
        if [[ ${ok} -eq 0 ]]; then
            error "Smoke ${ep} FALHOU na porta ${port} após ${max_attempts} tentativas"
            failed=1
        fi
    done

    if [[ ${failed} -eq 1 ]]; then
        return 1
    fi
    return 0
}

# Registrar release com identidade canônica e escrita atômica.
register_release() {
    local color="$1"
    local commit="$2"
    local image="$3"
    local image_id="$4"
    local container_name="$5"
    local image_revision="${EXPECTED_REVISION}"
    local image_platform="${EXPECTED_PLATFORM}"
    local archive_sha256="${EXPECTED_ARCHIVE_SHA256}"
    local build_run_id="${BUILD_RUN_ID}"
    local build_run_url="${BUILD_RUN_URL}"
    local timestamp
    local temp_file

    [[ "${commit}" =~ ^[0-9a-f]{40}$ ]] || {
        error "Release commit não é um SHA-1 completo"
        return 1
    }
    [[ -n "${image_id}" && -n "${container_name}" ]] || {
        error "Metadados de imagem/container incompletos"
        return 1
    }
    command -v jq > /dev/null 2>&1 || {
        error "jq é obrigatório para registrar releases atomically"
        return 1
    }
    timestamp=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
    temp_file=$(mktemp "${RELEASES_FILE}.tmp.XXXXXX")

    if [[ -f "${RELEASES_FILE}" ]]; then
        jq --arg color "${color}" \
           --arg commit "${commit}" \
           --arg image "${image}" \
           --arg image_id "${image_id}" \
           --arg container_name "${container_name}" \
           --arg timestamp "${timestamp}" \
           --arg image_revision "${image_revision}" \
           --arg image_platform "${image_platform}" \
           --arg archive_sha256 "${archive_sha256}" \
           --arg build_run_id "${build_run_id}" \
           --arg build_run_url "${build_run_url}" \
           '. as $root |
            {
              active: {
                color: $color,
                commit: $commit,
                image: $image,
                imageId: $image_id,
                imageRevision: $image_revision,
                platform: $image_platform,
                archiveSha256: $archive_sha256,
                buildRunId: $build_run_id,
                buildRunUrl: $build_run_url,
                containerName: $container_name,
                deployedAt: $timestamp
              },
              previous: ($root.active // {
                color: "",
                commit: "",
                image: "",
                deployedAt: ""
              })
            } + (if $root.rollback then {rollback: $root.rollback} else {} end)
              + (if $root.rollbackEvents then {rollbackEvents: $root.rollbackEvents} else {} end)' \
           "${RELEASES_FILE}" > "${temp_file}"
    else
        jq -n --arg color "${color}" \
              --arg commit "${commit}" \
              --arg image "${image}" \
              --arg image_id "${image_id}" \
              --arg container_name "${container_name}" \
              --arg timestamp "${timestamp}" \
              --arg image_revision "${image_revision}" \
              --arg image_platform "${image_platform}" \
              --arg archive_sha256 "${archive_sha256}" \
              --arg build_run_id "${build_run_id}" \
              --arg build_run_url "${build_run_url}" \
              '{
                active: {
                  color: $color,
                  commit: $commit,
                  image: $image,
                  imageId: $image_id,
                  imageRevision: $image_revision,
                  platform: $image_platform,
                  archiveSha256: $archive_sha256,
                  buildRunId: $build_run_id,
                  buildRunUrl: $build_run_url,
                  containerName: $container_name,
                  deployedAt: $timestamp
                },
                previous: {color: "", commit: "", image: "", deployedAt: ""}
              }' > "${temp_file}"
    fi

    mv -f "${temp_file}" "${RELEASES_FILE}"
    success "Release registrada atomicamente em ${RELEASES_FILE}"
}

# Garantir que o Nginx tem timeouts extendidos para rotas de backup.
# Idempotente: verifica antes de modificar. Nunca falha o deploy.
ensure_nginx_backup_timeouts() {
    local nginx_site="/etc/nginx/sites-available/pub-backend"

    if [[ ! -f "${nginx_site}" ]]; then
        warn "ensure_nginx_backup_timeouts: ${nginx_site} não encontrado, pulando"
        return 0
    fi

    if grep -q 'super-admin/backups' "${nginx_site}" 2>/dev/null; then
        log "Nginx: location backup já presente em ${nginx_site}, nada a fazer"
        return 0
    fi

    log "Nginx: adicionando location block para backup com proxy_read_timeout 300s..."

    local backup_block
    backup_block=$(
        cat <<'NGINX_BLOCK'
    # Backup routes — pg_dump + gzip + hash (added by deploy-blue-green.sh)
    location ~* ^/super-admin/backups {
        proxy_pass http://backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 60s;
        proxy_send_timeout    300s;
        proxy_read_timeout    300s;
        proxy_intercept_errors on;
        error_page 500 502 503 504 /50x.html;
    }

NGINX_BLOCK
    )

    # Inserir o bloco imediatamente antes do 'location /' principal
    if sudo sed -i "s|# Main API|${backup_block}\n    # Main API|"\
            "${nginx_site}" 2>/dev/null; then
        if sudo nginx -t 2>&1 | tee -a "${LOG_FILE}"; then
            sudo systemctl reload nginx 2>&1 | tee -a "${LOG_FILE}" || true
            success "Nginx: location backup aplicado e Nginx recarregado"
        else
            warn "Nginx: config inválida após patch, revertendo..."
            sudo git checkout "${nginx_site}" 2>/dev/null || true
        fi
    else
        warn "ensure_nginx_backup_timeouts: sed falhou, Nginx não modificado"
    fi
}

# Atualizar Nginx upstream
update_nginx() {
    local new_color="$1"

    log "Atualizando Nginx para apontar para ${new_color}..."

    # O arquivo de configuração do Nginx deve usar a variável de ambiente
    # ou incluir um arquivo que definimos aqui
    local nginx_conf="/etc/nginx/conf.d/backend-upstream.conf"

    if [[ ! -d "/etc/nginx/conf.d" ]]; then
        warn "Diretório /etc/nginx/conf.d não existe, Nginx não atualizado"
        return 0
    fi

    # Criar arquivo de upstream
    local upstream_port
    upstream_port=$(get_port_for_color "${new_color}")

    sudo tee "${nginx_conf}" > /dev/null <<EOF
# Auto-generated by deploy-blue-green.sh
# $(date)
upstream backend {
    server 127.0.0.1:${upstream_port};
}
EOF

    # Testar configuração do Nginx
    if sudo nginx -t 2>&1 | tee -a "${LOG_FILE}"; then
        success "Configuração Nginx válida"
    else
        error "Configuração Nginx INVÁLIDA"
        return 1
    fi

    # Recarregar Nginx
    if sudo systemctl reload nginx 2>&1 | tee -a "${LOG_FILE}"; then
        success "Nginx recarregado com sucesso (apontando para ${new_color}:${upstream_port})"
    else
        error "Falha ao recarregar Nginx"
        return 1
    fi
}

# Smoke crítico pelo domínio real
smoke_via_domain() {
    log "Rodando smoke crítico pelo domínio real..."

    # Smoke via curl no domínio público
    if curl -sf "https://api.pubsystem.com.br/health" > /dev/null 2>&1; then
        success "Smoke via domínio OK (health)"
    else
        error "Smoke via domínio FALHOU (health)"
        return 1
    fi

    if curl -sf "https://api.pubsystem.com.br/health/ready" > /dev/null 2>&1; then
        success "Smoke via domínio OK (ready)"
    else
        error "Smoke via domínio FALHOU (ready)"
        return 1
    fi

    return 0
}

# Diagnóstico do container candidato em caso de falha
diagnose_candidate_container() {
    local container_name="$1"
    local port="$2"

    error "=== INICIANDO DIAGNÓSTICO DO CONTAINER CANDIDATO ==="
    
    log "Container: ${container_name}"
    log "Porta: ${port}"
    
    # 1. Listar containers (incluindo parados)
    log "--- Status dos containers ---"
    docker ps -a --filter "name=${container_name}" 2>&1 | tee -a "${LOG_FILE}" || true
    
    # 2. Logs do container (últimas 300 linhas)
    log "--- Logs do container (últimas 300 linhas) ---"
    docker logs --tail=300 "${container_name}" 2>&1 | tee -a "${LOG_FILE}" || true
    
    # 3. Inspeção do estado do container
    log "--- Inspeção do container ---"
    docker inspect "${container_name}" --format='Status={{.State.Status}} ExitCode={{.State.ExitCode}} Error={{.State.Error}} StartedAt={{.State.StartedAt}} FinishedAt={{.State.FinishedAt}}' 2>&1 | tee -a "${LOG_FILE}" || true
    
    # 4. Teste local de health check
    log "--- Teste local de health check ---"
    curl -v "http://127.0.0.1:${port}/health" 2>&1 | tee -a "${LOG_FILE}" || true
    
    error "=== FIM DO DIAGNÓSTICO ==="
    error "Verifique ${LOG_FILE} para detalhes completos"
}

# Preservar o container anterior parado para rollback imediato.
park_previous_container() {
    local previous_color="$1"
    local previous_name
    local status
    previous_name=$(get_container_name_for_color "${previous_color}")

    if ! status=$(docker inspect "${previous_name}" --format '{{.State.Status}}' 2>/dev/null); then
        error "Container anterior ${previous_name} não existe; rollback candidate não preservado"
        return 1
    fi
    if [[ "${status}" == "running" ]]; then
        docker stop "${previous_name}" > /dev/null
    fi
    status=$(docker inspect "${previous_name}" --format '{{.State.Status}}' 2>/dev/null) || {
        error "Não foi possível confirmar o estado de ${previous_name} após park"
        return 1
    }
    case "${status}" in
        exited|stopped)
            success "Container anterior ${previous_name} parado e preservado"
            ;;
        *)
            error "Container anterior ${previous_name} não está parado (estado: ${status})"
            return 1
            ;;
    esac
}

# O candidato parado só pode ser substituído depois que o ativo atual estiver
# saudável e pronto.  Isso mantém o único rollback candidate intacto em caso
# de falha antes do switch.
remove_stale_inactive_container() {
    local active_color="$1"
    local inactive_color="$2"
    local active_name inactive_name status
    active_name=$(get_container_name_for_color "${active_color}")
    inactive_name=$(get_container_name_for_color "${inactive_color}")

    if ! status=$(docker inspect "${active_name}" --format '{{.State.Status}}' 2>/dev/null); then
        error "Ativo ${active_name} ausente; não remover candidate anterior"
        return 1
    fi
    [[ "${status}" == "running" ]] || {
        error "Ativo ${active_name} não está running (estado: ${status})"
        return 1
    }
    health_check "$(get_port_for_color "${active_color}")" 3
    readiness_check "$(get_port_for_color "${active_color}")" 3

    if ! status=$(docker inspect "${inactive_name}" --format '{{.State.Status}}' 2>/dev/null); then
        log "Nenhum candidate parado antigo em ${inactive_name}"
        return 0
    fi
    case "${status}" in
        exited|stopped)
            docker rm "${inactive_name}" > /dev/null
            success "Candidate parado antigo ${inactive_name} removido antes do novo deploy"
            ;;
        running)
            error "Container inativo ${inactive_name} está running; abortando para não remover rollback candidate"
            return 1
            ;;
        *)
            error "Estado inesperado para ${inactive_name}: ${status}"
            return 1
            ;;
    esac
}

# === FLUXO PRINCIPAL ===

main() {
    log "=========================================="
    log "Iniciando deploy Blue-Green"
    log "Image tag: ${IMAGE_TAG}"
    log "=========================================="

    notify_internal_deploy "deploy_started"

    # Verificar arquivo .env
    if [[ ! -f "${ENV_FILE}" ]]; then
        error "Arquivo .env não encontrado: ${ENV_FILE}"
        exit 1
    fi

    # O .env canônico usa delimitadores dotenv. Docker's --env-file trata esses
    # delimitadores como dados literais, então o runtime recebe uma projeção
    # raw temporária e fail-closed, nunca o arquivo canônico diretamente.
    DOCKER_ENV_FILE=$(mktemp "${DEPLOY_DIR}/.docker-runtime-env.XXXXXX")
    if ! python3 "${SCRIPT_DIR}/update-env-safe.py" render-docker-env \
        --env-file "${ENV_FILE}" \
        --output "${DOCKER_ENV_FILE}" \
        --role runtime; then
        error "Falha ao renderizar projeção Docker do .env"
        exit 1
    fi
    success "Projeção Docker do .env renderizada com segurança"

    DOCKER_MIGRATION_ENV_FILE=$(mktemp "${DEPLOY_DIR}/.docker-migration-env.XXXXXX")
    if ! python3 "${SCRIPT_DIR}/update-env-safe.py" render-docker-env \
        --env-file "${MIGRATION_ENV_FILE}" \
        --output "${DOCKER_MIGRATION_ENV_FILE}" \
        --role migration \
        --runtime-env-file "${ENV_FILE}"; then
        error "Credenciais dedicadas de migration ausentes ou inválidas"
        exit 1
    fi
    success "Projeção Docker da role de migration renderizada separadamente"

    # Verificar arquivo de credenciais GCS (obrigatório para uploads de imagem)
    if [[ ! -f "${GCS_CREDENTIALS_HOST_PATH}" ]]; then
        error "Arquivo de credenciais GCS não encontrado: ${GCS_CREDENTIALS_HOST_PATH}"
        error "Configure GCS_CREDENTIALS_HOST_PATH ou crie o arquivo em ${HOME}/pub-system/gcs-credentials.json"
        exit 1
    fi
    local gcs_size
    gcs_size=$(wc -c < "${GCS_CREDENTIALS_HOST_PATH}" 2>/dev/null || echo 0)
    if [[ "${gcs_size}" -lt 100 ]]; then
        error "Arquivo de credenciais GCS parece inválido ou vazio (${gcs_size} bytes): ${GCS_CREDENTIALS_HOST_PATH}"
        exit 1
    fi
    success "Credenciais GCS OK: ${GCS_CREDENTIALS_HOST_PATH} (${gcs_size} bytes)"

    # Require the candidate's C3 coordinator to publish and read-verify a
    # protected DB+object archive before any schema migration or color change.
    if ! python3 - "${DOCKER_ENV_FILE}" <<'PY'
import sys
values = {}
for raw in open(sys.argv[1], encoding='utf-8'):
    line = raw.rstrip('\n')
    if not line or line.startswith('#') or '=' not in line:
        continue
    key, value = line.split('=', 1)
    values[key] = value
required = ('TENANT_RECOVERY_GCS_BUCKET_NAME', 'TENANT_RECOVERY_GCS_KMS_KEY')
if values.get('GLOBAL_BACKUP_GCS_WRITE_ENABLED') != 'true' or any(not values.get(key) for key in required):
    raise SystemExit(1)
PY
    then
        error "Arquivo runtime não habilita um archive privado de backup verificável"
        exit 1
    fi

    # Verificar imagem Docker
    if ! docker image inspect "pub-backend:${IMAGE_TAG}" > /dev/null 2>&1; then
        error "Imagem pub-backend:${IMAGE_TAG} não encontrada localmente"
        log "Tentando carregar de pub-backend.tar.gz..."

        if [[ -f "${HOME}/pub-system/pub-backend.tar.gz" ]]; then
            docker load < "${HOME}/pub-system/pub-backend.tar.gz"
            docker tag "pub-backend:latest" "pub-backend:${IMAGE_TAG}"
        else
            error "Imagem não encontrada e pub-backend.tar.gz não existe"
            exit 1
        fi
    fi

    # Descobrir cores
    ACTIVE_COLOR=$(get_active_color)
    INACTIVE_COLOR=$(get_inactive_color "${ACTIVE_COLOR}")

    log "Cor ativa atual: ${ACTIVE_COLOR}"
    log "Cor inativa (candidato): ${INACTIVE_COLOR}"

    INACTIVE_PORT=$(get_port_for_color "${INACTIVE_COLOR}")
    INACTIVE_NAME=$(get_container_name_for_color "${INACTIVE_COLOR}")

    log "Porta da cor inativa: ${INACTIVE_PORT}"
    log "Nome do container candidato: ${INACTIVE_NAME}"

    local c3_output c3_result
    log "Executando o C3 da imagem candidata antes de migrations e cutover..."
    if ! c3_output=$(docker run --rm \
        --name "pub-predeploy-c3-${IMAGE_TAG:0:12}-$$" \
        --env-file "${DOCKER_ENV_FILE}" \
        -e DB_HOST=postgres \
        -e DB_PORT=5432 \
        -e NODE_ENV=production \
        -v "${GCS_CREDENTIALS_HOST_PATH}:/app/gcs-credentials.json:ro" \
        -v "${HOME}/pub-system/backups:/backups" \
        -e BACKUP_DIR=/backups \
        --network pub-network \
        "pub-backend:${IMAGE_TAG}" backup-c3 2>&1); then
        error "Backup C3 pré-atualização falhou; nenhuma migration ou troca de cor foi executada"
        exit 1
    fi
    c3_result=$(printf '%s\n' "${c3_output}" | sed -n 's/^C3_BACKUP_RESULT=//p' | tail -n 1)
    if [[ -z "${c3_result}" ]] || ! python3 - "${c3_result}" "${HOME}/pub-system/backups" <<'PY'
import hashlib
import json
import re
import sys
from pathlib import Path

try:
    result = json.loads(sys.argv[1])
    backup_dir = Path(sys.argv[2])
    name = result['fileName']
    checksum = result['checksumSha256']
    archive = result['globalArchiveVerification']
    if not re.fullmatch(r'pub_system_manual_[0-9TZ_-]+_[0-9a-f-]{36}\.sql\.gz', name):
        raise ValueError()
    if not re.fullmatch(r'[a-f0-9]{64}', checksum):
        raise ValueError()
    if result.get('c3Verified') is not True or not result.get('backupRunId') or not result.get('coverageBatchId'):
        raise ValueError()
    if archive.get('status') != 'VERIFIED' or archive.get('kmsProtected') is not True:
        raise ValueError()
    if not re.fullmatch(r'[a-f0-9]{64}', archive.get('manifestSha256', '')) or not re.fullmatch(r'[a-f0-9]{64}', archive.get('checksumsSha256', '')):
        raise ValueError()
    if archive.get('objectPrefix') != f"global-recovery/backups/{result['backupRunId']}/":
        raise ValueError()
    if archive.get('verifiedObjectCount') != archive.get('mediaObjectCount', -1) + 1:
        raise ValueError()
    path = backup_dir / name
    sidecar = backup_dir / f'{name}.sha256'
    if not path.is_file() or not sidecar.is_file() or path.stat().st_size != result.get('fileSizeBytes') or path.stat().st_size <= 0:
        raise ValueError()
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != checksum or sidecar.read_text(encoding='utf-8').strip() != f'{checksum}  {name}':
        raise ValueError()
except Exception:
    raise SystemExit(1)
PY
    then
        error "A evidência C3, checksums, manifesto ou CMEK não passou na validação; deploy bloqueado"
        exit 1
    fi
    success "Backup C3 e archive privado verificados; migrations podem prosseguir"

    # 1. Substituir somente um candidate anterior parado, depois de provar
    # que o ativo atual continua running/healthy/ready.
    log "Verificando candidate inativo anterior antes da substituição..."
    remove_stale_inactive_container "${ACTIVE_COLOR}" "${INACTIVE_COLOR}"

    # Run schema changes with the dedicated migration role before starting the
    # candidate. Runtime secrets are excluded from this projection.
    log "Executando migrations com role dedicada antes do candidato..."
    if ! docker run --rm \
        --name "pub-migrations-${INACTIVE_COLOR}-$$" \
        --env-file "${DOCKER_MIGRATION_ENV_FILE}" \
        --network pub-network \
        "pub-backend:${IMAGE_TAG}" migrate; then
        error "Migrations falharam; candidato não será iniciado"
        exit 1
    fi

    local active_port
    case "${ACTIVE_COLOR}" in
        blue|green) active_port=$(get_port_for_color "${ACTIVE_COLOR}") ;;
        *) error "Cor ativa inválida antes da verificação pós-migration"; exit 1 ;;
    esac
    log "Verificando o código ativo contra o schema pós-migration antes de iniciar a candidata..."
    if ! health_check "${active_port}" 3 || ! readiness_check "${active_port}" 3; then
        error "A versão ativa não permaneceu healthy/ready após migrations; candidata não será iniciada"
        exit 1
    fi
    printf 'true\n' > "${PREVIOUS_CODE_SCHEMA_COMPATIBILITY_FILE}"
    success "Compatibilidade operacional mínima da versão ativa confirmada por health/readiness pós-migration"

    # 2. Subir nova versão na cor inativa
    log "Subindo nova versão na cor ${INACTIVE_COLOR}..."

    docker run -d \
        --name "${INACTIVE_NAME}" \
        --env-file "${DOCKER_ENV_FILE}" \
        -e DB_HOST=postgres \
        -e DB_PORT=5432 \
        -e NODE_ENV=production \
        -e "NODE_OPTIONS=--max-old-space-size=384" \
        -p "${INACTIVE_PORT}:3000" \
        -v "${GCS_CREDENTIALS_HOST_PATH}:/app/gcs-credentials.json:ro" \
        -v "${HOME}/pub-system/backups:/backups" \
        -e BACKUP_DIR=/backups \
        -v "${DEPLOY_DIR}:/app/deploy:ro" \
        -e OPERATIONS_DEPLOY_DIR=/app/deploy \
        --network pub-network \
        --restart unless-stopped \
        "pub-backend:${IMAGE_TAG}" app

    success "Container ${INACTIVE_NAME} iniciado na porta ${INACTIVE_PORT}"

    # 3. Health check técnico
    log "=== Fase 1: Health Check Técnico ==="
    if ! health_check "${INACTIVE_PORT}" 45; then
        error "Health check falhou. Abortando deploy."
        diagnose_candidate_container "${INACTIVE_NAME}" "${INACTIVE_PORT}"
        log "Removendo container candidato..."
        docker stop "${INACTIVE_NAME}" 2>/dev/null || true
        docker rm "${INACTIVE_NAME}" 2>/dev/null || true
        exit 1
    fi

    # 4. Readiness check
    log "=== Fase 2: Readiness Check ==="
    if ! readiness_check "${INACTIVE_PORT}" 20; then
        error "Readiness check falhou. Abortando deploy."
        diagnose_candidate_container "${INACTIVE_NAME}" "${INACTIVE_PORT}"
        log "Removendo container candidato..."
        docker stop "${INACTIVE_NAME}" 2>/dev/null || true
        docker rm "${INACTIVE_NAME}" 2>/dev/null || true
        exit 1
    fi

    # 5. Smoke crítico universal
    log "=== Fase 3: Smoke Crítico Universal ==="
    if ! smoke_critical "${INACTIVE_PORT}"; then
        error "Smoke crítico falhou. Abortando deploy."
        diagnose_candidate_container "${INACTIVE_NAME}" "${INACTIVE_PORT}"
        log "Removendo container candidato..."
        docker stop "${INACTIVE_NAME}" 2>/dev/null || true
        docker rm "${INACTIVE_NAME}" 2>/dev/null || true
        exit 1
    fi

    # 6. Garantir timeouts Nginx para backup antes de trocar tráfego
    log "=== Fase 4a: Garantir Nginx Backup Timeouts ==="
    ensure_nginx_backup_timeouts

    # 6. Trocar Nginx para cor inativa
    log "=== Fase 4b: Troca de Tráfego (Nginx) ==="
    if ! update_nginx "${INACTIVE_COLOR}"; then
        error "Falha ao atualizar Nginx. Iniciando rollback..."
        # Recarregar Nginx com a configuração antiga (se possível)
        sudo systemctl reload nginx 2>/dev/null || true
        exit 1
    fi

    # 7. Atualizar arquivo de cor ativa
    echo "${INACTIVE_COLOR}" > "${ACTIVE_COLOR_FILE}"
    success "Cor ativa atualizada para ${INACTIVE_COLOR}"

    # 8. Smoke crítico pelo domínio real
    log "=== Fase 5: Smoke via Domínio Real ==="
    sleep 5  # Aguardar propagação

    DEPLOY_SMOKE_STATUS="unknown"
    if ! smoke_via_domain; then
        DEPLOY_SMOKE_STATUS="failed"
        notify_internal_deploy "deploy_failed"
        error "Smoke via domínio falhou; o workflow de control plane será responsável pelo rollback elegível"
        exit 1
    fi
    DEPLOY_SMOKE_STATUS="ok"

    # 9. Registrar release
    local commit_hash image_id
    commit_hash=$(cd "${HOME}/pub-system" && git rev-parse HEAD)
    [[ "${commit_hash}" =~ ^[0-9a-f]{40}$ ]] || {
        error "Não foi possível obter SHA completo para release"
        exit 1
    }
    image_id=$(docker image inspect "pub-backend:${IMAGE_TAG}" --format '{{.Id}}')
    [[ -n "${image_id}" ]] || {
        error "Não foi possível obter image ID da release"
        exit 1
    }

    register_release "${INACTIVE_COLOR}" "${commit_hash}" "pub-backend:${IMAGE_TAG}" "${image_id}" "${INACTIVE_NAME}"

    # 10. Cleanup (remover container antigo após um delay seguro)
    log "=== Fase 6: Cleanup ==="
    sleep 10  # Garantir que não há conexões pendentes no container antigo

    park_previous_container "${ACTIVE_COLOR}"

    success "=========================================="
    notify_internal_deploy "deploy_succeeded"
    success "Deploy Blue-Green CONCLUÍDO com sucesso!"
    success "Nova versão ativa: ${INACTIVE_COLOR} (${IMAGE_TAG})"
    success "Domínio: https://api.pubsystem.com.br"
    success "=========================================="

    log "Deploy log: ${LOG_FILE}"
    log "Releases: ${RELEASES_FILE}"
}

# Executar somente quando invocado diretamente; permite testes por source.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
