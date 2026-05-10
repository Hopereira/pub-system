# Auditoria do Onboarding V2 — Pub System

**Data:** 2026-05-09  
**Responsável:** Cascade (Fase 8)  
**Status:** ✅ Auditado e estabilizado

---

## 1. Visão Geral do Fluxo

O Onboarding V2 cobre o ciclo de vida completo desde o cadastro público até o primeiro login de um novo tenant:

```
POST /registro
  → TenantProvisioningService.provisionTenant()   [ACID transaction]
      → Tenant criado (status: TRIAL)
      → Empresa criada
      → Ambientes padrão criados (Salão, Cozinha, Bar)
      → Mesas criadas (até limite do plano)
      → Admin criado (senha já definida via senhaAdmin)
      → onboardingStep = 'COMPLETO'
  → [pós-commit] PasswordResetService.createToken(SETUP)
  → [pós-commit] EmailService.sendWelcomeEmail(passwordSetupUrl)
  → Tenant.emailStatus atualizado (SENT | SKIPPED | FAILED)

Usuário recebe email com link: /definir-senha?token=<64-hex-chars>

GET /senha/validar-token?token=<t>        → { valid, type, error }
POST /senha/definir { token, novaSenha }  → { success: true }

Usuário faz login via POST /auth/login
```

---

## 2. Arquivos Auditados

| Arquivo | Responsabilidade |
|---------|-----------------|
| `backend/src/common/tenant/controllers/public-registration.controller.ts` | Entrada pública de registro |
| `backend/src/common/tenant/services/tenant-provisioning.service.ts` | Provisionamento ACID |
| `backend/src/auth/password-reset.service.ts` | Criação/validação/uso de tokens |
| `backend/src/auth/password-reset.controller.ts` | Endpoints públicos de senha |
| `backend/src/common/email/email.service.ts` | Envio de emails (Nodemailer) |
| `backend/src/common/tenant/controllers/super-admin.controller.ts` | Reenvio de email / link |
| `backend/src/auth/entities/password-reset.entity.ts` | Entidade token |
| `frontend/src/app/(public)/primeiro-acesso/page.tsx` | Wizard de cadastro |
| `frontend/src/app/(public)/definir-senha/page.tsx` | Definição de senha |
| `backend/src/common/onboarding/onboarding-events.ts` | Eventos internos (criado na Fase 8) |

---

## 3. Edge Cases Validados

| Caso | Comportamento Esperado | Status |
|------|------------------------|--------|
| **Token válido** | `{ valid: true, type: 'SETUP' \| 'RESET' }` | ✅ OK |
| **Token expirado** | `{ valid: false, error: 'Token expirado' }` — frontend exibe mensagem humanizada | ✅ OK |
| **Token inválido / não encontrado** | `{ valid: false, error: 'Token não encontrado' }` — frontend exibe mensagem humanizada | ✅ OK |
| **Token já usado** | `{ valid: false, error: 'Token já foi utilizado' }` — frontend exibe mensagem humanizada | ✅ OK |
| **Token ausente na URL** | Frontend detecta `token === null` antes da chamada — exibe "Link incompleto" | ✅ OK |
| **Token muito curto (< 16 chars)** | Controller retorna `{ valid: false }` sem chamar o banco | ✅ OK (adicionado Fase 8) |
| **Tenant já configurado** | `onboardingStep = 'COMPLETO'` salvo na transação; novo cadastro com mesmo slug retorna 409 | ✅ OK |
| **Email duplicado** | `ConflictException` — "Email já está cadastrado" | ✅ OK |
| **CNPJ duplicado** | `ConflictException` — verifica ATIVO, TRIAL e SUSPENSO | ✅ OK |
| **SMTP desligado (EMAIL_ENABLED=false)** | `emailStatus = SKIPPED` — não bloqueia cadastro | ✅ OK |
| **SMTP configurado mas falha** | `emailStatus = FAILED` — catch non-blocking, log de aviso | ✅ OK |
| **Fallback SKIPPED** | `sendWelcomeEmail` retorna `{ status: SKIPPED }` — provisionamento completa | ✅ OK |
| **Usuário já ativo** | Segundo POST /registro com mesmo email retorna 409 antes da transação | ✅ OK |
| **Slug inválido** | `validateSlug()` — regex + palavras reservadas → `BadRequestException` clara | ✅ OK |
| **Senha fraca (< 6 chars)** | Frontend valida antes de enviar; backend MinLength(6) no DTO | ✅ OK |
| **Subdomínio/slug reservado** | `['admin','api','www','app','dashboard','login','super-admin']` bloqueados | ✅ OK |
| **Reenvio de link pelo super admin** | `POST /super-admin/tenants/:id/resend-welcome-email` — invalida tokens anteriores | ✅ OK |
| **Geração de link pelo super admin** | `POST /super-admin/tenants/:id/generate-password-link` — novo token SETUP + email opcional | ✅ OK |
| **Expiração de token (24h)** | `isExpired()` compara `new Date() > expiresAt` | ✅ OK |
| **Invalidação de tokens anteriores** | `createToken()` marca todos os tokens pendentes do usuário com `usedAt = now()` antes de criar novo | ✅ OK |

