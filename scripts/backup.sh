#!/bin/bash
# =============================================================================
# Backup PostgreSQL — Pub System
# Uso: ./scripts/backup.sh [--daily] [--weekly]
# Executar na Oracle VM: cd ~/pub-system && ./scripts/backup.sh
#
# O arquivo final só aparece depois de dump, gzip e validação concluídos.
# Retenção é executada exclusivamente pelo painel Super Admin, com preview.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_DIR}/backups}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Cores
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[$(date '+%H:%M:%S')]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[$(date '+%H:%M:%S')]${NC} $1"; }
log_error() { echo -e "${RED}[$(date '+%H:%M:%S')]${NC} $1"; }

# Parse argumentos
BACKUP_TYPE="deploy"
MIN_SIZE_BYTES="${BACKUP_MIN_SIZE_BYTES:-1024}"

for arg in "$@"; do
    case $arg in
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
    esac
done

FILENAME="pub_system_${BACKUP_TYPE}_${TIMESTAMP}.sql.gz"
FINAL_PATH="${BACKUP_DIR}/${FILENAME}"
TEMP_PATH="${FINAL_PATH}.tmp"
CHECKSUM_TEMP="${TEMP_PATH}.sha256"

cleanup_temp() {
    rm -f "$TEMP_PATH" "$CHECKSUM_TEMP"
}
trap cleanup_temp EXIT

# Carregar .env se existir
if [ -f "${PROJECT_DIR}/.env" ]; then
    set -a
    source "${PROJECT_DIR}/.env" 2>/dev/null || true
    set +a
fi

# Defaults
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-postgres}"
DB_DATABASE="${DB_DATABASE:-pub_system_db}"

echo ""
echo "=========================================="
echo "  BACKUP — Pub System"
echo "=========================================="
echo ""
log_info "Tipo: $BACKUP_TYPE"
log_info "Destino oficial: ${BACKUP_DIR}"

# Criar diretorio
mkdir -p "$BACKUP_DIR"

if ! docker inspect pub-postgres >/dev/null 2>&1; then
    log_error "Container oficial pub-postgres nao encontrado"
    exit 1
fi

log_info "Executando pg_dump no container pub-postgres"
if ! docker exec pub-postgres sh -lc \
    'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --format=plain' \
    | gzip > "$TEMP_PATH"; then
    log_error "Backup falhou durante pg_dump/gzip"
    rm -f "$TEMP_PATH"
    exit 1
fi

SIZE_BYTES=$(wc -c < "$TEMP_PATH")
if [ "$SIZE_BYTES" -lt "$MIN_SIZE_BYTES" ]; then
    log_error "Backup menor que o minimo configurado (${MIN_SIZE_BYTES} bytes)"
    rm -f "$TEMP_PATH"
    exit 1
fi

if ! gzip -t "$TEMP_PATH" 2>/dev/null; then
    log_error "Backup corrompido: gzip invalido"
    rm -f "$TEMP_PATH"
    exit 1
fi

if ! sha256sum "$TEMP_PATH" | awk '{print $1}' > "$CHECKSUM_TEMP"; then
    log_error "Falha ao gerar checksum SHA-256"
    exit 1
fi

mv "$TEMP_PATH" "$FINAL_PATH"
mv "$CHECKSUM_TEMP" "${FINAL_PATH}.sha256"
SIZE=$(du -h "$FINAL_PATH" | cut -f1)
log_info "Backup criado e validado: ${FILENAME} (${SIZE}, ${SIZE_BYTES} bytes)"

# Listar backups atuais
echo ""
log_info "Backups disponiveis:"
ls -lh "${BACKUP_DIR}"/pub_system_*.sql.gz 2>/dev/null | while read line; do
    echo "  $line"
done

TOTAL_SIZE=$(du -sh "$BACKUP_DIR" 2>/dev/null | cut -f1)
log_info "Total em disco: $TOTAL_SIZE"

echo ""
echo -e "${GREEN}=========================================="
echo "  BACKUP CONCLUIDO COM SUCESSO"
echo "==========================================${NC}"
echo ""
echo "Arquivo: ${FINAL_PATH}"
echo "Tamanho: ${SIZE}"
echo ""
echo "Para restaurar:"
echo "  ./scripts/rollback.sh --db-only ${BACKUP_DIR}/${FILENAME}"
echo "  # ou"
echo "  ./scripts/restore-db.sh ${BACKUP_DIR}/${FILENAME}"
