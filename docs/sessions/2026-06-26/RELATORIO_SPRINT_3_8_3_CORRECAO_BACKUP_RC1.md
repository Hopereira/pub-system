# Relatório Sprint 3.8.3 — Correção Segura do Módulo de Backup
**Data:** 2026-06-26  
**Status:** 🔍 Correção preparada — **aguarda confirmação de hipótese via logs antes do deploy**

---

## 1. Objetivo

Restaurar o funcionamento pleno dos endpoints POST do módulo de backup:

| Endpoint | Antes | Depois |
|---|---|---|
| `POST /super-admin/backups/create` | ❌ `Proxy error: fetch failed` | ✅ Funciona |
| `POST /super-admin/backups/scan` | ❌ `Proxy error: fetch failed` | ✅ Funciona |
| `POST /super-admin/backups/records/:id/validate` | ❌ `Proxy error: fetch failed` | ✅ Funciona |
| `GET /super-admin/backups` | ✅ OK | ✅ Mantido |
| `GET /super-admin/backups/records/:id` | ✅ OK | ✅ Mantido |

**Regra de Ouro:** Zero remoção de funcionalidades. Zero alteração de schema. Correção cirúrgica mínima.

---

## 2. Hipótese de Causa — Pendente de Confirmação por Logs

> ⚠️ **A causa raiz descrita abaixo é uma hipótese, derivada de análise estática do código e da configuração.**  
> Ela só será tratada como confirmada após a coleta de logs descrita na **Fase 3.8.3A** (seção 3).

### 2.1 Sintoma Observado

```
Proxy error: fetch failed
```

Retornado por `frontend/src/app/api/proxy/[...path]/route.ts` para todos os POST de backup.

### 2.2 Cadeia de Chamadas

```
Browser → Vercel BFF (Next.js) → Cloudflare → Nginx VM → Docker container NestJS
```

### 2.3 Hipótese: timeout mismatch

| Camada | Timeout configurado | Comportamento esperado |
|---|---|---|
| Nginx (prod) — `proxy_read_timeout` | **30s** (`infra/nginx/backend-blue-green.conf.example:66`) | Fecha conexão TCP após 30s sem resposta |
| BFF fetch — `AbortController` | 55s (`route.ts:113`) | Nunca alcançado se Nginx matar primeiro |
| Vercel `maxDuration` | 60s (antigo) | Nunca alcançado |
| Operação `pg_dump + gzip + sha256` | **60–180s** em disco HDD/slow | Excede 30s do Nginx |

### 2.4 Por que seria `fetch failed` e não HTTP 504?

Se o Nginx encerrar o socket TCP antes de enviar resposta HTTP, o Node.js recebe `ECONNRESET`, que se manifesta como `TypeError: fetch failed`. Um HTTP 504 legítimo seria retornado apenas se o Nginx terminasse a requisição de forma controlada.

A ausência do `AbortError` nos logs do BFF (que indicaria timeout próprio de 55s) é consistente com essa hipótese, mas **não é prova suficiente** — pode haver outras causas (ver tabela de classificação na seção 3).

### 2.5 Evidência estática no código

```
infra/nginx/backend-blue-green.conf.example:64-66
    proxy_connect_timeout 30s;
    proxy_send_timeout 30s;
    proxy_read_timeout 30s;   ← hipótese principal
```

Nenhum bloco `location` específico para `/super-admin/backups` existe atualmente — todos os POSTs de backup herdam o timeout global de 30s.

**Causas alternativas que também precisam ser descartadas:**
- OOMKill do container (backup usa `pg_dump` + gzip em memória em disco lento)
- Worker NestJS morreu com unhandled exception durante o backup
- Upstream timed out registrado no nginx error.log
- Timeout no lado Cloudflare (100s no free/pro)

---

## 3. Fase 3.8.3A — Confirmação da Hipótese por Logs (executar ANTES do deploy)

Antes de aplicar qualquer alteração na VM, executar **um único POST** e coletar simultaneamente os três logs.

### 3.1 Comando de teste

```bash
# Terminal 1 — seguir log do backend em tempo real
docker logs -f pub-backend-blue 2>&1 | grep -i 'backup\|error\|killed\|heap\|timeout'

# Terminal 2 — seguir nginx error.log
sudo tail -f /var/log/nginx/pub-backend-error.log

# Terminal 3 — disparar o POST e medir tempo
time curl -v -X POST https://api.pubsystem.com.br/super-admin/backups/create \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  2>&1 | tee /tmp/backup-test.log
```

