# Troubleshooting — Pub System

**Última atualização:** 2026-05-24  
**Fonte da verdade:** `docs/troubleshooting/`, experiência de desenvolvimento  
**Status:** Ativo

---

## Docker e Infraestrutura

### Backend não inicia — "Connection refused" ao banco
**Sintoma:** `Error: connect ECONNREFUSED 127.0.0.1:5432`  
**Causa:** Container `db` ainda não está healthy.  
**Solução (desenvolvimento):**
```bash
docker compose ps          # Verificar status
docker compose logs db     # Ver logs do PostgreSQL
docker compose restart db  # Reiniciar se necessário
```
Aguarde até `db` mostrar `(healthy)`.

### Backend não inicia — "EAI_AGAIN postgres" (produção)
**Sintoma:** `Error: getaddrinfo EAI_AGAIN postgres` nos logs do backend  
**Causa:** Container `pub-backend` está numa rede Docker diferente do `pub-postgres`.  
Isso acontece quando o backend é recriado com `--no-deps` e os containers ficam em redes distintas.  
**Diagnóstico:**
```bash
docker network inspect pub-network 2>&1 | grep -A2 'Name'
# Se pub-postgres não aparecer → está na rede errada
```
**Solução:**
```bash
docker network connect pub-network pub-postgres
docker restart pub-backend
```
Ver detalhes completos em `docs/sessions/2026-04-04/DOCKER_REDE_DIAGNOSTICO.md`.

### Backend não conecta ao Redis
**Sintoma:** `Error: connect ECONNREFUSED redis:6379`  
**Causa:** Container `redis` não está rodando ou não está healthy.  
**Solução:**
```bash
docker compose ps
docker compose restart redis
```

### Erro de memória no frontend
**Sintoma:** `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory`  
**Causa:** Next.js 16 com Turbopack consome muita memória.  
**Solução:** Já configurado no `docker-compose.yml`:
```yaml
environment:
  - NODE_OPTIONS=--max-old-space-size=2048
deploy:
  resources:
    limits:
      memory: 2.5G
```
Se persistir, aumentar o limite de memória do Docker Desktop.

### Porta já em uso
**Sintoma:** `Error: listen EADDRINUSE :::3000`  
**Solução:**
```bash
docker compose down        # Parar todos containers
# Ou encontrar e matar o processo
netstat -ano | findstr :3000   # Windows
lsof -i :3000                  # Linux/Mac
```

### Volumes corrompidos / banco inconsistente
**Sintoma:** Erros de migration ou dados inconsistentes.  
**Solução:** Reset completo:
```bash
docker compose down -v     # Remove volumes (APAGA TODOS OS DADOS)
docker compose up -d       # Recria tudo do zero
```

---

## Autenticação

### Token expirado / 401 Unauthorized
**Sintoma:** Requisições retornam 401 após algum tempo.  
**Causa:** Access token expirou.  
**Solução:** O frontend deve usar o refresh token automaticamente via `POST /auth/refresh`. Se o refresh token também expirou, redirecionar para login.

### Swagger não aparece
**Sintoma:** `http://localhost:3000/api` retorna 404.  
**Causa:** Swagger é desabilitado quando `NODE_ENV=production`.  
**Solução:** Usar apenas em desenvolvimento. Em produção, consultar [API.md](./API.md).

### "JWT_SECRET must be at least 32 characters"
**Sintoma:** Backend não inicia com erro de validação Joi.  
**Causa:** `JWT_SECRET` no `.env` tem menos de 32 caracteres.  
**Solução:** Gerar segredo forte:
```bash
openssl rand -base64 32
```

---

## Banco de Dados

### Migration falha
**Sintoma:** `Error during migration run`  
**Causa:** Schema do banco diverge do esperado pela migration.  
**Solução:**
```bash
# Ver status das migrations
docker compose exec backend npm run typeorm:migration:show

## Schema changes are forward-only; use a reviewed corrective migration.
# Keep the current schema and prepare a reviewed forward correction.

# Executar novamente
docker compose exec backend npm run migration:run
```

