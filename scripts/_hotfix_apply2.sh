#!/bin/bash
set -e
ENV_FILE=~/pub-system/.env
BACKUP_HOST_DIR="$HOME/pub-system/backups"

echo "=== 1. Criando diretório de backups em $BACKUP_HOST_DIR ==="
mkdir -p "$BACKUP_HOST_DIR"
chmod 750 "$BACKUP_HOST_DIR"
echo "OK: $BACKUP_HOST_DIR criado"

echo ""
echo "=== 2. Injetando BACKUP_DIR no .env ==="
if grep -q "^BACKUP_DIR=" "$ENV_FILE" 2>/dev/null; then
  sed -i "s|^BACKUP_DIR=.*|BACKUP_DIR=/backups|" "$ENV_FILE"
else
  echo "BACKUP_DIR=/backups" >> "$ENV_FILE"
fi
grep "BACKUP_DIR" "$ENV_FILE"

echo ""
echo "=== 3. Parando container ==="
docker kill pub-backend 2>/dev/null || true
docker rm   pub-backend 2>/dev/null || true

echo ""
echo "=== 4. Garantindo rede ==="
docker network inspect pub-network &>/dev/null || docker network create pub-network
docker network connect --alias postgres pub-network pub-postgres 2>/dev/null || true

echo ""
echo "=== 5. Subindo container com volume de backups ==="
_get() { grep "^${1}=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-; }
PG_USER=$(_get POSTGRES_USER); PG_USER="${PG_USER:-pubuser}"
PG_PASS=$(_get POSTGRES_PASSWORD)
PG_DB=$(_get POSTGRES_DB); PG_DB="${PG_DB:-pubsystem}"

docker run -d --name pub-backend \
  --network pub-network \
  -p 3000:3000 \
  --env-file "$ENV_FILE" \
  -e NODE_ENV=production \
  -e NODE_OPTIONS=--max-old-space-size=384 \
  -e DB_HOST=postgres \
  -e DB_PORT=5432 \
  -e DB_USER="$PG_USER" \
  -e DB_PASSWORD="$PG_PASS" \
  -e DB_DATABASE="$PG_DB" \
  -e BACKUP_DIR=/backups \
  -v ~/pub-system/gcs-credentials.json:/app/gcs-credentials.json:ro \
  -v "$BACKUP_HOST_DIR":/backups \
  --restart unless-stopped \
  pub-backend:latest

echo ""
echo "=== 6. Aguardando health (max 60s) ==="
for i in $(seq 1 20); do
  sleep 3
  if curl -sf http://localhost:3000/health > /dev/null 2>&1; then
    echo "OK: Backend UP após ${i}x3s"
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "TIMEOUT: Logs:"
    docker logs pub-backend --tail 30
    exit 1
  fi
done

echo ""
echo "=== 7. Verificando BACKUP_DIR e volume ==="
docker exec pub-backend env | grep BACKUP || echo "BACKUP_DIR não encontrado"
docker exec pub-backend ls -la /backups/ 2>/dev/null && echo "OK: volume montado"
echo "Dir host: $(ls -la $BACKUP_HOST_DIR)"