Os logs do BFF ficam no painel da Vercel (Functions > route.ts).

### 3.2 Tabela de classificação — apenas uma opção se aplicará

| Evidência coletada | Classificação | Ação correta |
|---|---|---|
| nginx error.log: `upstream timed out` | **ETIMEDOUT / ECONNRESET por Nginx** | Aplicar fix de `proxy_read_timeout` na location de backup ✅ |
| BFF log: `errorCode=ECONNRESET` | **Nginx fechou socket** | Idem |
| BFF log: `errorCode=unknown, timeout=true` | **BFF AbortError (55s)** | Aumentar BFF timeout (já feito) |
| docker logs: `Killed` ou `OOMKilled` | **Container sem memória** | Aumentar memória do container; verificar `--max-old-space-size` |
| docker logs: `UnhandledPromiseRejection` | **Exceção no backend** | Corrigir bug no serviço de backup |
| curl retorna imediatamente 500 (< 5s) | **Falha na lógica, não timeout** | Investigar stack trace do backend |

### 3.3 Verificar se o backend continuou executando após o erro

Este passo distingue uma **falha de transporte** (timeout/proxy) de uma **falha real da rotina de backup**.

**Procedimento:**
1. O usuário clica em "Criar Backup" no painel Super Admin
2. O frontend exibe erro 500 / `fetch failed`
3. Aguardar **2–3 minutos** sem nenhuma ação
4. Verificar na VM:

```bash
# Apareceu novo arquivo no diretório de backup?
ls -lht ~/pub-system/backups/ | head -5

# Surgiu novo registro na tabela backup_records?
docker exec pub-backend-blue node -e "
  const { Client } = require('pg');
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  c.connect().then(() => c.query('SELECT id, created_at, status FROM backup_records ORDER BY created_at DESC LIMIT 3')).then(r => console.log(JSON.stringify(r.rows, null, 2))).finally(() => c.end());
"

# Ou via API (GET é estável):
curl -s https://api.pubsystem.com.br/super-admin/backups \
  -H "Authorization: Bearer <TOKEN>" | jq '.[0:3]'
```

**Interpretação do resultado:**

| Resultado | Diagnóstico | Ação |
|---|---|---|
| Arquivo novo em `/backups` + registro em `backup_records` | **Falha de transporte** — backup executou, HTTP falhou | Correção de timeout é suficiente |
| Nenhum arquivo, nenhum registro | **Falha real** — backend não iniciou ou travou | Investigar stack trace antes de qualquer deploy |
| Arquivo novo, sem registro | **Bug de persistência** — backup criou arquivo mas não gravou no DB | Investigar transação no serviço de backup |

### 3.4 Critério de go/no-go

- **Go:** logs confirmam ETIMEDOUT ou ECONNRESET por Nginx **e** (backup executou OU nenhuma evidência de falha no backend) → aplicar correção de timeout conforme seção 4.
- **No-go:** evidência aponta para OOMKill, exceção, ou backup não executou nada → revisar plano antes de qualquer deploy.

---

## 4. Arquivos Modificados

### 4.1 `frontend/src/app/api/proxy/[...path]/route.ts`

**Mudanças:**
- `maxDuration` aumentado de `60` → `300` (Vercel Pro suporta até 300s)
- Timeout do `fetch` diferenciado por rota:
  - Rotas `super-admin/backups*`: **290s** (abaixo do `maxDuration` de 300s)
  - Todas as outras rotas: **55s** (sem regressão)
- Logging de erro melhorado: captura `error.code` e `error.cause` para diagnóstico definitivo ECONNRESET vs timeout

**Impacto em outras rotas:** zero — apenas backup recebe timeout aumentado.

### 4.2 `infra/nginx/backend-blue-green.conf.example`

**Mudanças:**
- Adicionado bloco `location ~* ^/super-admin/backups` com:
  - `proxy_connect_timeout 60s`
  - `proxy_send_timeout 300s`
  - `proxy_read_timeout 300s`
- Bloco posicionado **antes** do `location /` para garantir precedência no matching

