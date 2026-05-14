# Central de Suporte — Pub System

## Objetivo

Permitir que tenants reportem problemas de forma simples (sem precisar de termos técnicos), e que o Super Admin atenda com contexto técnico suficiente mesmo quando o cliente for leigo.

---

## Fluxo do Tenant

1. Tenant acessa `/dashboard/suporte` ou clica em **Reportar Problema** no menu lateral.
2. Preenche título, categoria, prioridade e descrição opcional.
3. Sistema captura automaticamente: URL da tela, pathname, browser, OS, frontendTraceId.
4. Ticket é criado com `tenantId` do usuário autenticado (não informado pelo frontend).
5. Tenant vê histórico de seus tickets com status e prioridade.
6. Tenant pode abrir detalhes e enviar mensagens na conversa.
7. Comentários marcados como `internal: true` nunca aparecem para o tenant.

---

## Fluxo do Super Admin

1. Super Admin acessa `/super-admin/suporte`.
2. Vê todos os tickets com filtros por status, prioridade, categoria, plano, busca livre.
3. Abre detalhe do ticket: vê contexto técnico capturado, comentários (incluindo internos), histórico de eventos.
4. Pode: alterar status, resolver (preenche `resolvedAt`), fechar (preenche `closedAt`).
5. Pode responder ao tenant ou criar nota interna (invisível ao tenant).
6. Tickets de tenants ENTERPRISE têm badge "Suporte Prioritário".

---

## Rotas Backend

### Tenant (requer JWT autenticado)
| Método | Rota | Descrição |
|---|---|---|
| POST | `/support/tickets` | Abrir ticket |
| GET | `/support/tickets/my` | Listar meus tickets |
| GET | `/support/tickets/:id` | Ver ticket (próprio tenant) |
| POST | `/support/tickets/:id/comments` | Comentar (sem internal) |

### Super Admin (requer JWT com cargo SUPER_ADMIN)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/super-admin/support/tickets` | Listar todos (com filtros + paginação) |
| GET | `/super-admin/support/tickets/:id` | Detalhe completo (com comentários internos) |
| PATCH | `/super-admin/support/tickets/:id` | Alterar status/prioridade/categoria |
| POST | `/super-admin/support/tickets/:id/comments` | Responder ou nota interna |
| POST | `/super-admin/support/tickets/:id/assign` | Atribuir a Super Admin |
| POST | `/super-admin/support/tickets/:id/resolve` | Resolver (preenche resolvedAt) |
| POST | `/super-admin/support/tickets/:id/close` | Fechar (preenche closedAt) |

---

## Tabelas Criadas

### `support_tickets`
Armazena o ticket principal com contexto de tela e metadados.

### `support_ticket_comments`
Mensagens da conversa. Campo `internal: boolean` controla visibilidade ao tenant.

### `support_ticket_events`
Log imutável de eventos: `ticket_created`, `comment_added`, `status_changed`, `assigned`.

---

## Status, Prioridades e Categorias

### Status
`open` → `triage` → `in_progress` → `waiting_customer` / `waiting_internal` → `resolved` → `closed` / `cancelled`

### Prioridades
`low` | `medium` | `high` | `critical`

### Categorias
`login`, `pedidos`, `comandas`, `caixa`, `pagamento`, `websocket`, `cardapio`, `funcionarios`, `relatorios`, `performance`, `erro_tela`, `outro`

---

## Contexto Automático Coletado

| Campo | Origem | Limite |
|---|---|---|
| `url` | `window.location.href` | 2048 chars |
| `pathname` / `route` | `window.location.pathname` | 512 chars |
| `userAgent` | `navigator.userAgent` | 512 chars |
| `browser` | Detectado via regex no UA | — |
| `os` | Detectado via regex no UA | — |
| `frontendTraceId` | `timestamp + random` | — |

---

## Dados que NÃO são Coletados

- Cookies
- Authorization header
- JWT / access_token
- Senha ou campos de formulário sensíveis
- localStorage completo
- sessionStorage completo

---

## Segurança e LGPD

- `tenantId` sempre vem do JWT autenticado (nunca do body do request).
- Tenant não acessa ticket de outro tenant (retorna 403/404).
- Super Admin exige verificação manual de `cargo === SUPER_ADMIN` além do JWT guard.
- Comentários `internal: true` são filtrados na rota `/support/tickets/:id` do tenant.
- Campos de contexto têm limite de tamanho para prevenir payload abuse.
- `metadata` (jsonb) não deve receber dados sensíveis — responsabilidade do frontend.

---

## Como Testar Manualmente

```bash
# 1. Login como tenant (ADMIN de um tenant)
# POST /auth/login → pegar token

# 2. Criar ticket
POST /support/tickets
{ "title": "Não consigo fechar comanda", "category": "comandas", "priority": "high" }

# 3. Listar meus tickets
GET /support/tickets/my

# 4. Login como SUPER_ADMIN
# GET /super-admin/support/tickets → deve aparecer o ticket acima

# 5. Atualizar status
PATCH /super-admin/support/tickets/:id
{ "status": "in_progress" }

# 6. Adicionar nota interna
POST /super-admin/support/tickets/:id/comments
{ "message": "Verificado no banco — comanda sem cliente vinculado.", "internal": true }

# 7. Verificar que nota interna NÃO aparece para tenant
GET /support/tickets/:id → comments sem internal:true

# 8. Resolver
POST /super-admin/support/tickets/:id/resolve
{ "reason": "Resolvido após vincular cliente à comanda" }
```

---

## Riscos Restantes

- **SLA por plano**: `suporte_prioritario` é apenas visual por ora, sem filas ou SLA real.
- **Anexos**: não implementados nesta etapa — deixado para Etapa futura.
- **Notificações push/email**: não implementadas — tenant não recebe email ao ser respondido.
- **Atribuição automática**: não há round-robin de atribuição entre Super Admins.

---

## Próximas Melhorias

1. Notificação por email ao tenant quando Super Admin responder.
2. SLA automático por plano (FREE: 48h, PRO: 24h, ENTERPRISE: 4h).
3. Upload de screenshot/anexo.
4. Widget flutuante "Reportar problema" em todas as telas.
5. Correlação automática com erros capturados (Etapa 3).
