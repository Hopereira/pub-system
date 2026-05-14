# Captura Automática de Erros Frontend

## Objetivo

Capturar automaticamente erros JavaScript no navegador (runtime, promises, React, API) e enviar ao backend de forma segura, permitindo ao Super Admin visualizá-los, filtrá-los e correlacioná-los com tickets de suporte — sem expor dados sensíveis do usuário.

---

## O que é capturado

| Tipo | Mecanismo | Severidade padrão |
|---|---|---|
| Erro JS global | `window.onerror` | `error` |
| Promise rejeitada | `window.onunhandledrejection` | `warning` |
| Erro de componente React | `ErrorBoundary.componentDidCatch` | `error` |
| Erro de API 5xx | Interceptor Axios `api.ts` | `error` / `critical` |

### Campos coletados por erro
- `message` — mensagem do erro (máx 2000 chars)
- `stack` — stack trace (máx 6000 chars frontend / 8000 chars backend)
- `component` — componente React (ErrorBoundary)
- `severity` — `info` | `warning` | `error` | `critical`
- `source` — origem (`window.onerror`, `unhandledrejection`, `react-error-boundary`, `api`)
- `errorType` — nome da classe do erro
- `route` — pathname atual
- `url` — URL atual (sanitizada)
- `frontendTraceId` — ID único da sessão de erro para correlação
- `requestId` — `X-Request-Id` do backend (quando disponível)
- `apiStatusCode` / `apiUrl` / `apiMethod` — para erros de API
- `browser` / `os` / `userAgent` — detectados via user-agent

---

## O que NÃO é capturado

- Cookies (nenhum)
- JWT / access_token / refresh_token
- Authorization header
- Senhas ou campos de formulário sensíveis
- localStorage completo
- sessionStorage completo
- Headers de autenticação

---

## Sanitização de dados sensíveis

### URLs
Parâmetros de query sensíveis são **substituídos por `REDACTED`** antes de salvar:

```
token, access_token, refresh_token, password, senha, secret, code, authorization
```

Exemplo:
```
ANTES: https://app.pubsystem.com.br/callback?token=abc123secret
DEPOIS: https://app.pubsystem.com.br/callback?token=REDACTED
```

### Textos (message / stack)
Strings longas (≥ 30 chars) que parecem tokens são mascaradas:
```
eyJhbGciOiJIUzI1NiJ9... → eyJhbGci...[MASKED]
```

### Metadata
- Máximo de 20 chaves
- Chaves bloqueadas: `password`, `senha`, `token`, `access_token`, `refresh_token`, `authorization`, `cookie`, `cookies`, `secret`, `jwt`
- Valores de string truncados a 500 chars

---

## Deduplicação

### Backend (autoritativo)
Janela: **10 minutos**. Critério: `tenant_id + route + message + frontend_trace_id`

Se erro igual for encontrado nos últimos 10 minutos:
- incrementa `occurrence_count`
- atualiza `last_seen_at`
- **não cria novo registro**

### Frontend (pré-filtro)
Janela: **1 minuto** em memória. Evita múltiplos POSTs para o mesmo erro em curto intervalo.

---

## Rotas backend

### Tenant autenticado
| Método | Rota | Descrição |
|---|---|---|
| POST | `/client-errors` | Registrar erro (tenantId vem do JWT) |

### Super Admin (`cargo === SUPER_ADMIN`)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/super-admin/client-errors` | Listar todos os erros (com filtros + paginação) |
| GET | `/super-admin/client-errors/:id` | Detalhe completo com stack trace |
| POST | `/super-admin/client-errors/:id/link-ticket` | Vincular erro a ticket de suporte |
| GET | `/super-admin/tenants/:tenantId/client-errors` | Erros por tenant |

### Integração com Support Tickets
| Método | Rota | Descrição |
|---|---|---|
| GET | `/super-admin/support/tickets/:id/related-client-errors` | Erros relacionados ao ticket (por frontendTraceId + janela de 30 min) |

---

## Tabela criada

