#!/bin/bash
ENV_FILE=~/pub-system/.env
_get() { grep "^${1}=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-; }
PG_USER=$(_get POSTGRES_USER); PG_USER="${PG_USER:-pubuser}"
PG_DB=$(_get POSTGRES_DB); PG_DB="${PG_DB:-pubsystem}"

echo "=== MIGRATIONS RECENTES ==="
docker exec pub-postgres psql -U "$PG_USER" -d "$PG_DB" -c \
  "SELECT name, timestamp FROM migrations ORDER BY timestamp DESC LIMIT 20;"

echo ""
echo "=== TABELAS INCIDENTS/BACKUP ==="
docker exec pub-postgres psql -U "$PG_USER" -d "$PG_DB" -c \
  "SELECT to_regclass('public.incidents') AS incidents,
          to_regclass('public.incident_events') AS incident_events,
          to_regclass('public.incident_affected_tenants') AS incident_affected_tenants,
          to_regclass('public.backup_records') AS backup_records,
          to_regclass('public.backup_validation_events') AS backup_validation_events;"

echo ""
echo "=== BACKUP_DIR NO CONTAINER ==="
docker exec pub-backend env | grep BACKUP || echo "BACKUP_DIR não configurado"

echo ""
echo "=== UID DO PROCESSO NO CONTAINER ==="
docker exec pub-backend id

echo ""
echo "=== ERRO INCIDENTS 500 (logs) ==="
docker logs pub-backend 2>&1 | grep -i "incident\|500\|Error\|error" | tail -20

echo ""
echo "=== COLUNAS DA TABELA INCIDENTS (se existir) ==="
docker exec pub-postgres psql -U "$PG_USER" -d "$PG_DB" -c \
  "SELECT column_name, data_type FROM information_schema.columns WHERE table_name='incidents' ORDER BY ordinal_position;" 2>/dev/null || echo "Tabela incidents não existe"
