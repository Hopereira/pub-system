# Timeline Operacional do Tenant

## Objetivo

Fornecer uma linha do tempo unificada por tenant para o Super Admin entender rapidamente tudo que aconteceu com um cliente: tickets criados, erros frontend registrados, ações do suporte, mudanças de plano, suspensões, reativações, reset de senha e notas manuais — em ordem cronológica, com severidade visual e contexto do ator.

---

## O que a timeline resolve

| Pergunta | Resposta na timeline |
|---|---|
| O que aconteceu? | Campo `title` + `type` |
| Quando aconteceu? | Campo `createdAt` |
| Quem fez? | Campos `actorType`, `actorEmail`, `actorName` |
| Qual tela estava envolvida? | Campo `sourceRoute` |
| Houve erro frontend? | Tipo `client_error_reported`, `sourceId` → `client_error_reports.id` |
| Houve ticket? | Tipo `support_ticket_*`, `sourceId` → `support_tickets.id` |
| Houve ação do Super Admin? | `actorType = 'super_admin'` |

---

## Tipos de eventos

### Tenant
| Tipo | Descrição | Severidade padrão |
|---|---|---|
| `tenant_created` | Tenant provisionado | `info` |
| `tenant_updated` | Nome/CNPJ alterado | `info` |
| `tenant_suspended` | Tenant suspenso | `warning` |
| `tenant_reactivated` | Tenant reativado | `success` |
| `tenant_plan_changed` | Plano alterado | `info` |
| `tenant_soft_deleted` | Tenant desativado (soft delete) | `error` |
| `tenant_hard_delete_requested` | Hard delete solicitado | `error` |
| `tenant_hard_deleted` | Hard delete executado | `critical` |

### Admin
| Tipo | Descrição | Severidade padrão |
|---|---|---|
| `admin_password_reset` | Senha do admin resetada | `warning` |
| `password_link_generated` | Link de senha gerado | `info` |
| `welcome_email_resent` | E-mail de boas-vindas reenviado | `info` |
| `empresa_updated` | Dados da empresa atualizados | `info` |

### Suporte
| Tipo | Descrição | Severidade padrão |
|---|---|---|
| `support_ticket_created` | Ticket criado pelo tenant | `info` / `warning` / `error` |
| `support_ticket_updated` | Ticket atualizado | `info` |
| `support_ticket_commented` | Tenant respondeu ao ticket | `info` |
| `support_ticket_resolved` | Ticket resolvido | `success` |
| `support_ticket_closed` | Ticket fechado | `info` |

### Erros Frontend
| Tipo | Descrição | Severidade padrão |
|---|---|---|
| `client_error_reported` | Novo erro frontend registrado | `warning` / `error` / `critical` |
| `client_error_linked_to_ticket` | Erro vinculado a ticket manualmente | `info` |

### Pagamentos
| Tipo | Descrição |
|---|---|
| `payment_failed` | Pagamento falhou |
| `payment_succeeded` | Pagamento aprovado |
| `payment_status_changed` | Status de pagamento alterado |

### Backup
| Tipo | Descrição |
|---|---|
| `backup_warning` | Alerta de backup |
| `backup_failed` | Backup falhou |
| `backup_completed` | Backup concluído |

### Outros
| Tipo | Descrição |
|---|---|
| `manual_note` | Nota manual adicionada pelo Super Admin |

---

## Severidades

| Valor | Cor visual | Uso |
|---|---|---|
| `info` | Azul | Eventos neutros, mudanças normais |
| `success` | Verde | Ações positivas (reativar, resolver ticket) |
| `warning` | Âmbar | Atenção (suspensão, reset de senha, erros warning) |
| `error` | Vermelho | Problemas (soft delete, erros frontend error) |
| `critical` | Roxo | Crítico (hard delete, erros frontend critical) |

---

## Rotas backend

| Método | Rota | Descrição |
|---|---|---|
| GET | `/super-admin/tenants/:id/timeline` | Listar eventos com filtros e paginação |
| POST | `/super-admin/tenants/:id/timeline/manual-note` | Adicionar nota manual |