---

## 4. Segurança de Logs

### Antes (Fase 8)
- Token completo em alguns logs: `🔐 Token de SETUP criado para funcionário <id>`
- Email completo em logs: `Tentativa de reset para email não cadastrado: joao@empresa.com`

### Depois (Fase 8)
- Token mascarado: `token=a1b2c3d4...[MASKED]`
- Email mascarado: `jo**@empresa.com`
- Nunca logado: senha, token completo, secrets de SMTP
- Função `maskToken(token)`: exibe apenas primeiros 8 caracteres
- Função `maskEmail(email)`: exibe 2 chars do usuário + domínio completo

---

## 5. Eventos Internos Implementados

Arquivo: `backend/src/common/onboarding/onboarding-events.ts`

| Evento | Quando é emitido | Arquivo |
|--------|-----------------|---------|
| `TENANT_CREATED` | Após `queryRunner.manager.save(tenant)` | TenantProvisioningService |
| `ONBOARDING_COMPLETED` | Após `commitTransaction()` | TenantProvisioningService |
| `WELCOME_EMAIL_SENT` | Email enviado com sucesso | TenantProvisioningService |
| `WELCOME_EMAIL_SKIPPED` | EMAIL_ENABLED=false ou SMTP não configurado | TenantProvisioningService |
| `WELCOME_EMAIL_FAILED` | Exceção no envio do email | TenantProvisioningService |
| `FIRST_ACCESS_STARTED` | `GET /senha/validar-token` chamado | PasswordResetController |
| `TOKEN_VALIDATED` | Token válido confirmado pelo banco | PasswordResetService |
| `TOKEN_VALIDATION_FAILED` | Token expirado, usado ou não encontrado | PasswordResetService |
| `PASSWORD_RESET_LINK_GENERATED` | Token criado e URL gerada | PasswordResetService |
| `PASSWORD_SET` | Senha definida com sucesso no banco | PasswordResetService |
| `PASSWORD_RESET_REQUESTED` | `POST /senha/recuperar` chamado com email válido | PasswordResetController + PasswordResetService |

Estes eventos são apenas logs estruturados. Não há banco, fila ou analytics envolvido.

---

## 6. Melhorias no Frontend

### `/definir-senha`
- Mensagens de erro humanizadas por tipo:
  - Token expirado → "Este link expirou (válido por 24 horas)..."
  - Token já usado → "Este link já foi utilizado..."
  - Token não encontrado → "Link não encontrado. Verifique se copiou o endereço completo..."
  - Token ausente → "Link incompleto. Verifique se abriu o link completo..."
  - Erro de rede → "Não foi possível verificar o link. Verifique sua conexão..."
- Token encodado na URL com `encodeURIComponent()` antes da chamada
- Resposta de erro do POST também humanizada
- Sucesso de SETUP exibe mensagem específica de boas-vindas

---

## 7. Riscos Remanescentes

| Risco | Gravidade | Plano |
|-------|-----------|-------|
| Token enviado na URL query string (não no body) | Baixo | Aceitável — é padrão; token tem TTL de 24h e invalidação após uso |
| `senhaTemporaria` exposta em email HTML se usada (campo opcional) | Baixo | Nunca logada; só exibida no email via template. Remover campo se não usado |
| Sem rate limiting em `POST /senha/recuperar` | Médio | Adicionar `@Throttle()` na próxima fase de hardening |
| Sem monitoramento de reenvios excessivos pelo super admin | Baixo | Documentado; aceito por ora |
| Sem expiração automática de tokens no banco (apenas validação lazy) | Baixo | Aceitável; tabela `password_resets` pode crescer mas é limpa por `createToken` |

---

## 8. Compatibilidade com Tenants Antigos

- **Nenhuma migration executada nesta fase**
- Tenants antigos sem `onboardingStep` têm `NULL` — nenhum código exige valor específico
- Tokens existentes válidos não foram invalidados
- Login normal (POST /auth/login) não alterado
- Super admin tenants não alterados

---

## 9. Resultado da Validação

| Check | Status |
|-------|--------|
| Backend build | ✅ |
| Frontend build | ✅ |
| Backend tests (30 suites, 354 tests) | ✅ |
| Login normal | ✅ Não alterado |
| Criação de tenant | ✅ Não alterado |
| /primeiro-acesso | ✅ Não alterado |
| /definir-senha | ✅ Melhorado (mensagens + encodeURIComponent) |
| Token expirado | ✅ Mensagem clara |
| Token inválido | ✅ Mensagem clara |
| SMTP desligado | ✅ SKIPPED, não bloqueia |
| Reenvio pelo super admin | ✅ Não alterado |
| Super admin tenants | ✅ Não alterado |
