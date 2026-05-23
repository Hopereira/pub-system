# Fase 4/12 — Notificação ao Cliente Quando o Suporte Responde

**Data:** 2026-05-22  
**Status:** ✅ CONCLUÍDA  
**Testes:** 796/50 (era 783/49 — +13 novos)  
**tsc backend:** 0 erros  
**tsc frontend:** 0 erros  
**Build frontend:** OK  

---

## Objetivo

Notificar o tenant (cliente) sempre que o Super Admin:
1. Adicionar uma resposta pública a um ticket de suporte
2. Marcar o ticket como `resolved`
3. Marcar o ticket como `closed`

---

## Arquivos Criados

| Arquivo | Descrição |
|---|---|
| `backend/src/modulos/support/entities/tenant-support-notification.entity.ts` | Entidade `TenantSupportNotification` |
| `backend/src/database/migrations/1748800000000-CreateTenantSupportNotifications.ts` | Migration PostgreSQL |
| `backend/src/modulos/support/tenant-notification.service.ts` | Serviço com create, list, count, markRead, markAllRead |
| `backend/src/modulos/support/tests/tenant-notification.spec.ts` | 13 testes unitários |

## Arquivos Modificados

| Arquivo | Mudança |
|---|---|
| `backend/src/modulos/support/support.module.ts` | Registra `TenantSupportNotification` e `TenantNotificationService` |
| `backend/src/modulos/support/support.service.ts` | Injeta `TenantNotificationService`; cria notificação + e-mail em `addCommentBySuperAdmin`, `resolveTicket`, `closeTicket` |
| `backend/src/modulos/support/support.controller.ts` | 4 novos endpoints: `GET /support/notifications`, `GET /support/notifications/unread-count`, `PATCH /support/notifications/:id/read`, `PATCH /support/notifications/read-all` |
| `backend/src/common/email/email.service.ts` | Novo método `sendSupportReplyEmail()` com templates HTML para reply/resolved/closed/waiting_customer |
| `backend/src/modulos/support/tests/support.spec.ts` | Mock de `TenantNotificationService` + `sendSupportReplyEmail`; testes de e-mail atualizados |
| `frontend/src/services/supportService.ts` | Interface `TenantSupportNotification`, `TenantNotificationListResult`, 4 métodos: `listNotifications`, `countUnreadNotifications`, `markNotificationRead`, `markAllNotificationsRead` |
| `frontend/src/components/layout/Sidebar.tsx` | Badge vermelho no item "Reportar Problema" com polling de 60s |
| `frontend/src/app/(protected)/dashboard/suporte/page.tsx` | Painel de notificações na list view, highlight de ticket com nova resposta, marcar como lida ao abrir ticket |

---

## Regras de Negócio Implementadas

- **Comentário interno (`dto.internal = true`)** → NÃO gera notificação nem e-mail
- **Comentário público** → notificação `support_reply` + e-mail `reply`
- **Ticket resolvido** (`resolveTicket`) → notificação `support_resolved` + e-mail `resolved`
- **Ticket fechado** (`closeTicket`) → notificação `support_closed` + e-mail `closed`
- **Isolamento multi-tenant** — `markRead` verifica `n.tenantId === tenantId` antes de atualizar; `markAllRead` usa `WHERE tenant_id = :tenantId`
- **Non-blocking** — falhas em `tenantNotification.create()` e `emailService.sendSupportReplyEmail()` são silenciadas com `.catch(() => {})`
- **Sem endpoint público** — todos os endpoints exigem `JwtAuthGuard`
- **Sem exposição de tenantId** — `toSafeDto()` não retorna o campo `tenantId` na resposta da listagem

---

## Endpoints Backend (tenant)

```
GET    /support/notifications              → lista paginada (page, limit)
GET    /support/notifications/unread-count → { count: number }
PATCH  /support/notifications/:id/read    → 204 No Content
PATCH  /support/notifications/read-all    → 204 No Content
```

---

## Frontend

- **Sidebar:** badge vermelho no item "Reportar Problema" (polling 60s via `countUnreadNotifications`)
- **Painel de notificações:** exibido na list view quando há notificações; ícone Bell colorido por severity; fundo azul para não lidas; botão "Marcar todas como lidas"
- **Ticket highlight:** borda azul + anel + indicador "Nova resposta" nos tickets com notificações não lidas
- **Auto mark-read:** ao abrir o detalhe de um ticket, as notificações relacionadas são marcadas como lidas automaticamente

---

## Tabela de Gatilhos

| Ação do Super Admin | Notificação interna | E-mail | Tipo |
|---|---|---|---|
| Comentário público | ✅ | ✅ | `support_reply` / `reply` |
| Comentário interno | ❌ | ❌ | — |
| Ticket resolvido | ✅ | ✅ | `support_resolved` / `resolved` |
| Ticket fechado | ✅ | ✅ | `support_closed` / `closed` |

---

## Validação Final

| Checklist | Status |
|---|---|
| Backend tsc --noEmit | ✅ 0 erros |
| Frontend tsc --noEmit | ✅ 0 erros |
| Frontend npm run build | ✅ OK |
| Jest 796/796 | ✅ 50 suites |
| Isolamento multi-tenant | ✅ verificado em testes |
| Non-blocking (e-mail/notif) | ✅ .catch() em todos os pontos |
| Sem exposição de tenantId | ✅ toSafeDto() |
| Comentário interno não notifica | ✅ if (!dto.internal) |
