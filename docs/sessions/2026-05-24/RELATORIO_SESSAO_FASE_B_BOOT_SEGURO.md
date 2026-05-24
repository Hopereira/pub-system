# Relatório — Fase B: Flags perigosas e boot seguro

**Data:** 2026-05-24  
**Fase:** B — Configuração segura e validação de boot

---

## Diagnóstico inicial

| # | Problema | Local | Severidade |
|---|---------|-------|-----------|
| P1 | `SUPER_ADMIN_HARD_DELETE_ENABLED=${..:-true}` — default perigoso | `docker-compose.micro.yml:82` | 🔴 CRÍTICO |
| P2 | `PUBLIC_COMANDA_TOKEN_SECRET: Joi.string().optional()` — não bloqueia boot em produção | `app.module.ts:169` | 🔴 CRÍTICO |
| P3 | Service apenas logava `error` em produção sem secret — não falhava | `public-comanda-token.service.ts` | 🔴 CRÍTICO |
| P4 | `DB_PASSWORD=admin`, `POSTGRES_PASSWORD=admin`, `ADMIN_SENHA=admin123` | `.env.example` | 🟠 ALTO |
| P5 | Mesmas senhas fracas no exemplo de `docs/current/ENV_VARS.md` | `ENV_VARS.md` | 🟠 ALTO |
| P6 | Referência a `AUTH_DEBUG_LOGIN_ENABLED` em `backend/.env.example` (endpoint removido) | `backend/.env.example` | 🟡 MÉDIO |

---

## Arquivos alterados

| Arquivo | Tipo de mudança |
|---------|----------------|
| `docker-compose.micro.yml` | `:-true` → `:-false` em `SUPER_ADMIN_HARD_DELETE_ENABLED` |
| `backend/src/app.module.ts` | `Joi.string().optional()` → `Joi.string().min(32).when(NODE_ENV=production, required)` |
| `backend/src/common/public-comanda/public-comanda-token.service.ts` | `throw new Error(...)` fatal em produção; `logger.warn` em dev |
| `backend/src/common/public-comanda/public-comanda-token.service.spec.ts` | +4 testes de boot seguro |
| `.env.example` | Senhas fracas → placeholders; adicionado `PUBLIC_COMANDA_TOKEN_SECRET` e flags de segurança |
| `backend/.env.example` | Removido `AUTH_DEBUG_LOGIN_ENABLED`; adicionado `PUBLIC_COMANDA_TOKEN_SECRET` e `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` |
| `docs/current/ENV_VARS.md` | Senhas fracas → placeholders; nova seção "Flags críticas de segurança"; `PUBLIC_COMANDA_TOKEN_SECRET` no exemplo |
| `docs/security/public-comanda-websocket-security.md` | Criado |
| `docs/operations/production-hardening-checklist.md` | Criado |

---

## Defaults seguros corrigidos

| Flag | Antes | Depois |
|------|-------|--------|
| `SUPER_ADMIN_HARD_DELETE_ENABLED` (compose) | `:-true` (perigoso) | `:-false` |
| `NEXT_PUBLIC_HARD_DELETE_ENABLED` | `false` (já ok) | `false` |
| `BACKUP_RESTORE_TEST_ENABLED` | `false` (já ok) | `false` |
| `SUPPORT_ATTACHMENTS_ENABLED` | `false` (já ok) | `false` |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | `true` (já ok) | `true` |

---

## PUBLIC_COMANDA_TOKEN_SECRET — Duas camadas de proteção

**Camada 1 — Joi (app.module.ts):** valida no boot antes de qualquer módulo inicializar.

```typescript
PUBLIC_COMANDA_TOKEN_SECRET: Joi.string()
  .min(32)
  .when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional(),
  }),
```

**Camada 2 — Service constructor (defesa em profundidade):**

```typescript
if (isProduction && (!rawSecret || rawSecret.length < 32)) {
  throw new Error('FATAL: PUBLIC_COMANDA_TOKEN_SECRET é obrigatório em produção...');
}
```

**Desenvolvimento:** fallback inseguro com `logger.warn` explícito.

---

## Testes de boot seguro adicionados

4 novos testes em `public-comanda-token.service.spec.ts`:

| Cenário | Resultado esperado |
|---------|-------------------|
| Produção sem secret | ✅ `throw Error` |
| Produção com secret < 32 chars | ✅ `throw Error` |
| Produção com secret >= 32 chars | ✅ não lança |
| Desenvolvimento sem secret | ✅ não lança, usa fallback |

---

## O que não foi alterado

- Fluxo de login e autenticação
- Multi-aba / `sessionStorage['access_token']`
- Refresh token
- Banco de dados e migrations
- Hard delete funcional (apenas default do compose corrigido)
- WebSocket funcional
- Pagamentos
- Frontend funcional

---

## Validações

| Teste | Resultado |
|-------|-----------|
| `npx tsc --noEmit` | ✅ PASS |
| `npx jest --no-coverage` | ✅ 927/927 PASS (+4 novos) |
| Busca `HARD_DELETE_ENABLED.*:-true` | ✅ 0 ocorrências |
| Busca senhas fracas em exemplos | ✅ 0 ocorrências |
| `PUBLIC_COMANDA_TOKEN_SECRET` obrigatório em produção | ✅ Joi + service |

---

## Riscos residuais

- `PUBLIC_COMANDA_TOKEN_SECRET` deve estar configurado no GitHub Secrets para o CI injetar
  corretamente. Se ausente, o CI injeta vazio e o boot falha — comportamento **correto e intencional**.
- O `go-to-market-checklist.md` ainda marca `PUBLIC_COMANDA_TOKEN_SECRET` como `⚠️ Pendente`
  — deve ser atualizado quando o secret for adicionado ao GitHub Secrets.
- `.env` real da VM não foi alterado (fora do escopo desta fase).

---

## Próxima fase

**Fase C — CI/CD hard gates** (respeitando a ordem correta):
1. Auditar por que existe `--legacy-peer-deps`
2. Resolver conflitos de peer deps, se seguro
3. Rodar `npm audit` local
4. Tornar `npm audit --audit-level=critical` bloqueante no CI
5. Public-smoke pode virar bloqueante primeiro (já passa em produção)
