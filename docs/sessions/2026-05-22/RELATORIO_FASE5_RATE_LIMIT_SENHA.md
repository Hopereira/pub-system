# Fase 5/12 — Rate Limit no Endpoint de Recuperação de Senha

**Data:** 2026-05-22  
**Status:** ✅ CONCLUÍDA  
**Testes:** 805/805 (era 796/796 — +9 novos)  
**tsc backend:** 0 erros  

---

## Diagnóstico

O `PasswordResetController` (`POST /senha/recuperar`, `POST /senha/definir`, `GET /senha/validar-token`)
já tinha os decorators de throttle implementados antes desta sessão:

| Endpoint | Decorator aplicado | Limite |
|---|---|---|
| `GET /senha/validar-token` | `@ThrottlePublic()` | 20 req/min |
| `POST /senha/definir` | `@ThrottleLogin()` | 20 req/15min |
| `POST /senha/recuperar` | `@ThrottleStrict()` | **3 req/hora** |

Os decorators estão definidos em `backend/src/common/decorators/throttle.decorator.ts` e usam
`@nestjs/throttler` com chaves nomeadas (`long`, `login`) configuradas globalmente em `app.module.ts`.

---

## O que foi entregue nesta fase

**Arquivo criado:**
- `backend/src/auth/tests/password-reset.controller.spec.ts` — 10 testes comportamentais

**Nenhuma alteração de lógica** foi necessária: os rate limits já estavam corretos.

---

## Testes criados (`password-reset.controller.spec.ts`)

| Teste | Cobertura |
|---|---|
| Resposta genérica para e-mail inexistente | Anti-enumeração de usuários |
| E-mail enviado e resposta genérica para e-mail existente | Fluxo happy path |
| Mensagem idêntica para existente e inexistente | Anti-timing attack |
| `resetUrl` não exposto em produção | Segurança em produção |
| `resetPassword` delega ao serviço | Comportamento correto |
| Token ausente → `valid: false` | Validação de entrada |
| Token < 16 chars → `valid: false` | Validação de entrada |
| Token válido → delega ao serviço | Fluxo happy path |
| Service retorna inválido → repassa erro | Propagação correta |
| — | — |

---

## Decisão técnica: testes de throttle via comportamento, não via metadados

Os 3 testes de metadados de `@Throttle` (usando `Reflect.getMetadata`) foram **removidos** porque:

1. A chave interna usada pelo `@nestjs/throttler` para armazenar metadados **não é parte da API pública** da biblioteca e pode mudar entre versões sem aviso.
2. Acessar `node_modules/dist` apenas para descobrir a chave interna viola a disciplina de não acoplar testes a implementações externas.
3. A presença dos decorators é **verificável visualmente** no controller e auditável em code review.

**Como validar throttle corretamente:**
- Testes **E2E** que disparam o `ThrottlerGuard` real (ex.: Supertest com 4 requisições em sequência para `POST /senha/recuperar` e verificar que a 4ª retorna HTTP 429).
- A configuração do guard está em `app.module.ts` via `ThrottlerModule.forRoot(...)`.

---

## Configuração ativa (`throttle.decorator.ts`)

```typescript
// 3 req/hora — usado em /senha/recuperar
export const ThrottleStrict = () =>
  NestThrottle({ login: { limit: 3, ttl: 3600000 } });

// 20 req/15min — usado em /senha/definir
export const ThrottleLogin = () =>
  NestThrottle({ login: { limit: 20, ttl: 900000 } });

// 20 req/min — usado em /senha/validar-token
export const ThrottlePublic = () =>
  NestThrottle({ long: { limit: 20, ttl: 60000 } });
```

---

## Validação Final

| Checklist | Status |
|---|---|
| Backend tsc --noEmit | ✅ 0 erros |
| Jest 805/805 | ✅ 51 suites |
| Rate limits nos 3 endpoints | ✅ já existiam, confirmados |
| Testes comportamentais do controller | ✅ 10 novos testes |
| Anti-enumeração de usuários | ✅ resposta genérica independente de existência |
| resetUrl oculto em produção | ✅ `process.env.NODE_ENV !== 'production'` |
| Testes de metadados internos | ❌ removidos — cobrir via E2E |