### TypeORM "relation not found"
**Sintoma:** `QueryFailedError: relation "xxx" does not exist`  
**Causa:** Migration não foi executada ou tabela não existe.  
**Solução:** Executar migrations:
```bash
docker compose exec backend npm run migration:run
```

### PostgreSQL integer overflow com CPF
**Sintoma:** `Error: integer out of range` ao salvar CPF.  
**Causa:** CPF armazenado como integer em vez de string.  
**Solução:** CPF deve ser armazenado como `varchar` sem formatação. Verificar DTO e entity.

---

## Frontend

### CORS error
**Sintoma:** `Access to XMLHttpRequest blocked by CORS policy`  
**Causa:** URL do frontend não está na lista de origens permitidas do backend.  
**Solução:** Verificar `FRONTEND_URL` no `.env` e a configuração CORS em `backend/src/main.ts`.

### "Failed to fetch" / Network Error
**Sintoma:** Requisições falham sem resposta.  
**Causa:** Backend não está rodando ou `NEXT_PUBLIC_API_URL` está errado.  
**Solução:**
1. Verificar se backend está rodando: `curl http://localhost:3000/health`
2. Verificar `NEXT_PUBLIC_API_URL` no `.env`
3. Se usando Docker, verificar que `API_URL_SERVER=http://backend:3000` para SSR

### Página em branco / hydration error
**Sintoma:** Página carrega em branco ou erro de hydration no console.  
**Causa:** Divergência entre SSR e client-side rendering.  
**Solução:** Verificar se componentes que usam `window` ou `localStorage` estão protegidos com `useEffect` ou `typeof window !== 'undefined'`.

### WebSocket não conecta
**Sintoma:** Notificações em tempo real não funcionam.  
**Causa:** WebSocket não consegue conectar ao backend.  
**Solução:**
1. Verificar que `NEXT_PUBLIC_API_URL` aponta para o backend correto
2. Em produção, verificar que Nginx tem headers de WebSocket:
   ```nginx
   proxy_set_header Upgrade $http_upgrade;
   proxy_set_header Connection 'upgrade';
   ```
3. Verificar CORS no gateway WebSocket

---

## Multi-Tenancy

### "Tenant not found" / 403 em todas rotas
**Sintoma:** Após login, todas requisições retornam 403 ou "tenant not found".  
**Causa:** TenantGuard não consegue resolver o tenant do usuário.  
**Solução:**
1. Verificar que o usuário tem `tenantId` no JWT (campo correto — não `empresaId` que é legado)
2. Usar endpoint de debug: `GET /ambientes/debug/tenant-info`
3. Verificar que o tenant está com status ATIVO

### Dados de outro tenant aparecendo
**Sintoma:** Usuário vê dados que não são do seu estabelecimento.  
**Causa:** TenantInterceptor não está filtrando corretamente.  
**Solução:** Verificar que a entidade tem coluna `tenantId` e que o repository usa o filtro de tenant.

### Subdomínio não funciona
**Sintoma:** `casarao-pub.pubsystem.com.br` não carrega.  
**Causa:** DNS não configurado ou middleware não reescrevendo.  
**Solução:**
1. Verificar registro DNS no Cloudflare
2. Verificar middleware em `frontend/src/middleware.ts`
3. Verificar que o slug existe: `GET /registro/tenant/casarao-pub`

---

## Upload de Imagens

### Upload falha silenciosamente
**Sintoma:** Imagem não aparece após upload, sem erro visível.  
**Causa:** GCS não configurado ou credenciais inválidas.  
**Solução:**
1. Verificar `GCS_BUCKET_NAME` e `GOOGLE_APPLICATION_CREDENTIALS` no `.env`
2. Verificar que `gcs-credentials.json` existe e é válido
3. Verificar permissões do bucket no GCS Console

### "File too large"
**Sintoma:** `413 Payload Too Large` ou erro de validação.  
**Causa:** Arquivo excede o limite.  
**Solução:** Limites configurados:
- Imagens de produto/evento: 10 MB
- Fotos de funcionário: 5 MB
- Body JSON global: 10 MB (`main.ts:77`)

---

## Produção

