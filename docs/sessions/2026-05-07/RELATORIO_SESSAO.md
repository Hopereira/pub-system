# Relatório de Sessão — 2026-05-07

## Objetivo / Situação Inicial

**Problema crítico de isolamento de sessão multi-aba:**

1. Admin loga em uma aba → funciona normalmente
2. No mesmo navegador, abre nova aba e loga como cozinheiro (funcionário)
3. A aba do admin começa a receber **403 "Permissão insuficiente"** em `GET /funcionarios`

**Logs evidenciando:**
```
Admin:  GET /funcionarios → 403 "Acesso negado - Permissão insuficiente"
Cozinheiro: Sessão restaurada do sessionStorage (aba) → funciona normalmente
```

O erro 403 (não 401) indica que a requisição do admin está sendo **autenticada como cozinheiro** (que não tem permissão para `/funcionarios`), não como admin.

---

## Diagnóstico

### Root Cause Analysis

O problema é uma **regressão na arquitetura de autenticação** em 3 camadas:

| Camada | Comportamento Errado | Impacto |
|--------|---------------------|---------|
| Frontend (`api.ts`) | Depende apenas do cookie httpOnly `access_token` — **NÃO envia header Authorization** | Cookie é compartilhado entre abas |
| BFF Proxy (`route.ts`) | Extrai token do cookie e sobrescreve qualquer header Authorization | Ignora sessionStorage isolado |
| Backend (`jwt.strategy.ts`) | Prioriza cookie sobre Bearer header | Autentica como último usuário logado |

### Fluxo de Falha

```
[Admin Aba 1]                    [Cozinheiro Aba 2]                    [Backend]
    |                                   |                                   |
    |─── Login ───▶                   |                                   |
    |   Cookie = admin_token          |                                   |
    |   sessionStorage[aba1] = admin  |                                   |
    |                                   |                                   |
    |◄── Funciona ───                  |                                   |
    |                                   |                                   |
    |                            ─── Login ───▶                         |
    |                              Cookie = cozinheiro_token (SOBRESCREVE!)
    |                              sessionStorage[aba2] = cozinheiro        |
    |                                   |◄── Funciona ───                  |
    |                                   |                                   |
    |─── GET /funcionarios ───▶       |                                   |
    |   (envia cookie=cozinheiro!)      |                                   |
    |◄─────────────────────────────────────── 403 Permissão insuficiente  |
```

### Por que aconteceu

O comentário no `api.ts` linha 92-93 revela a intenção original (que estava errada):
```typescript
// SECURITY: O access_token é enviado automaticamente como httpOnly cookie
// via withCredentials:true — NÃO lemos mais do sessionStorage.
```

Isso quebra a invariante crítica documentada na `regra-de-ouro.md`:
> **O `access_token` DEVE ser mantido no `sessionStorage['access_token']` em paralelo com o estado React.**
> 
> **Por quê:** o `refresh_token` httpOnly cookie é compartilhado entre todas as abas do mesmo subdomínio.

---

## Correções Aplicadas

### 1. Frontend — `api.ts` (Request Interceptor)

**Antes:**
```typescript
// SECURITY: O access_token é enviado automaticamente como httpOnly cookie
// via withCredentials:true — NÃO lemos mais do sessionStorage.
```

**Depois:**
```typescript
// SECURITY: Token do sessionStorage (isolado por aba) tem prioridade sobre cookie.
// O cookie httpOnly é compartilhado entre abas — se usarmos apenas ele,
// o último login (ex: cozinheiro) sobrescreve a sessão do admin em outra aba.
const accessToken = sessionStorage.getItem('access_token');
if (accessToken) {
  config.headers['Authorization'] = `Bearer ${accessToken}`;
}
```

### 2. BFF Proxy — `[...path]/route.ts`

**Antes:**
```typescript
// Extract access_token from httpOnly cookie and forward as Bearer
// This ensures the backend can authenticate even if cookie-parser fails
const accessToken = cookie...;
if (accessToken) {
  headers['Authorization'] = `Bearer ${accessToken}`;
}
```