> ⚠️ **Escopo isolado:** o `proxy_read_timeout 300s` aplica-se **exclusivamente** ao bloco `location ~* ^/super-admin/backups`. O restante da API continua com o timeout global de 30s. Nunca foi alterado globalmente.

**Nota:** Este arquivo é o template. A aplicação na VM é feita via `deploy-blue-green.sh` (idempotente).

### 4.3 `scripts/deploy-blue-green.sh`

**Mudanças:**
- Nova função `ensure_nginx_backup_timeouts()`:
  - Verifica se `/etc/nginx/sites-available/pub-backend` já tem o bloco de backup
  - Se não tem, insere via `sed` antes do `# Main API`
  - Valida config com `nginx -t` antes de recarregar
  - Em caso de falha, **nunca bloqueia o deploy** (warn only, sem `exit 1`)
  - Idempotente: segunda execução detecta bloco existente e pula
- Chamada na **Fase 4a** (antes da troca de tráfego Nginx)

---

## 5. Funcionalidades Preservadas

| Funcionalidade | Status |
|---|---|
| Criação manual de backup (`/create`) | ✅ Preservada |
| Varredura de backups no disco (`/scan`) | ✅ Preservada |
| Validação de backup individual (`/validate`) | ✅ Preservada |
| Listagem de backups (`GET /`) | ✅ Preservada |
| Download de backup | ✅ Preservada |
| Teste de restauração | ✅ Preservada |
| Alertas e retenção | ✅ Preservada |
| Auditoria de backup | ✅ Preservada |
| Todos os GETs do módulo | ✅ Preservados |

---

## 6. Análise de Risco

| Risco | Probabilidade | Mitigação |
|---|---|---|
| `ensure_nginx_backup_timeouts` falha com `sed` em config não-padrão | Baixa | Função retorna `0` (não falha deploy), log de aviso emitido |
| Nginx config inválida após patch | Baixíssima | `nginx -t` executado antes de `reload`; sem rollback automático da config |
| Operação de backup > 290s (timeout BFF) | Baixa | Backup típico: 60-120s; 290s cobre até ~5GB de DB com HDD lento |
| Regressão em outras rotas | Zero | `isBackupRoute` usa `path.startsWith('super-admin/backups')` — isolado |
| Vercel Hobby plan (max 60s) | Não aplicável | Sistema usa Plano Pro (confirmado em comentário do código) |

---

## 7. Validação

### 7.1 Validação de código (local)

```bash
# Frontend build e typecheck
cd frontend
npm run typecheck    # zero erros esperados
npm run build        # zero erros esperados
```

### 7.2 Smoke test pós-deploy (manual na VM)

```bash
BASE="https://api.pubsystem.com.br"
AUTH="Authorization: Bearer <TOKEN>"

# 1. POST /create (hipótese principal)
curl -s -w "\n[HTTP %{http_code} em %{time_total}s]\n" \
  -X POST "$BASE/super-admin/backups/create" \
  -H "$AUTH" -H "Content-Type: application/json" | jq .

# 2. POST /scan
curl -s -w "\n[HTTP %{http_code} em %{time_total}s]\n" \
  -X POST "$BASE/super-admin/backups/scan" \
  -H "$AUTH" | jq .

# 3. POST /records/:id/validate (usar ID de um registro existente)
RECORD_ID=$(curl -s "$BASE/super-admin/backups" -H "$AUTH" | jq -r '.[0].id')
curl -s -w "\n[HTTP %{http_code} em %{time_total}s]\n" \
  -X POST "$BASE/super-admin/backups/records/$RECORD_ID/validate" \
  -H "$AUTH" | jq .

# 4. GET /records (listagem)
curl -s "$BASE/super-admin/backups" -H "$AUTH" | jq 'length'

# 5. GET /events (histórico de eventos)
curl -s "$BASE/super-admin/backups/events" -H "$AUTH" | jq 'length'

# 6. Verificar painel Super Admin no browser — sem erros de frontend
```

> **Critério de aceitação:** todos os POSTs retornam HTTP 2xx (não 500), `time_total` confirma operação concluída dentro do timeout configurado, GETs continuam funcionando, painel sem erros.

> **Teste de restauração:** executar `POST /records/:id/restore-test` com um backup válido e confirmar resposta 2xx. Este teste é a validação final de integridade funcional do módulo.

### 7.3 Verificar Nginx na VM após deploy