### Backend não responde em produção
**Sintoma:** `https://api.pubsystem.com.br` timeout.  
**Checklist:**
1. VM está rodando? `ssh` na Oracle VM
2. Container Docker ativo? `docker ps` ou `docker compose -f docker-compose.micro.yml ps`
3. Nginx rodando? `sudo systemctl status nginx`
4. Porta 80 aberta? Verificar Security List da Oracle Cloud e iptables
5. Cloudflare proxy ativo? Verificar nuvem laranja no DNS

### SSL error em produção
**Sintoma:** `ERR_SSL_PROTOCOL_ERROR`  
**Causa:** Cloudflare SSL configurado como "Full" mas servidor não tem certificado.  
**Solução:** Usar modo **Flexível** no Cloudflare (SSL/TLS → Overview → Flexible).

### PostgreSQL connection timeout
**Sintoma:** `Error: Connection terminated unexpectedly`  
**Causa:** Container `pub-postgres` parado ou sem memória.  
**Solução:** `docker ps` para verificar status. Reiniciar apenas o backend sem tocar no postgres:
```bash
cd ~/pub-system
docker compose -f docker-compose.micro.yml up -d --no-deps --force-recreate backend
```

### POST /pontos-entrega retorna 500 — "empresa_id violates not-null constraint"
**Sintoma:** `POST /pontos-entrega` retorna 500; log mostra `null value in column "empresa_id" ... violates not-null constraint`  
**Causa:** Coluna legado `empresa_id` em `pontos_entrega` foi criada com `NOT NULL` numa versão antiga do banco, antes da migração para multi-tenant. A entity define `nullable: true` mas a migration nunca foi aplicada.  
**Diagnóstico:**
```bash
docker exec pub-postgres psql -U pubuser -d pubsystem -c '\d pontos_entrega'
# Se empresa_id aparecer com "not null" → constraint não foi removida
```
**Solução (banco de produção já corrigido em 2026-04-05):**
```bash
docker exec pub-postgres psql -U pubuser -d pubsystem -c \
  'ALTER TABLE pontos_entrega ALTER COLUMN empresa_id DROP NOT NULL'
```
Se regredir (ex: novo ambiente), rodar as migrations:
```bash
docker compose -f docker-compose.micro.yml exec backend npm run typeorm:migration:run
```
Ver `docs/sessions/2026-04-05/RELATORIO_SESSAO.md` para diagnóstico completo.

### POST /comandas retorna 400 — "Tenant não identificado" em evento sem PaginaEvento

**Sintoma:** Página `/entrada/{eventoId}` retorna `POST /comandas → 400` ao preencher o formulário. Log do backend: `Tenant não identificado. Impossível criar comanda.`

**Causa:** O evento não tem uma `PaginaEvento` vinculada. O frontend cria um objeto virtual com `id: ''` que é convertido para `paginaEventoId: undefined`. O backend tem fallback via `paginaEventoId` (fix 2026-04-08) mas não tinha fallback via `eventoId`.

**Fix (aplicado em 2026-04-11):** `comanda.service.ts` agora tem fallback secundário:
```typescript
if (!tenantId && eventoId) {
  const eventoRaw = await this.eventoRepository.rawRepository.findOne({
    where: { id: eventoId }, select: ['tenantId'],
  });
  if (eventoRaw?.tenantId) tenantId = eventoRaw.tenantId;
}
```
Se regredir: verificar se o fallback de `eventoId` está presente no `comanda.service.ts` (linhas ~146-156).  
Ver `docs/sessions/2026-04-11/11-04-2026RELATORIO.md` Bug #5.

---

---

## Módulo Garçom

### GARCOM recebe 403 ao buscar pontos de entrega ativos

**Sintoma:** `GET /pontos-entrega/ativos` → 403 para usuário com cargo GARCOM.  
**Causa:** `PontoEntregaController` tem `@RequireFeature(Feature.PONTOS_ENTREGA)` no nível do controller. Plano FREE não inclui `PONTOS_ENTREGA`.  
**Solução (frontend):** usar `getPontosEntregaAtivosPublic` (chama `/pontos-entrega/publicos/ativos`, rota `@Public`) em vez de `getPontosEntregaAtivos` (chama `/pontos-entrega/ativos`, bloqueado pelo `FeatureGuard`).  
**Regra:** O frontend do garçom **nunca** deve chamar endpoints protegidos por `@RequireFeature` para dados que são necessários na operação básica. Usar sempre a rota pública equivalente com `X-Tenant-ID` no header.

