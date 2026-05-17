#!/bin/bash
ENV_FILE=~/pub-system/.env
_get() { grep "^${1}=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-; }
ADMIN_PASS=$(_get ADMIN_SENHA)

echo "=== LOGIN ==="
printf '{"email":"superadmin@pubsystem.com.br","senha":"%s"}' "$ADMIN_PASS" > /tmp/l.json
RESP=$(curl -sf -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' -d @/tmp/l.json)
TOKEN=$(echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('access_token',''))" 2>/dev/null)
rm -f /tmp/l.json

if [ -z "$TOKEN" ]; then
  echo "FAIL login: $RESP"
  exit 1
fi
echo "OK login"

echo ""
echo "=== 1. INCIDENTS (deve ser 200) ==="
RESP=$(curl -si "http://localhost:3000/super-admin/incidents?page=1&limit=20" \
  -H "Authorization: Bearer $TOKEN")
STATUS=$(echo "$RESP" | grep "^HTTP" | awk '{print $2}')
BODY=$(echo "$RESP" | grep -v "^HTTP\|^[A-Za-z-]*:" | tail -1)
echo "HTTP: $STATUS"
echo "Body: $BODY" | head -c 300
echo ""

if [ "$STATUS" = "200" ]; then
  echo "✅ INCIDENTS: OK"
else
  echo "❌ INCIDENTS: FALHOU ($STATUS)"
fi

echo ""
echo "=== 2. BACKUP STATUS ==="
RESP=$(curl -s "http://localhost:3000/super-admin/backups/status" \
  -H "Authorization: Bearer $TOKEN")
echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print('status:', d.get('status'), '| backupDir:', d.get('backupDir'), '| warnings:', d.get('warnings'))" 2>/dev/null || echo "$RESP" | head -c 300
echo ""

echo ""
echo "=== 3. AUDIT LOGS — verificar erro actorId ==="
ERRORS=$(docker logs pub-backend 2>&1 | grep 'column "actorId"' | wc -l)
echo "Erros actorId desde restart: $ERRORS"
if [ "$ERRORS" = "0" ]; then
  echo "✅ AUDIT: OK (sem erros actorId)"
else
  echo "❌ AUDIT: ainda com erros actorId"
fi

echo ""
echo "=== 4. IMAGEM DO CONTAINER ==="
docker inspect pub-backend --format='{{.Config.Image}} | criado: {{.Created}}' 2>/dev/null