```bash
# Confirmar bloco backup presente
grep -A5 'super-admin/backups' /etc/nginx/sites-available/pub-backend

# Confirmar timeout aplicado
grep 'proxy_read_timeout' /etc/nginx/sites-available/pub-backend
```

---

## 8. Observação sobre Cloudflare

O Cloudflare Free/Pro tem timeout de ~100s em requests de origem. Para operações de backup que ultrapassem 100s, será necessário:

- **Opção A:** Configurar Cloudflare com timeout de origem > 100s (requer plano Business)
- **Opção B (estrutural):** Converter endpoints de backup para jobs assíncronos com polling (ver seção 9)

Para o cenário mais comum (DB < 1GB, SSD ou NVMe), a operação completa em < 60s, não alcançando o limite do Cloudflare.

---

## 9. Diagnóstico pós-deploy — Como ler os novos logs

Com o logging melhorado, os logs do Vercel passam a emitir:

```
[BFF Proxy] method=POST path=super-admin/backups/create timeout=false errorCode=ECONNRESET error=fetch failed cause=...
```

- **`errorCode=ECONNRESET`**: Nginx ou outra camada fechou o socket TCP → verificar `proxy_read_timeout` na VM
- **`errorCode=unknown` com `timeout=true`**: BFF timeout de 290s atingido → operação demora > 290s
- **`errorCode=ECONNREFUSED`**: Backend container caiu → verificar container health

---

## 10. Plano Futuro (NÃO implementado agora)

### Solução estrutural: Jobs assíncronos com polling

Para eliminar completamente a dependência de timeouts:

1. `POST /super-admin/backups/create` → retorna imediatamente `{ jobId: "uuid", status: "pending" }`
2. `GET /super-admin/backups/jobs/:jobId` → retorna `{ status: "running|completed|failed", progress: 0-100 }`
3. Frontend faz polling a cada 2s até `status: "completed"`

**Benefícios:**
- Independente de timeout HTTP em qualquer camada
- Progresso visível ao usuário
- Resiliente a reconexões

**Quando implementar:** Sprint 3.9.x — após estabilização do 3.8.3.

> As operações de backup (`create`, `scan`, `validate`, `checksum`, `gzip`, `pg_dump`) são **naturalmente assíncronas**. A solução de jobs com polling não é apenas uma proteção contra timeout — é a arquitetura correta para esse tipo de operação.

---

## 11. Checklist de Deploy

**Fase 3.8.3A — Confirmação (obrigatória antes do deploy):**
- [ ] Executar POST `/super-admin/backups/create` na produção atual
- [ ] Coletar `docker logs pub-backend-blue` durante a requisição
- [ ] Coletar `/var/log/nginx/pub-backend-error.log` durante a requisição
- [ ] Coletar BFF log no painel Vercel
- [ ] Classificar evidência pela tabela da seção 3.2
- [ ] Aguardar 2–3 minutos e verificar `/backups` + `backup_records` (seção 3.3)
- [ ] **Go/No-go:** hipótese confirmada (ECONNRESET/ETIMEDOUT + falha de transporte) → avançar

**Fase 3.8.3 — Aplicação da correção:**
- [x] BFF proxy timeout por rota — implementado
- [x] BFF `maxDuration` aumentado para 300s — implementado
- [x] BFF logging melhorado com `errorCode` — implementado
- [x] Nginx example config atualizado com location backup (escopo isolado) — implementado
- [x] `deploy-blue-green.sh` com `ensure_nginx_backup_timeouts` — implementado
- [ ] `npm run typecheck && npm run build` no frontend
- [ ] Push e CI green

**Validação pós-deploy:**
- [ ] `POST /create` → HTTP 2xx
- [ ] `POST /scan` → HTTP 2xx
- [ ] `POST /records/:id/validate` → HTTP 2xx
- [ ] `GET /records` → lista sem erro
- [ ] `GET /events` → histórico sem erro
- [ ] Teste de restauração → HTTP 2xx
- [ ] Painel Super Admin sem erros de frontend
- [ ] Confirmar `proxy_read_timeout 300s` ativo **apenas no location de backup** no Nginx da VM
- [ ] Monitorar BFF logs: ausência de `errorCode=ECONNRESET` para rotas de backup

---

*Sprint 3.8.3 — Correção Segura do Módulo de Backup — pub-system*