### GET /clientes/buscar retorna 403

**Sintoma:** Busca de clientes no `novo-pedido` do garçom retorna 403 mesmo sendo rota `@Public()`.  
**Causa:** `ClienteService.buscar()` usava `this.clienteRepository.createQueryBuilder()` que em `BaseTenantRepository` chama `getTenantId()` → lança `ForbiddenException` quando não há tenant (rota pública, JWT não populado).  
**Solução (backend):** `cliente.service.ts` método `buscar()` deve usar `this.clienteRepository.rawRepository.createQueryBuilder()` e `rawRepository.findOne()`. Clientes são globais por design (CPF único no sistema).  
**Diagnóstico:** Se a rota é `@Public()` e retorna 403, verificar se o service usa `BaseTenantRepository` diretamente. Trocar para `rawRepository`.

### Mapa Visual do garçom mostra "Ambiente não encontrado"

**Sintoma:** Garçom vê tela de erro no mapa visual mesmo com ambientes cadastrados.  
**Causa:** `user.ambienteId` é `nullable: true` na entidade `Funcionario`. Garçons cadastrados sem ambiente associado têm `ambienteId = undefined` no JWT.  
**Solução (frontend):** `garcom/mapa-visual/page.tsx` usa `useEffect` que chama `getAmbientes()` como fallback e seleciona o primeiro ambiente de tipo `ATENDIMENTO`.  
**Solução definitiva:** Ao criar um funcionário GARCOM, sempre associar um `ambienteId` de atendimento no cadastro.

### TypeError: A.filter is not a function na página QR Code Comanda

**Sintoma:** Página `/garcom/qrcode-comanda` quebra com `TypeError: A.filter is not a function`.  
**Causa:** A API pode retornar um objeto paginado `{ data: [...], total: N }` ou `null` em vez de array puro. `setComandas(data)` armazena um objeto, e `comandas.filter(...)` falha.  
**Solução:** `setComandas(Array.isArray(data) ? data : (data?.data ?? []))`.  
**Regra:** sempre usar guard defensivo ao chamar `setState` com dados de API — nunca assumir que a resposta é sempre o tipo esperado.

### Links do garçom redirecionam para 404

**Sintoma:** Cards "Mapa Visual" e "Gestão de Pedidos" na área do garçom levam a páginas inexistentes.  
**Causa:** Rotas `/dashboard/mapa/visualizar` e `/dashboard/gestaopedidos` não existem no sistema.  
**Rotas corretas do garçom:**
- Área principal → `/garcom`
- Mapa Visual → `/garcom/mapa-visual`
- Novo Pedido → `/garcom/novo-pedido`
- Pedidos Prontos → `/dashboard/operacional/pedidos-prontos`
- QR Code → `/garcom/qrcode-comanda`

---

## Upload de Produto / Imagem

### Upload falha com erro 413 (Payload Too Large)

**Sintoma:** Upload de imagem de produto falha com `413 Payload Too Large`.  
**Causa provável:** Imagem acima de 5MB ou Nginx sem `client_max_body_size 10M`.  
**Correção:**
- Frontend valida 5MB antes do envio — verifique a validação em `ProdutoFormDialog.tsx`.
- Nginx deve estar com `client_max_body_size 10M` em `nginx/nginx.conf`.
- Após alterar o Nginx, recarregar: `docker exec pub-nginx nginx -s reload`.
- Erro 413 é reportado automaticamente ao Super Admin via `ClientErrorsService.maybeUpload413Alert()`.
- 3 ou mais erros 413 em 30 minutos criam um incidente de alta severidade automaticamente.

---

## Sessão e Autenticação

### Login em loop / sessão expirada imediatamente após login

**Sintoma:** Após login bem-sucedido, o usuário é redirecionado de volta para a tela de login.

