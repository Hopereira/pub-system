#!/bin/bash
# =============================================================================
# Backup PostgreSQL — Pub System
# Uso: ./scripts/backup.sh [--daily] [--weekly]
# Executar na Oracle VM: cd ~/pub-system && ./scripts/backup.sh
#
# O backup oficial e elegível para hard delete delega ao backend C3 coordinator.
# O script não executa pg_dump diretamente para não duplicar a prova de snapshot.
# =============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[$(date '+%H:%M:%S')]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[$(date '+%H:%M:%S')]${NC} $1"; }
log_error() { echo -e "${RED}[$(date '+%H:%M:%S')]${NC} $1"; }

BACKUP_TYPE="deploy"
for arg in "$@"; do
    case "$arg" in
        --daily)
            BACKUP_TYPE="daily"
            ;;
        --weekly)
            BACKUP_TYPE="weekly"
            ;;
        --help|-h)
            echo "Uso: $0 [--daily] [--weekly]"
            echo ""
            echo "Opcoes:"
            echo "  (sem flag)  Backup pre-deploy"
            echo "  --daily     Backup diario"
            echo "  --weekly    Backup semanal"
            exit 0
            ;;
        *)
            log_error "Argumento desconhecido: $arg"
            exit 1
            ;;
    esac
done

find_backend_container() {
    if [ -n "${BACKUP_BACKEND_CONTAINER:-}" ]; then
        echo "$BACKUP_BACKEND_CONTAINER"
        return 0
    fi

    for candidate in pub-backend pub-backend-blue pub-backend-green pub_system_backend; do
        if docker inspect -f '{{.State.Running}}' "$candidate" 2>/dev/null | grep -q '^true$'; then
            echo "$candidate"
            return 0
        fi
    done

    return 1
}

echo ""
echo "=========================================="
echo "  BACKUP — Pub System"
echo "=========================================="
echo ""
log_info "Tipo: $BACKUP_TYPE"
log_info "Modo: Coverage C3 coordinator"

if ! BACKEND_CONTAINER="$(find_backend_container)"; then
    log_error "Nenhum container backend oficial em execução encontrado para delegar o backup C3"
    log_error "Backups produzidos fora do coordinator não possuem cobertura C3 PROVEN"
    exit 1
fi

log_info "Delegando backup ao container backend: ${BACKEND_CONTAINER}"
if ! docker exec "$BACKEND_CONTAINER" node dist/src/scripts/backup-coverage-c3.js "$@"; then
    log_error "Backup C3 falhou no coordinator backend"
    exit 1
fi

echo ""
echo -e "${GREEN}=========================================="
echo "  BACKUP C3 CONCLUIDO COM SUCESSO"
echo "==========================================${NC}"
