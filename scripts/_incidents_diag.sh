#!/bin/bash
ENV_FILE=~/pub-system/.env
_get() { grep "^${1}=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-; }
ADMIN_PASS=$(_get ADMIN_SENHA)

printf '{"email":"superadmin@pubsystem.com.br","senha":"%s"}' "$ADMIN_PASS" > /tmp/l.json
TOKEN=$(curl -sf -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' -d @/tmp/l.json \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('access_token',''))" 2>/dev/null)
rm -f /tmp/l.json

echo "=== GET /super-admin/incidents?page=1&limit=20 ==="
curl -si "http://localhost:3000/super-admin/incidents?page=1&limit=20" \
  -H "Authorization: Bearer $TOKEN" | tail -30

echo ""
echo "=== LOGS INCIDENTS DO CONTAINER ==="
docker logs pub-backend 2>&1 | grep -i "incident" | tail -20

echo ""
echo "=== ÚLTIMAS LINHAS DO LOG (erros) ==="
docker logs pub-backend 2>&1 | grep -E "ERROR|500|incident" | tail -30
