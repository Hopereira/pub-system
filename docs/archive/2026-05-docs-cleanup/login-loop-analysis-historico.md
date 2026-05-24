> ⚠️ **Documento histórico — arquivado em 2026-05-24.**  
> Análise do loop de login diagnosticado em 2026-04-25. Bug resolvido. Preservado para rastreabilidade.  
> Ver [`docs/current/TROUBLESHOOTING.md`](../current/TROUBLESHOOTING.md) para troubleshooting atual.

# Análise: Loop no Login - Local vs Remoto

**Data:** 2026-04-25  
**Local:** `dd58ab4` (funcionando)  
**Remoto:** `e87e571` (causa loop no login)  
**Divergência:** 9 commits à frente, 106 arquivos alterados, +723/-10065 linhas

---

## Sumário Executivo

O repositório remoto tem uma refatoração massiva que **removeu o BFF proxy** e alterou significativamente o fluxo de login. As mudanças mais críticas que podem causar loop:

1. **Remoção do BFF proxy** (`/api/auth/login` e `/api/auth/refresh`)
2. **Mudança de `fetch` → `axios`** no login
3. **Middleware simplificado** (sem verificação JWT real)
4. **AuthContext alterado** (sessionStorage vs memória)
5. **CORS reordenado** no `main.ts`

---

## Informações de Login - VERSÃO LOCAL (FUNCIONANDO)

### Frontend - authService.ts (LOCAL)

```typescript
// Usa axios com withCredentials (envia cookies httpOnly automaticamente)
export const login = async (email: string, senha: string, explicitTenantSlug?: string) => {
  const tenantSlug = explicitTenantSlug || extractTenantSlug();
  
  const response = await publicApi.post('/auth/login', {
    email,
    senha,
  }, { 
    withCredentials: true,  // ← CRÍTICO: envia cookies httpOnly
    headers: tenantSlug ? {
      'x-tenant-slug': tenantSlug,
    } : {},
  });

  return response.data;
};

export const refreshToken = async () => {
  const response = await publicApi.post('/auth/refresh', {}, { withCredentials: true });
  return response.data;
};
```

**URL de login:** `POST https://api.pubsystem.com.br/auth/login` (via axios com withCredentials)

### Frontend - AuthContext.tsx (LOCAL)

```typescript
// Token armazenado em sessionStorage + cookie authSession para middleware
sessionStorage.setItem('authToken', access_token);
document.cookie = 'authSession=1; path=/; SameSite=Lax';

// Logout usa token obrigatório
export const logoutApi = async (accessToken: string): Promise<void> => {
  await publicApi.post('/auth/logout', {}, {
    withCredentials: true,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
};
```

### Frontend - middleware.ts (LOCAL)

```typescript
// Verificação básica de cookie authSession (sem validação JWT real)
if (url.pathname.startsWith('/dashboard')) {
  const authSession = request.cookies.get('authSession');
  if (!authSession) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
}
```

### Backend - auth.controller.ts (LOCAL)

**Endpoint:** `POST /auth/login`  
**Headers esperados:**
- `Content-Type: application/json`
- `x-tenant-slug: <slug>` (opcional, para multi-tenant)
- Cookies: `refresh_token` (httpOnly) é enviado automaticamente via `withCredentials`

**Response:**
```typescript
{
  access_token: string,
  refresh_token: string (setado como httpOnly cookie),
  user: {
    id: string,
    email: string,
    cargo: 'ADMIN' | 'GERENTE' | 'GARCOM' | 'CAIXA' | 'COZINHEIRO' | 'SUPER_ADMIN',
    tenantId: string | null,
    ambienteId: string
  }
}
```

---

## Mudanças no Remoto (CAUSA DO LOOP)

### 1. authService.ts - Remoção do BFF Proxy

**Remoto usa:**
```typescript
// Usa fetch para BFF proxy local
const response = await fetch('/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-tenant-slug': tenantSlug },
  body: JSON.stringify({ email, senha }),
});
```

**Problema:**
- BFF proxy `/api/auth/login` foi **deletado** no remoto
- `fetch` falha com 404 → erro → loop de redirecionamento

### 2. AuthContext.tsx - Mudança no tratamento de token

**Remoto:**
```typescript
// TODO: Migrar para memória (useRef no AuthContext)
sessionStorage.setItem('authToken', access_token);
document.cookie = 'authSession=1; path=/; SameSite=Lax';
```

**Problema:**
- Comentário indica migração incompleta
- Token em sessionStorage pode não ser persistente corretamente

### 3. middleware.ts - Simplificação excessiva

**Remoto:**
```typescript
// Verificação JWT real foi removida
// Agora só verifica cookie authSession (sem validação)
const authSession = request.cookies.get('authSession');
if (!authSession) {
  return NextResponse.redirect(new URL('/login', request.url));
}
```

