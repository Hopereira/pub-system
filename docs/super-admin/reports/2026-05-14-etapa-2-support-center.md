# Relatório — Etapa 2 — Central de Suporte/Tickets

## 1. Objetivo

Criar um módulo completo de suporte que permite tenants reportarem problemas de forma simples com captura automática de contexto técnico, e que permite o Super Admin atender com contexto suficiente mesmo quando o cliente for leigo.

---

## 2. Arquivos Criados

### Backend
- `backend/src/modulos/support/entities/support-ticket.entity.ts`
- `backend/src/modulos/support/entities/support-ticket-comment.entity.ts`
- `backend/src/modulos/support/entities/support-ticket-event.entity.ts`
- `backend/src/modulos/support/dto/create-support-ticket.dto.ts`
- `backend/src/modulos/support/dto/update-support-ticket.dto.ts`
- `backend/src/modulos/support/dto/create-support-comment.dto.ts`
- `backend/src/modulos/support/dto/list-support-tickets-query.dto.ts`
- `backend/src/modulos/support/support.service.ts`
- `backend/src/modulos/support/support.controller.ts`
- `backend/src/modulos/support/support.module.ts`
- `backend/src/modulos/support/tests/support.spec.ts` — 22 testes

### Frontend
- `frontend/src/lib/support-context.ts`
- `frontend/src/services/supportService.ts`
- `frontend/src/services/superAdminSupportService.ts`
- `frontend/src/app/(protected)/dashboard/suporte/page.tsx`
- `frontend/src/app/(protected)/super-admin/suporte/page.tsx`

### Documentação
- `docs/super-admin/support-center.md`
- `docs/super-admin/reports/2026-05-14-etapa-2-support-center.md` (este arquivo)

---

## 3. Arquivos Alterados

- `backend/src/app.module.ts` — registrado `SupportModule`
- `frontend/src/components/layout/Sidebar.tsx` — adicionado "Reportar Problema" para tenant + "Central de Suporte" para SUPER_ADMIN; importado `LifeBuoy` icon
- `frontend/src/proxy.ts` — merged lógica de proteção `/super-admin` do middleware.ts (que foi removido por conflito com proxy.ts)

---

## 4. Migrations Criadas

- `backend/src/database/migrations/1747400000000-CreateSupportTables.ts`
  - Tabelas: `support_tickets`, `support_ticket_comments`, `support_ticket_events`
  - Índices: tenant_id, status, priority, category, created_at, ticket_id (comments e events)

---

## 5. Entidades Criadas

| Entidade | Tabela | Descrição |
|---|---|---|
| `SupportTicket` | `support_tickets` | Ticket principal com contexto |
| `SupportTicketComment` | `support_ticket_comments` | Mensagens da conversa |
| `SupportTicketEvent` | `support_ticket_events` | Log imutável de eventos |

---

## 6. Rotas Backend Adicionadas

### Tenant
- `POST /support/tickets`
- `GET /support/tickets/my`
- `GET /support/tickets/:id`
- `POST /support/tickets/:id/comments`

### Super Admin
- `GET /super-admin/support/tickets`
- `GET /super-admin/support/tickets/:id`
- `PATCH /super-admin/support/tickets/:id`
- `POST /super-admin/support/tickets/:id/comments`
- `POST /super-admin/support/tickets/:id/assign`
- `POST /super-admin/support/tickets/:id/resolve`
- `POST /super-admin/support/tickets/:id/close`

---

## 7. Telas Frontend Adicionadas

| Rota | Descrição |
|---|---|
| `/dashboard/suporte` | Tenant: lista tickets, abre novo, conversa |
| `/super-admin/suporte` | Super Admin: lista global, filtros, detalhe, ações |

---

## 8. Serviços Frontend Adicionados

| Arquivo | Descrição |
|---|---|
| `supportService.ts` | CRUD tickets + comentários para tenant |
| `superAdminSupportService.ts` | Gestão global de tickets para Super Admin |
| `support-context.ts` | Captura segura de contexto de tela |

---

## 9. Testes Criados

**Arquivo**: `backend/src/modulos/support/tests/support.spec.ts`

**Total: 22 testes**

| Grupo | Casos testados |
|---|---|
| Tenant — createTicket | tenantId do actor; não permite tenantId arbitrário; registra evento ticket_created |
| Tenant — listMyTickets | filtra pelo próprio tenant |
| Tenant — getTicketForTenant | retorna ticket próprio; ForbiddenException para outro tenant; NotFoundException para inexistente; filtra comentários internos |
| Tenant — addCommentByTenant | rejeita em ticket fechado; rejeita para outro tenant |
| Super Admin — listAllTickets | lista todos; filtra por status; filtra por priority; filtra por category |
| Super Admin — updateTicket | altera status e registra evento |
| Super Admin — addCommentBySuperAdmin | cria comentário interno; verifica authorType super_admin |
| Super Admin — resolveTicket | preenche resolvedAt |
| Super Admin — closeTicket | preenche closedAt |
| DTO validation | TICKET_STATUSES, TICKET_PRIORITIES, TICKET_CATEGORIES |

---

## 10. Segurança e LGPD

- `tenantId` nunca vem do body — sempre do JWT autenticado.
- Tenant não acessa ticket de outro tenant (ForbiddenException).
- Super Admin verificado via `cargo === SUPER_ADMIN` + JwtAuthGuard.
- Comentários `internal: true` filtrados na rota tenant.
- Contexto automático: URL, pathname, browser, OS — **sem** cookies, JWT, senha, localStorage.
- Campos de texto com `MaxLength` para prevenir payload abuse.
- Nenhum dado sensível capturado pelo `support-context.ts`.

---

## 11. Validações Executadas

| Comando | Status | Observação |
|---|---|---|
| `backend npx tsc --noEmit` | ✅ PASS | 0 erros |
| `backend npm test` | ✅ PASS | 36 suites, 483 testes |
| `frontend npx tsc --noEmit` | ✅ PASS | 0 erros |
| `frontend npm run build` | ✅ PASS | Build Turbopack completo |

---

## 12. Como Testar Manualmente

Ver [support-center.md — Como Testar Manualmente](../support-center.md#como-testar-manualmente).

---

## 13. Riscos Restantes

- Notificação por email ao tenant quando respondido: **não implementada**.
- SLA por plano: apenas visual (badge "Suporte Prioritário" para ENTERPRISE), sem enforcement.
- Anexos/screenshots: não implementados nesta etapa.
- Atribuição automática entre Super Admins: não implementada.

---

## 14. Próxima Etapa Recomendada

**Etapa 3 — Captura Automática de Erros Frontend e Correlação com Tickets**

Objetivo: capturar erros de runtime JavaScript no frontend, correlacioná-los com o `frontendTraceId` do ticket, e permitir ao Super Admin ver o stack trace completo ao atender um chamado.
