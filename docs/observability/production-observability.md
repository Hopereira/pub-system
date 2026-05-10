# Observabilidade de Produção — Pub System

**Data:** 2026-05-09  
**Fase:** 9 — Observabilidade mínima para produção  
**Status:** ✅ Implementado

---

## 1. Arquitetura de Observabilidade

```
Requisição HTTP
     │
     ▼
LoggingInterceptor          ← rid, método, URL, usuário mascarado, IP, latência
     │
     ▼
SentryExceptionFilter       ← captura 5xx, envia ao Sentry com tenantId/requestId
     │
     ▼
AllExceptionsFilter         ← formata resposta, loga 4xx/5xx diferenciado
     │
     ▼
SlowQueryLogger (TypeORM)   ← queries > 200ms → log WARN + sugestão de índice
     │
     ▼
AlertService                ← threshold rules → webhook (Slack/Discord)
     │
     ▼
GET /internal/status        ← painel operacional (ADMIN/SUPER_ADMIN)
GET /health/ready           ← readiness probe (DB + Redis + BullMQ + SMTP + RLS)
GET /health/live            ← liveness probe (processo vivo)
```

---

## 2. Componentes Existentes

### 2.1 `LoggingInterceptor`
**Arquivo:** `src/common/interceptors/logging.interceptor.ts`

- Loga toda requisição de entrada e saída
- Gera ou propaga `X-Request-Id` em cada requisição
- **Email mascarado** via `maskEmail()` — ex: `jo**@empresa.com`
- Loga latência em ms

```
📥 ENTRADA: POST /auth/login | Usuário: Público | IP: 177.x.x.x | rid:abc123
📤 SAÍDA: POST /auth/login | Status: 200 | Tempo: 45ms | rid:abc123
```

### 2.2 `AllExceptionsFilter`
**Arquivo:** `src/common/filters/http-exception.filter.ts`

- 4xx: `WARN` — sem stack trace
- 5xx: `ERROR` + stack trace
- Resposta padronizada com `statusCode`, `timestamp`, `path`, `message`

### 2.3 `SentryExceptionFilter`
**Arquivo:** `src/common/monitoring/sentry-exception.filter.ts`

- Captura apenas erros 5xx (ignora 400, 401, 403, 404, 409, 429)
- Envia `tenantId`, `userId`, `requestId`, `role`, `statusCode`, `version` como tags
- Ativo apenas quando `SENTRY_DSN` está configurado
- Aciona `AlertService.recordEvent()` para threshold evaluation

### 2.4 `SlowQueryLogger`
**Arquivo:** `src/common/monitoring/slow-query.logger.ts`

- Loga queries acima de `SLOW_QUERY_THRESHOLD_MS` (padrão: 200ms)
- Não loga parâmetros completos — trunca em 100 chars
- Sugere índices compostos baseado em heurística
- Métricas disponíveis em `GET /internal/status`

### 2.5 `AlertService`
**Arquivo:** `src/common/monitoring/alert.service.ts`

Regras de threshold configuradas:

| Regra | Evento | Threshold | Janela | Severidade |
|-------|--------|-----------|--------|------------|
| `high_error_rate` | HTTP 500 | 5 em 60s | 1 min | critical |
| `queue_failures` | BullMQ job fail | 3 | 5 min | error |
| `rls_risk_detected` | RLS bypass | 1 | 60s | warning |
| `websocket_auth_failure` | WS auth fail | 10 | 60s | warning |
| `db_errors` | DB error | 3 | 60s | critical |
| `auth_failures` | Login fail | 20 | 5 min | warning |
| `rate_limit_exceeded` | Rate limit | 50 | 60s | warning |

Alerta enviado via `ALERT_WEBHOOK_URL` (Slack/Discord compatible).

### 2.6 `ObservabilityEvent` Catalog
**Arquivo:** `src/common/monitoring/events.ts`

```typescript
AUTH_FAILURE, TENANT_MISMATCH, RLS_RISK, DB_ERROR,
QUEUE_FAILED_JOB, WEBSOCKET_AUTH_FAILURE, RATE_LIMIT_EXCEEDED,
PAYMENT_ERROR, INTERNAL_SERVER_ERROR
```

### 2.7 Sentry
**Arquivo:** `src/common/monitoring/sentry.module.ts`

- Integração opcional via `SENTRY_DSN`
- `beforeSend`: filtra UnauthorizedException, ForbiddenException, BadRequestException, NotFoundException, ThrottlerException
- `tracesSampleRate`: configurável via `SENTRY_TRACES_SAMPLE_RATE` (padrão: 0.1)
- Sem `SENTRY_DSN`: módulo desativado sem impacto

### 2.8 Health Checks
**Endpoints:**

| Endpoint | Auth | Verifica |
|----------|------|---------|
| `GET /health` | ❌ | DB ping + memória heap + RSS |
| `GET /health/live` | ❌ | Processo vivo + uptime |
| `GET /health/ready` | ❌ | DB + Redis + BullMQ + RLS + SMTP |
| `GET /health/metrics` | JWT | Memória, CPU, versão, uptime detalhado |
| `GET /internal/status` | ADMIN | Status completo: DB, Redis, RLS, WS, slow queries, alertas |

---

## 3. Proteção de Dados em Logs

