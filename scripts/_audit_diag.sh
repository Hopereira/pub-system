#!/bin/bash
ENV_FILE=~/pub-system/.env
_get() { grep "^${1}=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-; }
PG_USER=$(_get POSTGRES_USER); PG_USER="${PG_USER:-pubuser}"
PG_DB=$(_get POSTGRES_DB); PG_DB="${PG_DB:-pubsystem}"

echo "=== COLUNAS DA TABELA AUDIT_LOGS ==="
docker exec pub-postgres psql -U "$PG_USER" -d "$PG_DB" -c \
  "SELECT column_name, data_type FROM information_schema.columns WHERE table_name='audit_logs' ORDER BY ordinal_position;"

echo ""
echo "=== INCIDENTS SERVICE STACK TRACE COMPLETO ==="
docker logs pub-backend 2>&1 | grep -A 15 "Cannot read properties of undefined"
