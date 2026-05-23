# Relatório da Sessão — Fase 5/12 Rate Limit no Esqueci Minha Senha

**Data:** 2026-05-22  
**Status:** ✅ CONCLUÍDA  

---

## Objetivo

Proteger o fluxo público de recuperação de senha contra abuso, spam e enumeração de e-mails.

---

## Documentação consultada

- `docs/auth/password-recovery-ui.md`
- `docs/architecture/current-system.md`
- `backend/src/auth/password-reset.controller.ts`
- `backend/src/auth/password-reset.service.ts`
- `backend/src/auth/entities/password-reset.entity.ts`
- `backend/src/common/decorators/throttle.decorator.ts`
- `backend/src/app.module.ts` (ThrottlerModule)
- `frontend/src/app/(public)/recuperar-senha/page.tsx`
- `frontend/src/app/(public)/definir-senha/page.tsx`
- `frontend/src/services/authService.ts`
- `backend/.env.example`

---

## Diagnóstico inicial

### Antes desta fase

| Ponto | Estado |
|---|---|
| `@ThrottleStrict()` em `/recuperar` | ✅ já existia (3 req/hora por IP) |
| `@ThrottleLogin()` em `/definir` | ✅ já existia (20 req/15min) |
| `@ThrottlePublic()` em `/validar-token` | ✅ já existia (20 req/min) |
| Cooldown por e-mail (anti-spam) | ❌ **AUSENTE** — 3 e-mails/hora podiam ser enviados ao mesmo destinatário |
| Mensagem neutra no backend | ⚠️ **divergente** — usava "Se o email estiver cadastrado..." (doc diz outra) |
| Frontend: tratamento de 429 | ❌ **AUSENTE** — mostrava erro genérico de conexão |
| Normalização de e-mail | ❌ **AUSENTE** — "ADMIN@BAR.COM" e "admin@bar.com" eram diferentes |

### Divergências encontradas

1. `docs/auth/password-recovery-ui.md` dizia "rate limit herdado do ThrottlerModule" sem especificar o nível real (`@ThrottleStrict`)
2. `.env.example` listava `REDIS_HOST/PORT` como "OBRIGATÓRIO para rate limiting" mas `ThrottlerModule` usa memória in-process

---

## Arquivos modificados

| Arquivo | Tipo | Justificativa |
|---|---|---|
| `backend/src/auth/password-reset.service.ts` | Modificado | Cooldown por e-mail via `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES` |
| `backend/src/auth/password-reset.controller.ts` | Modificado | Normalização de e-mail + mensagem neutra da spec + log de cooldown |
| `backend/src/common/onboarding/onboarding-events.ts` | Modificado | Novo evento `PASSWORD_RESET_EMAIL_THROTTLED` |
| `frontend/src/services/authService.ts` | Modificado | Propagar `err.status` para detectar 429 |
| `frontend/src/app/(public)/recuperar-senha/page.tsx` | Modificado | Tratar 429 com mensagem amigável |
| `frontend/src/app/(public)/definir-senha/page.tsx` | Modificado | Tratar 429 em validar-token e definir |
| `backend/.env.example` | Modificado | `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES` documentada |
| `backend/src/auth/tests/password-reset.service.spec.ts` | Modificado | Testes de cooldown ativo e após expirar |
| `backend/src/auth/tests/password-reset.controller.spec.ts` | Modificado | Nova mensagem neutra, cooldown, normalização |
| `docs/security/password-reset-rate-limit.md` | Criado | Documentação completa de segurança |

---

## Migrations

Nenhuma migration necessária — cooldown usa tabela `password_resets` existente.

---

## Endpoints alterados

| Método | Rota | Proteção | Objetivo |
|---|---|---|---|
| `POST` | `/senha/recuperar` | `@ThrottleStrict()` (3/h) + cooldown por usuário | Prevenir brute force por IP e spam de e-mail |
| `POST` | `/senha/definir` | `@ThrottleLogin()` (20/15min) | Prevenir brute force de token |
| `GET` | `/senha/validar-token` | `@ThrottlePublic()` (20/min) | Limitar consultas de validação |

---

## Variáveis de ambiente

| Variável | Obrigatória | Default | Observação |
|---|---|---|---|
| `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES` | Não | `5` | Minutos de cooldown entre envios para o mesmo usuário |

---

## Testes realizados

| Comando | Resultado |
|---|---|
| `cd backend && npx jest --testPathPattern="password-reset" --no-coverage` | ✅ 25/25 |
| `cd backend && npx jest --no-coverage` | ✅ 810/810, 51 suites |
| `cd frontend && npx tsc --noEmit` | ✅ 0 erros |
| `cd frontend && npm run build` | ✅ OK |

---

## Resultado final

| Critério | Status |
|---|---|
| E-mail existente/inexistente recebem mesma resposta | ✅ |
| Rate limit por IP funciona | ✅ `@ThrottleStrict()` — 3/hora |
| Cooldown por e-mail funciona | ✅ `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES=5` |
| Token não aparece em logs | ✅ `maskToken()` — primeiros 8 chars + [MASKED] |
| E-mail completo não aparece em logs | ✅ `maskEmail()` — `jo**@empresa.com` |
| Frontend mostra mensagem amigável | ✅ |
| Frontend mostra 429 amigável | ✅ "Muitas tentativas em pouco tempo..." |
| Formulário mantém e-mail preenchido em erro | ✅ estado não limpo no catch |
| E-mail normalizado (trim + lowercase) | ✅ |
| resetUrl oculto em produção | ✅ |
| resetUrl oculto quando cooldown ativo | ✅ |

---

## Riscos residuais

1. **Rate limit IP in-process** — funciona apenas em instância única. Se o sistema escalar horizontalmente, implementar `ThrottlerStorageRedisService` (Redis já está no `.env.example`).
2. **Token expira em 24h** — janela relativamente longa, mas mitigado por uso único e invalidação de tokens anteriores.
3. **Sem cooldown por IP adicional no e-mail** — o cooldown atual é por usuário (funcionarioId). Um atacante poderia testar 3 e-mails diferentes e enviar 3 e-mails para usuários distintos. Limitado pelo `@ThrottleStrict()` IP-level.

---

## Próxima fase

**Fase 6/12 — Validação forte e amigável de CPF/CNPJ/telefone/e-mail.**