### Filtros disponíveis (GET)
- `type` — tipo de evento
- `severity` — severidade
- `source` — origem (`support`, `client_errors`, `manual`, etc.)
- `dateFrom` / `dateTo` — intervalo de datas (ISO 8601)
- `search` — busca em `title` e `description`
- `page` / `limit` (máx 100)

### Body para nota manual (POST)
```json
{
  "title": "Cliente ligou sobre erro no caixa",
  "description": "Relato de travamento ao fechar comanda 123 às 19h.",
  "severity": "info"
}
```

---

## Tabela criada

### `tenant_timeline_events`

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | uuid | PK |
| `tenant_id` | uuid NOT NULL | Tenant do evento |
| `type` | varchar(64) | Tipo do evento |
| `severity` | varchar(32) | Severidade (default: `info`) |
| `title` | varchar(255) | Título curto do evento |
| `description` | text nullable | Descrição detalhada |
| `actor_type` | varchar(32) nullable | `tenant` \| `super_admin` \| `system` |
| `actor_id` | uuid nullable | ID do ator |
| `actor_email` | varchar(255) nullable | Email do ator |
| `actor_name` | varchar(255) nullable | Nome do ator |
| `source` | varchar(64) nullable | Origem (`support`, `client_errors`, `manual`) |
| `source_id` | uuid nullable | ID do objeto de origem (ticket, erro, etc.) |
| `source_route` | varchar(512) nullable | Rota da tela envolvida |
| `request_id` | varchar(128) nullable | X-Request-Id |
| `frontend_trace_id` | varchar(128) nullable | ID de correlação frontend |
| `metadata` | jsonb nullable | Dados extras sanitizados |
| `created_at` | timestamp | Criação |
| `updated_at` | timestamp | Atualização |

**Índices:** `tenant_id`, `type`, `severity`, `source`, `source_id`, `frontend_trace_id`, `created_at`

---

## Integrações

### Support Tickets

`SupportService` chama `TenantTimelineService.recordEvent()` para:

| Ação | Tipo registrado |
|---|---|
| `createTicket()` | `support_ticket_created` |
| `addCommentByTenant()` | `support_ticket_commented` |
| `resolveTicket()` | `support_ticket_resolved` |
| `closeTicket()` | `support_ticket_closed` |

Se `recordEvent()` falhar (banco indisponível), o ticket continua funcionando — chamada é fire-and-forget via `try/catch` no `TenantTimelineService`.

### Client Errors

`ClientErrorsService` chama `TenantTimelineService.recordEvent()` para:

| Ação | Tipo registrado | Condição |
|---|---|---|
| `reportError()` — novo erro | `client_error_reported` | Apenas quando erro **novo** é criado (não deduplicado) |
| `linkToTicket()` | `client_error_linked_to_ticket` | Sempre que vinculação ocorre |

Erros deduplicados (que apenas incrementam `occurrence_count`) **não geram evento de timeline** para evitar spam.

### Super Admin actions

`SuperAdminService` chama `TenantTimelineService.recordEvent()` para:

| Método | Tipo registrado |
|---|---|
| `suspendTenant()` | `tenant_suspended` |
| `reactivateTenant()` | `tenant_reactivated` |
| `changeTenantPlan()` | `tenant_plan_changed` |
| `updateTenant()` | `tenant_updated` |
| `resetAdminPassword()` | `admin_password_reset` |
| `deleteTenant()` (soft) | `tenant_soft_deleted` |

Audit log **não é substituído** — timeline é complementar. Audit log registra "quem mudou qual dado"; timeline registra "o que aconteceu com o tenant ao longo do tempo".

---

## Segurança e LGPD

