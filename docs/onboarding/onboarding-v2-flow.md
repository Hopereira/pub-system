# Onboarding V2 — Fluxo Completo

**Atualizado:** 2026-05-09  
**Fase:** 8 — Auditoria e estabilização

---

## Visão Geral

O Onboarding V2 substitui o fluxo legado de primeiro acesso. O objetivo é que um novo cliente cadastre seu estabelecimento via `/primeiro-acesso`, receba um email com link de definição de senha e faça o primeiro login sem nenhuma intervenção manual do suporte.

---

## Diagrama do Fluxo

```
[Cliente]                    [Frontend]                  [Backend]                    [Email]
    |                            |                            |                           |
    |-- Acessa /primeiro-acesso->|                            |                           |
    |                            |-- POST /registro --------->|                           |
    |                            |                            |-- BEGIN TRANSACTION       |
    |                            |                            |   Tenant criado           |
    |                            |                            |   Empresa criada          |
    |                            |                            |   Ambientes criados       |
    |                            |                            |   Mesas criadas           |
    |                            |                            |   Admin criado            |
    |                            |                            |   onboardingStep=COMPLETO |
    |                            |                            |-- COMMIT                  |
    |                            |                            |                           |
    |                            |                            |-- createToken(SETUP) ---->|
    |                            |                            |-- sendWelcomeEmail() ----->-- Email com link ->|
    |                            |                            |                           |
    |                            |<-- 201 { dados, emailStatus }                         |
    |<-- Sucesso, redirect login--|                            |                           |
    |                            |                            |                           |
    |-- Abre email, clica link ->|                            |                           |
    |-- Acessa /definir-senha --->|                            |                           |
    |   ?token=<64-hex>          |                            |                           |
    |                            |-- GET /senha/validar-token>|                           |
    |                            |<-- { valid: true, type: 'SETUP' }                     |
    |<-- Formulário de senha -----|                            |                           |
    |-- Digita senha, confirma -->|                            |                           |
    |                            |-- POST /senha/definir ----->|                           |
    |                            |                            |-- bcrypt.hash(senha)      |
    |                            |                            |-- save funcionario        |
    |                            |                            |-- token.usedAt = now()    |
    |                            |<-- { success: true } ------|                           |
    |<-- "Fazer Login Agora" -----|                            |                           |
    |-- Acessa /login ----------->|                            |                           |
    |                            |-- POST /auth/login -------->|                           |
    |<-- JWT + redirect dashboard |                            |                           |
```

---

## Etapas Detalhadas

### 1. Cadastro — `POST /registro`

**Frontend:** `/primeiro-acesso` (wizard 5 passos)  
**Controller:** `PublicRegistrationController`  
**Service:** `TenantProvisioningService.provisionTenant()`

**Validações realizadas:**
- Slug: regex `^[a-z][a-z0-9-]{2,49}$` + palavras reservadas
- CNPJ: unicidade por status ATIVO/TRIAL/SUSPENSO
- Email do admin: unicidade global (cross-tenant)
- Senha: mínimo 6 caracteres (frontend + DTO MinLength)
- LEGAL_ACCEPTANCE_V2_ENABLED: se ativo, exige acceptedTerms + acceptedPrivacy

**O que é criado (ACID):**
1. Tenant (status: TRIAL, plano selecionado)
2. Empresa (com dados do formulário)
3. Ambientes padrão (Salão, Cozinha, Bar — até limite do plano)
4. Mesas (até 10, limitado ao plano)
5. Funcionario ADMIN (senha hasheada com bcrypt round 10)

**Pós-commit (não bloqueia):**
- Token SETUP gerado (TTL 24h)
- Email de boas-vindas enviado com link `/definir-senha?token=<hex>`
- `Tenant.emailStatus` atualizado (SENT | SKIPPED | FAILED)

---

### 2. Validação do Token — `GET /senha/validar-token?token=<t>`

**Frontend:** `useEffect` no load de `/definir-senha`  
**Controller:** `PasswordResetController.validateToken()`

**Respostas possíveis:**

| Situação | Resposta | Mensagem frontend |
|----------|----------|-------------------|
| Token ausente | `{ valid: false, error: '...' }` | "Link incompleto..." |
| Token < 16 chars | `{ valid: false }` | "Link inválido..." |
| Token não encontrado | `{ valid: false, error: 'Token não encontrado' }` | "Link não encontrado. Verifique se copiou..." |
| Token expirado | `{ valid: false, error: 'Token expirado' }` | "Este link expirou (válido por 24 horas)..." |
| Token já usado | `{ valid: false, error: 'Token já foi utilizado' }` | "Este link já foi utilizado..." |
| Token válido | `{ valid: true, type: 'SETUP' \| 'RESET' }` | Formulário de senha exibido |