**Diagnóstico:**
1. Verificar se `sessionStorage['access_token']` está sendo sobrescrito por outra aba.
2. Verificar cookies: o `refresh_token` deve estar presente e válido (`path=/auth`, `SameSite=Lax`).
3. Verificar se o domínio do cookie bate com o domínio usado pela aba (`localhost` vs `127.0.0.1`).
4. Verificar `X-Tenant-ID` header em todas as requisições autenticadas.
5. Se o problema for em produção, verificar se `Secure` no cookie está ativo e o ambiente é HTTPS.

---

### Funcionário operacional perde acesso após 8h de turno

**Sintoma:** GARCOM ou COZINHEIRO não consegue mais acessar após 8 horas de turno, mas não foi deslogado explicitamente.

**Causa:** O turno ativo foi encerrado automaticamente pelo `EmployeeSessionGuard` após 8h de check-in (`checkOut` gravado, `ativo=false`). Isso é o comportamento correto — **não é logout global**, apenas encerramento do turno de trabalho.

**Solução:** O funcionário deve fazer um novo check-in (`POST /turnos/check-in`). O login continua válido.

**Se o problema for persistente:** Verificar na base de dados se há turnos ativos antigós (mais de 8h) para o funcionário que possam estar bloqueando as requisições.

---

### Diagnóstico de login sem debug endpoint

O endpoint `GET /auth/debug-login` foi removido do código ativo (Fase A — 2026-05-24).

Para investigar problemas de login:
1. Verificar logs mascarados do backend: `docker logs pub-backend --tail=100 | grep -i login`
2. Verificar Sentry para erros 5xx no módulo auth
3. Verificar status do tenant: `SELECT status, lifecycle_type FROM tenants WHERE slug = '...'`
4. Verificar status do funcionário: `SELECT status, cargo FROM funcionarios WHERE email = '...'`
5. Verificar cookies/refresh no navegador (DevTools → Application → Cookies)
6. Verificar `sessionStorage['access_token']` no DevTools → Application → Session Storage
7. Verificar header `x-tenant-id` ou `x-tenant-slug` nas requisições
8. **Nunca reativar endpoint público de debug** — usar ferramentas administrativas protegidas.

---

## WebSocket

### WebSocket não conecta ou cai após reconexão

**Sintoma:** Notificações em tempo real param de funcionar; console mostra `transport close` ou `connect_error`.

**Diagnóstico:**
1. Verificar se Nginx tem os headers corretos para upgrade de WebSocket:
   ```nginx
   proxy_set_header Upgrade $http_upgrade;
   proxy_set_header Connection "upgrade";
   ```
2. Verificar se o endpoint `/socket.io/` está proxied pelo Nginx.
3. Verificar logs do backend: `docker logs pub-backend 2>&1 | grep -i socket`.
4. Em multi-node, verificar se `SOCKET_IO_REDIS_ENABLED=true` e o Redis está acessível.

---

## Horário e Timezone

### Horário incorreto nas telas Super Admin

**Sintoma:** Datas em telas de auditoria, erros, notificações ou incidentes aparecem com fuso horário errado (UTC em vez de Brasil).

**Causa:** As telas Super Admin devem usar o helper `formatDateTimeBR()` de `frontend/src/lib/date-br.ts` que aplica `America/Sao_Paulo` via `Intl.DateTimeFormat`.

**Solução:** Verificar se o componente usa `formatDateTimeBR(dateString)` em vez de `new Date(...).toLocaleString()`.

---

### Backend conecta mas banco parece vazio ("relation X does not exist")
**Sintoma:** `QueryFailedError: relation "ambientes" does not exist` nos logs  
**Causa:** Container postgres foi recriado apontando para volume errado (`pub_postgres_data` vazio).  
Os dados reais de produção estão em `infra_postgres_data`.  
**Diagnóstico:**
```bash
docker exec pub-postgres psql -U pubuser -d pubsystem -c '\dt'
# Se retornar "Did not find any relations" → volume errado
```
**Solução:**
```bash
docker stop pub-postgres && docker rm pub-postgres
docker run -d --name pub-postgres \
  --network pub-network --network-alias postgres \
  -e POSTGRES_USER=pubuser -e POSTGRES_PASSWORD=<senha> -e POSTGRES_DB=pubsystem \
  -v infra_postgres_data:/var/lib/postgresql/data \
  -p 5432:5432 --restart unless-stopped \
  postgres:17-alpine
```