**Problema:**
- Sem validação JWT → token expirado não é detectado no middleware
- Pode causar loop se token expirado mas cookie authSession ainda existe

### 4. backend/src/main.ts - CORS reordenado

**Remoto move CORS antes de Helmet:**
```typescript
app.enableCors({ ... });  // ← MOVIDO PARA CIMA
app.use(helmet({ ... }));
```

**Problema potencial:**
- Helmet CSP pode bloquear cookies se não configurado corretamente após CORS

---

## Arquivos Deletados no Remoto (Críticos)

1. `frontend/src/app/api/auth/login/route.ts` - **BFF proxy para login** (DELETADO)
2. `frontend/src/app/api/auth/refresh/route.ts` - **BFF proxy para refresh** (DELETADO)
3. `backend/src/auth/password-reset.*` - Reset de senha (DELETADO)
4. `backend/src/common/email/` - Serviço de email (DELETADO)
5. `backend/src/common/monitoring/` - Sentry, alertas (DELETADO)
6. `backend/src/queues/` - Filas de jobs (DELETADO)
7. `backend/src/common/tenant/tenant-rls.*` - Row Level Security (DELETADO)

---

## Credenciais de Teste (LOCAL - Funcionando)

### Tenant: pub-demo
**URL:** `https://pub-demo.pubsystem.com.br` ou `https://pubsystem.com.br` (www)

| Cargo | Email | Senha | Observação |
|-------|-------|-------|------------|
| SUPER_ADMIN | `superadmin@pubsystem.com.br` | `super123` | Bypassa tenant isolation |
| ADMIN | `admin@pubsystem.com.br` | `admin123` | Acesso completo |
| GERENTE | `gerente@pubsystem.com.br` | `gerente123` | Acesso gerencial |
| GARCOM | `garcom@pubsystem.com.br` | `garcom123` | Operacional |
| CAIXA | `caixa@pubsystem.com.br` | `caixa123` | Área do caixa |

### Tenant: hopbar
**URL:** `https://hopbar.pubsystem.com.br`

| Cargo | Email | Senha | Observação |
|-------|-------|-------|------------|
| ADMIN | `admin@hopbar.com` | `123456` | Criado em 2026-04-18 |

---

## Configuração de Produção (LOCAL - Funcionando)

### Backend
- **URL:** `https://api.pubsystem.com.br`
- **IP:** `134.65.248.235` (Oracle VM E2.1.Micro)
- **Container:** `pub-backend` (Docker)
- **Porta:** `3000` (exposta via Nginx)
- **CORS:** Permite `https://www.pubsystem.com.br`, `https://pubsystem.com.br`, subdomínios `.pubsystem.com.br`
- **Cookies:** `refresh_token` (httpOnly, secure, sameSite=lax)

### Frontend
- **URL:** `https://www.pubsystem.com.br`
- **Deploy:** Vercel
- **NEXT_PUBLIC_API_URL:** `https://api.pubsystem.com.br`

### Banco
- **Tipo:** PostgreSQL 17 (Docker)
- **Container:** `pub-postgres`
- **Porta:** `5432`
- **Banco:** `pubsystem`

---

## Recomendação

**MANTER VERSÃO LOCAL (`dd58ab4`) POR ENQUANTO**

O remoto (`e87e571`) tem uma refatoração massiva que:
1. Deletou o BFF proxy sem migração completa
2. Simplificou o middleware de forma insegura (sem validação JWT)
3. Removiu muitos serviços críticos (email, monitoramento, filas)
4. Tem mudanças não testadas em CORS e cookie handling

**Plano de ação:**
1. ✅ **Manter local como está** (funcionando em produção)
2. ❌ **NÃO fazer merge do remoto** até investigação completa
3. 📋 **Criar branch `investigation/bff-login-loop`** para analisar remoto isoladamente
4. 🔍 **Testar remoto em ambiente staging** antes de produção
5. 📝 **Documentar mudanças necessárias** para migrar sem quebrar login

---

## Comandos para Rollback (Se necessário)

```bash
# Verificar estado atual
git status
git log --oneline -5

# Reverter para versão local (já estamos em dd58ab4)
# Se foi feito merge acidental:
git reset --hard dd58ab4

# Forçar push para reverter remoto (CUIDADO - só se necessário)
git push origin main --force
```

---

## Próximos Passos

1. Investigar por que o remoto deletou o BFF proxy
2. Verificar se há nova arquitetura documentada para login sem BFF
3. Testar fluxo completo de login no remoto em ambiente isolado
4. Criar testes E2E para login antes de qualquer merge
