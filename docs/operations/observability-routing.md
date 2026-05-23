# Observabilidade — Roteamento de Eventos

## Regra fundamental

Nem todo erro técnico é auditoria. Cada evento tem um destino correto:

| Destino | O que vai para lá |
|---|---|
| **Auditoria** | Ações administrativas, login, alteração de plano, exportação, hard delete, publicação de status, alteração de slug/configurações, vinculação de ticket |
| **Erros Frontend** (`/super-admin/erros`) | Falhas no navegador ou chamadas de API (`5xx`, `413`, `429`, `window.onerror`, `unhandledrejection`) |
| **Notificações** (`/super-admin/notificacoes`) | Alertas para o Super Admin agir (spike de erros, SLA, backup, 413 recorrente) |
| **Incidentes** (`/super-admin/incidentes`) | Falhas operacionais graves ou recorrentes que precisam de rastreamento e resolução |

---

## Regras por código HTTP

| Status | Ação |
|---|---|
| `401` | Não reporta — fluxo normal de sessão expirada |
| `403` | Não reporta — acesso negado esperado |
| `404` | Não reporta — rota não encontrada esperada |
| `400` / `422` | Não reporta — erro de validação do cliente |
| `413` isolado | Erro Frontend (warning) + Notificação Super Admin |
| `413` recorrente (3+ / 30min / mesmo tenant) | Erro Frontend + Notificação + Incidente `high` |
| `429` | Erro Frontend (warning) |
| `500` / `502` / `503` / `504` | Erro Frontend (error/critical) + Incidente `high` |

---

## Deduplicação

### Frontend (client-side)
- Janela: **1 minuto** por `(message + route + traceId)`
- Implementado em: `frontend/src/lib/client-error-reporter.ts`

### Backend (server-side)
- Erros genéricos: **10 minutos** por `(tenantId + route + message + frontendTraceId)`
- Alertas de notificação: **30 minutos** por `(type + tenantId)`
- Spike de erros: **30 minutos** por `(type + tenantId)`
- 413: **30 minutos** por `(type + tenantId)` — para notificação e incidente
- Implementado em: `backend/src/modulos/client-errors/client-errors.service.ts`

---

## Fluxo do erro 413 (upload de produto)

```
Usuário seleciona imagem grande
  ↓
Frontend valida tamanho (>5MB) → bloqueia, mensagem amigável
  (se passar mesmo assim)
  ↓
Nginx rejeita (>10MB) → 413
  ↓
Interceptor api.ts captura 413
  ↓
reportApiError({ statusCode: 413, ... })
  ↓
POST /client-errors (backend)
  ↓
ClientErrorsService.reportError()
  ├── Salva em client_error_reports
  ├── maybeUpload413Alert()
  │     ├── 1 erro: Notificação warning → /super-admin/notificacoes
  │     └── 3+ erros / 30min: Notificação + Incidente high → /super-admin/incidentes
  └── Timeline do tenant
```

---

## O que NÃO vai para auditoria

- Erros de API (5xx, 413, 429)
- Erros JavaScript no navegador
- Timeouts de rede
- Erros de validação de formulário

A auditoria é um **log forense** — registra **quem fez o quê** em recursos do sistema, não falhas técnicas.

---

## Timezone

- Banco armazena em **UTC**
- Todas as telas Super Admin exibem em **America/Sao_Paulo** (Horário de Brasília)
- Helper: `frontend/src/lib/date-br.ts` → `formatDateTimeBR(date)`
- Telas que usam o helper: `auditoria`, `erros`, `notificacoes`, `incidentes`