| Proteção | Implementação |
|---|---|
| Somente SUPER_ADMIN | `checkSA(user)` em todos os endpoints do controller |
| Tenant comum não acessa | Sem rota pública — apenas `/super-admin/...` |
| Metadata sanitizada | Chaves bloqueadas: `password`, `senha`, `token`, `access_token`, `refresh_token`, `authorization`, `cookie`, `cookies`, `secret`, `jwt` |
| Máx 20 chaves na metadata | `sanitizeMetadata()` limita iteração |
| Valores truncados a 500 chars | Evita payloads excessivos |
| Título truncado a 255 chars | `input.title.substring(0, 255)` |
| Falha não quebra fluxo | `recordEvent()` usa `try/catch` interno — nunca lança exceção |
| Sem senha salva | `admin_password_reset` registra `adminEmail` + `reason`, nunca o hash |
| Sem JWT salvo | Bloqueado na sanitização de metadata |
| Stack trace não salvo | Timeline não recebe stack — apenas `message` resumida |

---

## Como testar manualmente

```bash
# 1. Abrir TenantDetailsModal no painel Super Admin
# http://app.pubsystem.com.br/super-admin/tenants

# 2. Clicar na aba "Timeline"
# → deve carregar lista cronológica de eventos

# 3. Adicionar nota manual
# Clicar em "Nota manual" → preencher título → salvar
# → evento manual_note deve aparecer na lista

# 4. Verificar evento de ticket
# Criar um ticket como tenant
# Abrir TenantDetailsModal → Timeline
# → deve aparecer support_ticket_created

# 5. Verificar evento de erro frontend
# Disparar erro: throw new Error("Teste timeline") no console
# Abrir TenantDetailsModal → Timeline
# → deve aparecer client_error_reported

# 6. Verificar evento de suspensão
# Na aba Ações → Suspender tenant
# → deve aparecer tenant_suspended na timeline

# 7. Testar filtros
# Filtrar por severity=warning → apenas eventos warning/error/critical devem sumir
# Filtrar por type=manual_note → apenas notas manuais

# 8. Testar sanitização
# Adicionar nota com metadata contendo "token"
# POST /super-admin/tenants/:id/timeline/manual-note
# { "title": "Teste", "description": "ok" }
# → metadata não deve conter campos sensíveis

# 9. Testar que falha não quebra fluxo principal
# Verificar que se timeline DB estiver fora, ticket ainda é criado normalmente
```

---

## Riscos restantes

- **Não há paginação infinita**: eventos antigos ficam acessíveis mas requerem paginação manual — sem scroll infinito automático no modal.
- **Sem filtro de data no UI**: os filtros de `dateFrom`/`dateTo` existem no backend mas não estão expostos na UI do modal (apenas type/severity/search).
- **Eventos pré-Etapa 4**: eventos anteriores à implantação desta etapa não existem na timeline — é uma linha do tempo a partir do momento do deploy.
- **Hard delete apaga timeline**: ao executar hard delete, os eventos de timeline do tenant são apagados junto com todos os dados (sem foreign key — mas o `tenant_id` deixa de existir). Recomenda-se exportar timeline antes de hard delete.
- **Sem alertas automáticos**: timeline é consultiva — não há notificação automática ao Super Admin quando evento `critical` é registrado.
- **Pagamentos e backup**: os tipos `payment_*` e `backup_*` estão definidos na entidade mas ainda não integrados nos respectivos serviços (etapa futura).

---

## Próximas melhorias

1. Integrar `payment_*` events quando módulo de pagamentos for expandido.
2. Integrar `backup_*` events no serviço de backup.
3. Integrar `tenant_created` no `TenantProvisioningService`.
4. Integrar `empresa_updated`, `password_link_generated`, `welcome_email_resent` nos respectivos endpoints.
5. Adicionar filtro de data no UI do modal.
6. Scroll infinito ou "carregar mais" em vez de paginação por botão.
7. Exportar timeline por tenant (CSV/PDF) antes de hard delete.
8. Alerta automático ao Super Admin para eventos `critical`.
9. Associar `frontend_trace_id` automaticamente a eventos de ticket criados via botão "Reportar problema" do ErrorBoundary.