### Dados NUNCA logados
- Senhas (apenas bcrypt hash é armazenado)
- Tokens completos de reset/setup (apenas primeiros 8 chars + `[MASKED]`)
- SMTP_PASS, JWT_SECRET, segredos de pagamento
- CPF completo (disponível `maskCpf()` → `123.***.***-**`)
- Número de cartão

### Dados mascarados nos logs
| Dado | Função | Exemplo |
|------|--------|---------|
| Email | `maskEmail()` | `jo**@empresa.com` |
| Token | `maskToken()` | `a1b2c3d4...[MASKED]` |
| CPF | `maskCpf()` | `123.***.***-**` |

### Helpers disponíveis
**Arquivo:** `src/common/onboarding/onboarding-events.ts`

```typescript
import { maskEmail, maskToken, maskCpf } from '../common/onboarding/onboarding-events';
```

### Locais auditados
| Arquivo | Status |
|---------|--------|
| `auth.service.ts` | ✅ maskEmail() em todos os logs |
| `logging.interceptor.ts` | ✅ maskEmail() no user header |
| `password-reset.service.ts` | ✅ maskEmail() + maskToken() |
| `password-reset.controller.ts` | ✅ maskEmail() |
| `tenant-provisioning.service.ts` | ✅ maskEmail() |
| `legal.service.ts` | ⚠️ email completo em createPrivacyRequest (interno/DPO, aceitável) |
| `sentry-exception.filter.ts` | ✅ seta user.email no Sentry scope (não em logs de console) |

---

## 4. Variáveis de Ambiente

```bash
# Sentry (opcional)
SENTRY_DSN=https://xxx@sentry.io/yyy
SENTRY_TRACES_SAMPLE_RATE=0.1

# Performance
SLOW_QUERY_THRESHOLD_MS=200

# Alertas
ALERT_WEBHOOK_URL=https://hooks.slack.com/...
ALERT_ENABLED=true

# Feature flags
RLS_ENABLED=false
RLS_DRY_RUN=false
SOCKET_IO_REDIS_ENABLED=false
```

---

## 5. Logs do Backend por Domínio

### Auth
```
[AuthService] Autenticação bem-sucedida: jo**@empresa.com (ADMIN) [tenant: uuid]
[AuthService] Falha na autenticação: jo**@empresa.com [tenant: uuid] - Credenciais inválidas
[AuthService] 🔑 Tokens gerados: jo**@empresa.com (ID: uuid) [tenant: uuid]
```

### Onboarding
```
[TenantProvisioningService] [ONBOARDING] TENANT_CREATED {"tenantId":"...","slug":"..."}
[TenantProvisioningService] [ONBOARDING] WELCOME_EMAIL_SENT {"email":"jo**@..."}
[TenantProvisioningService] [ONBOARDING] ONBOARDING_COMPLETED {"tenantId":"..."}
```

### LGPD
```
[LegalService] ✅ Aceite legal salvo: TERMS_OF_USE v1.0 — tenant=uuid user=uuid
[LegalService] 📋 Solicitação LGPD criada: protocol=LGPD-ABC123 type=access
[LegalVersionsHelper] ⚠️ Falha ao consultar legal_documents — usando fallback 1.0.
```

### HTTP
```
[HTTP] 📥 ENTRADA: POST /auth/login | Usuário: Público | IP: 177.x.x.x | rid:abc123
[HTTP] 📤 SAÍDA: POST /auth/login | Status: 200 | Tempo: 45ms | rid:abc123
[ExceptionFilter] ⚠️ ERRO CLIENTE: POST /auth/login | Status: 401 | Credenciais inválidas
[ExceptionFilter] 🔥 ERRO INTERNO: GET /api/xxx | Status: 500 | Unexpected error
```

### WebSocket
```
[BaseTenantGateway] 🔌 Cliente socket-uuid conectado ao tenant_uuid
[BaseTenantGateway] 📡 Evento 'novo_pedido' emitido para tenant_uuid
```

---

## 6. Padrão para Novos Serviços

Ao criar um novo service com logs, seguir o padrão:

```typescript
import { Logger } from '@nestjs/common';
import { maskEmail, maskCpf } from '../../common/onboarding/onboarding-events';

@Injectable()
export class MeuService {
  private readonly logger = new Logger(MeuService.name);

  async minhaOperacao(email: string, cpf?: string) {
    // ✅ CORRETO — dados mascarados
    this.logger.log(`Operação: ${maskEmail(email)} ${cpf ? maskCpf(cpf) : ''}`);

    // ❌ ERRADO — nunca fazer
    // this.logger.log(`Email completo: ${email}`);
    // this.logger.log(`CPF: ${cpf}`);
    // this.logger.log(`Senha: ${senha}`);
  }
}
```

---

## 7. Lacunas Conhecidas (sem bloqueio)

| Lacuna | Risco | Plano |
|--------|-------|-------|
| Sem log centralizado (ELK/Grafana) | Baixo — Oracle VM tem acesso SSH | Implementar quando houver mais de 1 instância |
| `GET /health/metrics` requer JWT | Design intencional | Manter — evita exposição de detalhes de infra |
| BullMQ queue stats limitado (sem Redis) | Baixo | Implementar quando Redis estiver ativo |
| `legal.service.ts` loga email completo em `createPrivacyRequest` | Muito baixo | Mascarar em versão futura |