---

### 3. Definição de Senha — `POST /senha/definir`

**Frontend:** Formulário em `/definir-senha`  
**Controller:** `PasswordResetController.resetPassword()`  
**Service:** `PasswordResetService.resetPassword()`

**Sequência:**
1. Valida token (reutiliza `validateToken()`)
2. Busca funcionário pelo `funcionarioId` do token
3. `bcrypt.hash(novaSenha, 10)`
4. Salva nova senha
5. Marca token como usado (`usedAt = now()`)
6. Emite evento `PASSWORD_SET`

**Evento emitido:** `ONBOARDING_EVENT: PASSWORD_SET { userId, email: 'jo**@empresa.com' }`

---

### 4. Primeiro Login — `POST /auth/login`

**Não alterado no Onboarding V2.**  
Funciona normalmente com JWT + refresh token em cookie httpOnly.

---

### 5. Reenvio pelo Super Admin

**Endpoints:**
- `POST /super-admin/tenants/:id/resend-welcome-email` — reenvia email de boas-vindas (sem novo token de setup)
- `POST /super-admin/tenants/:id/generate-password-link` — gera novo token SETUP, envia email, retorna URL

**Comportamento de `generate-password-link`:**
- Invalida todos os tokens pendentes do admin (setando `usedAt`)
- Cria novo token com TTL de 24h
- Envia email de redefinição se SMTP configurado
- Retorna `{ success, url, emailSent }`

---

## Recuperação de Senha (usuário existente)

**Endpoint:** `POST /senha/recuperar { email }`  
**Fluxo:**
1. Busca funcionário pelo email
2. Se não encontrado: resposta genérica (sem revelar se email existe)
3. Se encontrado: gera token RESET + envia email
4. URL pública de reset: `/definir-senha?token=<hex>` (mesmo endpoint de SETUP)

**Em desenvolvimento (NODE_ENV ≠ production):** URL retornada no body da resposta para testes.  
**Em produção:** apenas email.

---

## Configuração por Variáveis de Ambiente

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `EMAIL_ENABLED` | `false` | Liga/desliga envio de emails |
| `SMTP_HOST` | — | Host do servidor SMTP |
| `SMTP_PORT` | `587` | Porta SMTP |
| `SMTP_USER` | — | Usuário SMTP |
| `SMTP_PASS` | — | Senha SMTP (nunca logada) |
| `SMTP_FROM` | `noreply@pubsystem.com.br` | Remetente |
| `FRONTEND_URL` | `https://pubsystem.com.br` | Base URL para links nos emails |
| `LEGAL_ACCEPTANCE_V2_ENABLED` | `false` | Exige aceite LGPD no cadastro |

**Comportamento sem SMTP configurado:**
- `emailStatus = SKIPPED`
- Cadastro completa normalmente
- Super admin pode gerar link manualmente via `/generate-password-link`

---

## Eventos de Log Internos

Todos os eventos usam `logOnboardingEvent()` que:
- Nunca loga senha, token completo ou secrets
- Mascara email: `jo**@empresa.com`
- Mascara token: `a1b2c3d4...[MASKED]`
- Formato: `[ONBOARDING] <EVENT> <JSON_payload>`

| Evento | Arquivo |
|--------|---------|
| `TENANT_CREATED` | TenantProvisioningService |
| `ONBOARDING_COMPLETED` | TenantProvisioningService |
| `WELCOME_EMAIL_SENT` | TenantProvisioningService |
| `WELCOME_EMAIL_SKIPPED` | TenantProvisioningService |
| `WELCOME_EMAIL_FAILED` | TenantProvisioningService |
| `FIRST_ACCESS_STARTED` | PasswordResetController |
| `TOKEN_VALIDATED` | PasswordResetService |
| `TOKEN_VALIDATION_FAILED` | PasswordResetService |
| `PASSWORD_RESET_LINK_GENERATED` | PasswordResetService |
| `PASSWORD_SET` | PasswordResetService |
| `PASSWORD_RESET_REQUESTED` | PasswordResetController + PasswordResetService |

---

## Compatibilidade com Tenants Antigos

- Tenants sem `onboardingStep` (NULL) continuam funcionando normalmente
- Tokens existentes não foram invalidados
- Login normal não foi alterado
- Nenhuma migration foi executada na Fase 8
