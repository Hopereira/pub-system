#!/bin/bash
set -e
ENV_FILE=~/pub-system/.env

echo "=== 1. Criando diretório de backups com permissões corretas ==="
sudo mkdir -p /opt/pub-system/backups
sudo chown -R 1001:1001 /opt/pub-system/backups
sudo chmod 750 /opt/pub-system/backups
echo "OK: /opt/pub-system/backups criado (uid=1001)"

echo ""
echo "=== 2. Injetando BACKUP_DIR no .env ==="
if grep -q "^BACKUP_DIR=" "$ENV_FILE" 2>/dev/null; then
  sed -i "s|^BACKUP_DIR=.*|BACKUP_DIR=/backups|" "$ENV_FILE"
else
  echo "BACKUP_DIR=/backups" >> "$ENV_FILE"
fi
grep "BACKUP_DIR" "$ENV_FILE"
echo "OK: BACKUP_DIR=/backups no .env"

echo ""
echo "=== 3. Parando container atual ==="
docker kill pub-backend 2>/dev/null || true
docker rm   pub-backend 2>/dev/null || true
echo "OK: container parado"

echo ""
echo "=== 4. Garantindo rede ==="
docker network inspect pub-network &>/dev/null || docker network create pub-network
docker network connect --alias postgres pub-network pub-postgres 2>/dev/null || true
echo "OK: rede configurada"

echo ""
echo "=== 5. Subindo container com novo volume e BACKUP_DIR ==="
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
  -v /opt/pub-system/backups:/backups \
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
    echo "TIMEOUT: Backend não respondeu. Logs:"
    docker logs pub-backend --tail 30
    exit 1
  fi
done

echo ""
echo "=== 7. Verificando BACKUP_DIR no container ==="
docker exec pub-backend env | grep BACKUP
docker exec pub-backend ls -la /backups/ 2>/dev/null || echo "dir vazio ou não montado"
