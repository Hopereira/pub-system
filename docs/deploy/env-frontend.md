# Configuração de Variáveis de Ambiente - Frontend

## Visão Geral

O frontend do Pub System utiliza variáveis de ambiente para configurar a comunicação com o backend, garantindo que **nenhum IP ou URL esteja hardcoded** no código.

## Variáveis Obrigatórias

### `NEXT_PUBLIC_API_URL`
- **Descrição**: URL pública do backend para conexão WebSocket e requisições diretas
- **Formato**: `https://api.pubsystem.com.br`
- **Fallback**: `http://localhost:3000` (apenas para desenvolvimento local)

**⚠️ IMPORTANTE**: Esta variável é exposta ao browser (prefixo `NEXT_PUBLIC_`). Nunca coloque secrets aqui.

### `API_URL_SERVER` (Server-side only)
- **Descrição**: URL do backend para Server Components (SSR)
- **Formato**: `https://api.pubsystem.com.br` ou `http://backend:3000` (Docker interno)
- **Fallback**: `http://localhost:3000` (apenas para desenvolvimento local)

**🔒 Segurança**: Esta variável NÃO é exposta ao browser. Use para chamadas de API em Server Components.

## Configuração por Ambiente

### Produção (Vercel)

```bash
NEXT_PUBLIC_API_URL=https://api.pubsystem.com.br
API_URL_SERVER=https://api.pubsystem.com.br
```

Configure no dashboard da Vercel:
1. Project Settings → Environment Variables
2. Adicione ambas as variáveis
3. Selecione os environments: Production, Preview (opcional)

### Staging

```bash
NEXT_PUBLIC_API_URL=https://api-staging.pubsystem.com.br
API_URL_SERVER=https://api-staging.pubsystem.com.br
```

### Desenvolvimento Local

```bash
# .env.local (não commitar)
NEXT_PUBLIC_API_URL=http://localhost:3000
API_URL_SERVER=http://localhost:3000
```

Ou use o padrão (fallback automático para localhost:3000):
```bash
# Não precisa configurar nada - fallback seguro ativo
```

## Arquitetura de Comunicação

### Browser → Backend
- **Caminho**: `/api/proxy` (BFF - Backend for Frontend)
- **Vantagens**: Same-origin, evita CORS, cookies automáticos
- **Config**: `API_URL_SERVER` (via `src/lib/bff-config.ts`)

### WebSocket (Browser → Backend)
- **Caminho**: `NEXT_PUBLIC_API_URL` direto
- **Exemplo**: `wss://api.pubsystem.com.br/socket.io`
- **Fallback**: `ws://localhost:3000` (dev only)

### Server Components → Backend
- **Caminho**: `API_URL_SERVER`
- **Exemplo**: `https://api.pubsystem.com.br`
- **Fallback**: `http://localhost:3000` (dev only)

## ❌ NUNCA FAÇA

1. **NUNCA** hardcode IPs de produção:
   ```typescript
   // ❌ ERRADO
   return 'http://134.65.248.235:3000';
   ```

2. **NUNCA** commitar arquivos `.env.local` com valores reais

3. **NUNCA** use `http` em produção (sempre `https`)

## ✅ SEMPRE FAÇA

1. **SEMPRE** use variáveis de ambiente:
   ```typescript
   // ✅ CERTO
   const url = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
   ```

2. **SEMPRE** mantenha fallbacks seguros apenas para desenvolvimento

3. **SEMPRE** verifique builds após alterar variáveis:
   ```bash
   npm run build
   ```

## Validação

### Verificar se não há IPs hardcoded

```bash
# Na raiz do projeto
grep -r "134\.65\.248\.235" frontend/src/ || echo "✅ Nenhum IP hardcoded encontrado"
grep -r "localhost:3000" frontend/src/ | grep -v "process.env" || echo "✅ Todos usam variável de ambiente"
```

### Testar build local

```bash
cd frontend
npm run build
```

Se o build falhar com "API URL not defined", verifique se as variáveis estão configuradas.

## Troubleshooting

### Erro: "Cannot connect to backend"
- Verifique `NEXT_PUBLIC_API_URL` no Vercel dashboard
- Confirme que o backend está acessível na URL configurada
- Verifique firewall/regras de CORS no backend

### Erro: "WebSocket connection failed"
- WebSocket usa a mesma `NEXT_PUBLIC_API_URL`
- Verifique se a URL suporta WebSocket (wss://)
- Confirme que o backend tem Socket.IO configurado

### Build falha no Vercel
- Adicione `NEXT_PUBLIC_API_URL` nas environment variables
- `API_URL_SERVER` só é necessária para SSR
- O fallback `localhost:3000` NÃO funciona em produção

## Arquivos Afetados

### Consomem `API_URL_SERVER` (server-side BFF — via `src/lib/bff-config.ts`)

- `frontend/src/lib/bff-config.ts` — **fonte única de verdade** para URL backend nas BFF
- `frontend/src/app/api/proxy/[...path]/route.ts` — proxy genérico
- `frontend/src/app/api/auth/login/route.ts` — BFF login
- `frontend/src/app/api/auth/logout/route.ts` — BFF logout
- `frontend/src/app/api/auth/refresh/route.ts` — BFF refresh token
- `frontend/src/app/api/health/route.ts` — health check
- `frontend/src/services/api.ts` — SSR direto

### Consomem `NEXT_PUBLIC_API_URL` (client-side)

- `frontend/src/context/SocketContext.tsx` — WebSocket
- `frontend/src/hooks/useGarcomNotification.ts` — WebSocket
- `frontend/src/hooks/useComandaSubscription.ts` — WebSocket
- `frontend/src/hooks/useAdminComandaSubscription.ts` — WebSocket
- `frontend/src/lib/socket.ts` — WebSocket
- `frontend/src/context/CaixaContext.tsx` — WebSocket
- `frontend/src/app/(public)/primeiro-acesso/page.tsx` — API
- `frontend/src/app/(public)/definir-senha/page.tsx` — API

## Histórico de Alterações

- **2026-05-09** (Fase 1): Removido IP `134.65.248.235` de `api.ts` + documentação criada
- **2026-05-09** (Fase 1 — completa): Removido IP `134.65.248.235` de **5 rotas BFF**; criado `src/lib/bff-config.ts` como fonte única da URL backend para BFF; criado `frontend/env.local.example`

---

**⚠️ ATENÇÃO**: Esta configuração é crítica para segurança. Nunca expanda IPs reais no código.