**Depois:**
```typescript
// SECURITY: Só extrai token do cookie se o frontend NÃO enviou Authorization.
// O frontend envia Authorization header com token do sessionStorage (isolado por aba).
// Se sobrescrevermos com o cookie, quebramos o isolamento multi-sessão —
// o cookie é compartilhado entre abas, então o último login vence.
const existingAuth = request.headers.get('authorization');
if (!existingAuth) {
  // Extract access_token from httpOnly cookie and forward as Bearer
  const accessToken = cookie...;
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
}
```

### 3. Backend — `jwt.strategy.ts`

**Antes:**
```typescript
// Prioridade: Cookie > Bearer (cookie é mais seguro, Bearer mantém compatibilidade)
function extractJwtFromCookieOrBearer(req: Request): string | null {
  const cookieToken = req?.cookies?.['access_token'];
  if (cookieToken) return cookieToken;
  return ExtractJwt.fromAuthHeaderAsBearerToken()(req);
}
```

**Depois:**
```typescript
// Prioridade: Bearer > Cookie
// Bearer header = identidade desta aba | Cookie = identidade do último login global.
function extractJwtFromBearerOrCookie(req: Request): string | null {
  const bearerToken = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
  if (bearerToken) return bearerToken;
  return req?.cookies?.['access_token'] || null;
}
```

---

## Arquivos Modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `frontend/src/services/api.ts` | fix | Enviar `Authorization` header com token do `sessionStorage` (isolado por aba) |
| `frontend/src/app/api/proxy/[...path]/route.ts` | fix | Priorizar header `Authorization` do frontend sobre cookie compartilhado |
| `backend/src/auth/strategies/jwt.strategy.ts` | fix | Priorizar Bearer header sobre cookie (Bearer = sessionStorage isolado) |

---

## Testes Realizados

| Teste | Resultado |
|-------|-----------|
| CI/CD — build backend | ⏳ Pendente |
| CI/CD — build frontend | ⏳ Pendente |
| Manual — login admin + login cozinheiro (mesmo navegador) | ⏳ Pendente em produção |

---

## Regras Atualizadas (regra-de-ouro.md)

Adicionar nova seção:

```markdown
## 🚨 Invariante Crítica — Isolamento Multi-Aba (adicionado 2026-05-07)

### O Problema
O cookie httpOnly `access_token` é **compartilhado entre todas as abas** do mesmo domínio.
Se o sistema depender apenas do cookie para autenticação, o último login sobrescreve
a identidade de todas as abas anteriores.

### A Solução (3 camadas)

| Camada | Implementação |
|--------|--------------|
| Frontend | `sessionStorage['access_token']` + enviar como `Authorization: Bearer` header |
| BFF Proxy | Verificar header `Authorization` primeiro — só usar cookie como fallback |
| Backend | Priorizar Bearer header sobre cookie (`jwtFromRequest` order) |

### O que NUNCA fazer
- ❌ Depender apenas de `withCredentials: true` (cookie compartilhado)
- ❌ Sobrescrever header `Authorization` do frontend no BFF proxy
- ❌ Priorizar cookie sobre Bearer no backend

### Checklist de Code Review
- [ ] `api.ts` envia `Authorization` header?
- [ ] `sessionStorage['access_token']` é lido no request interceptor?
- [ ] BFF proxy respeita header `Authorization` existente?
- [ ] Backend `jwt.strategy` prioriza Bearer sobre cookie?
```

---

## Risco Residual

- ⚠️ WebSocket: O handshake do Socket.IO também usa cookie — precisa verificar se o `SocketContext` está enviando token corretamente
- ⚠️ SSR: Requisições server-side não têm sessionStorage — elas devem continuar usando cookie (são únicas por request)
- ⚠️ Mobile/App: Se houver app nativo, precisa garantir que envia Bearer header

---

## Commits

| Hash | Mensagem |
|------|----------|
| `TBD` | `fix(P0): corrigir isolamento multi-aba — sessionStorage tem prioridade sobre cookie` |