### `client_error_reports`

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | uuid | PK |
| `tenant_id` | uuid nullable | Tenant do usuário autenticado |
| `funcionario_id` | uuid nullable | ID do usuário autenticado |
| `funcionario_email` | varchar(255) | Email do usuário |
| `funcionario_nome` | varchar(255) | Nome do usuário |
| `role` | varchar(64) | Cargo (ADMIN, GARCOM, etc.) |
| `support_ticket_id` | uuid nullable | Ticket vinculado manualmente |
| `route` | varchar(512) | Pathname da tela |
| `url` | text | URL completa (sanitizada) |
| `message` | text | Mensagem do erro |
| `stack` | text | Stack trace |
| `component` | varchar(255) | Componente React (ErrorBoundary) |
| `severity` | varchar(32) | `info` \| `warning` \| `error` \| `critical` |
| `error_type` | varchar(128) | Classe do erro (TypeError, etc.) |
| `source` | varchar(64) | Origem do erro |
| `frontend_trace_id` | varchar(128) | ID de correlação frontend |
| `request_id` | varchar(128) | X-Request-Id do backend |
| `api_status_code` | int | HTTP status (para erros de API) |
| `api_url` | text | URL da API chamada |
| `api_method` | varchar(16) | Método HTTP |
| `user_agent` | text | User-agent completo |
| `browser` | varchar(128) | Browser detectado |
| `os` | varchar(128) | OS detectado |
| `metadata` | jsonb | Dados extras sanitizados |
| `occurrence_count` | int | Contagem de deduplicação |
| `first_seen_at` | timestamp | Primeira ocorrência |
| `last_seen_at` | timestamp | Última ocorrência |

**Índices:** `tenant_id`, `support_ticket_id`, `frontend_trace_id`, `severity`, `route`, `created_at`, `last_seen_at`

---

## Integração com tickets

Ao abrir um ticket na tela Super Admin (`/super-admin/suporte`), a seção **Erros relacionados** carrega automaticamente:

1. Erros com o mesmo `frontendTraceId` do ticket
2. Erros do mesmo `tenantId` nos últimos 30 minutos

Ambos são mesclados e exibidos sem duplicatas.

O Super Admin também pode vincular manualmente um erro a um ticket via:
- Tela `/super-admin/erros` → botão "Vincular a ticket"
- API `POST /super-admin/client-errors/:id/link-ticket`

---

## Página Super Admin

**Rota:** `/super-admin/erros`

**Funcionalidades:**
- Lista de erros recentes com severidade, mensagem, rota, fonte, ocorrências, última vez
- Filtros: severidade, rota, tenant ID, trace ID, busca livre por texto
- Detalhe com stack trace (estilo terminal), metadados, informações do usuário
- Vincular erro a ticket de suporte
- Acesso via menu lateral "Erros Frontend" (ícone Bug)

---

## Como testar manualmente

```bash
# 1. Autenticar como tenant (ADMIN)
# POST /auth/login

# 2. Disparar erro de teste
# No console do navegador em /dashboard:
# throw new Error("Erro de teste manual")
# → ErrorBoundary captura e envia para /client-errors

# 3. Verificar no Super Admin
# GET /super-admin/client-errors → deve listar o erro

# 4. Ver detalhe
# GET /super-admin/client-errors/:id → stack trace completo

# 5. Vincular ao ticket
# POST /super-admin/client-errors/:id/link-ticket
# { "ticketId": "<uuid-do-ticket>" }

# 6. Ver erros relacionados no ticket
# GET /super-admin/support/tickets/:ticketId/related-client-errors

# 7. Testar deduplicação
# Disparar o mesmo erro 3x em menos de 10 minutos
# → occurrence_count deve incrementar, não criar 3 registros

# 8. Testar sanitização
# Criar erro com URL contendo ?token=abc123
# → backend deve salvar com ?token=REDACTED
```

---

## Riscos restantes

- **Erros pré-autenticação**: `setupGlobalClientErrorHandlers` está ativo no layout protegido. Erros na página de login ou em rotas públicas **não são capturados** (usuário não autenticado = sem JWT = sem envio).
- **Rate limit backend**: não há rate limit específico para `POST /client-errors`. Em loops de erro, pode gerar muitas requisições — a deduplicação mitiga mas não elimina completamente.
- **Stack trace ofuscado**: em produção com Turbopack/minificação, o stack pode não ser legível. Requer source maps configurados separadamente.
- **Erros SSR**: erros em Server Components não são capturados pelo `ErrorBoundary` (que é client-side). Esses erros precisam de monitoramento Sentry no servidor.
- **Notificação**: Super Admin não recebe alerta automático ao surgir erro `critical`. Requer Etapa futura.

---

## Próximas melhorias

1. Rate limit específico para `POST /client-errors` (ex: 60 req/min por tenant).
2. Alerta automático para Super Admin quando `severity = critical`.
3. Source maps em produção para stack trace legível.
4. Captura de erros SSR via Sentry ou logger server-side.
5. Correlação automática com session replay (ex: LogRocket, Sentry Sessions).
6. Widget flutuante "Reportar + contexto de erro" quando ErrorBoundary captura.
