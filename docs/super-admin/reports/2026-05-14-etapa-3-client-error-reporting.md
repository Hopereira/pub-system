# Relatório — Etapa 3 — Captura Automática de Erros Frontend

## 1. Objetivo

Criar uma camada de observabilidade frontend para capturar erros JavaScript automaticamente (runtime, promises rejeitadas, erros React, erros de API 5xx), enviar ao backend de forma segura, correlacionar com tickets de suporte existentes, e permitir ao Super Admin visualizar e gerenciar esses erros com contexto técnico completo.

---

## 2. Arquivos criados

### Backend
- `backend/src/modulos/client-errors/entities/client-error-report.entity.ts`
- `backend/src/modulos/client-errors/dto/create-client-error-report.dto.ts`
- `backend/src/modulos/client-errors/dto/list-client-errors-query.dto.ts`
- `backend/src/modulos/client-errors/client-errors.service.ts`
- `backend/src/modulos/client-errors/client-errors.controller.ts`
- `backend/src/modulos/client-errors/client-errors.module.ts`
- `backend/src/modulos/client-errors/tests/client-errors.spec.ts` — 15 testes

### Frontend
- `frontend/src/lib/client-error-reporter.ts` — reporter principal + sanitize + dedupe
- `frontend/src/components/ErrorBoundary.tsx` — React Error Boundary com UI amigável
- `frontend/src/components/ErrorMonitoringInit.tsx` — client component para `setupGlobalClientErrorHandlers`
- `frontend/src/services/superAdminClientErrorService.ts` — serviço Super Admin
- `frontend/src/app/(protected)/super-admin/erros/page.tsx` — tela Super Admin de erros

### Documentação
- `docs/super-admin/client-error-reporting.md`
- `docs/super-admin/reports/2026-05-14-etapa-3-client-error-reporting.md` (este arquivo)

---

## 3. Arquivos alterados

- `backend/src/app.module.ts` — registrado `ClientErrorsModule`
- `backend/src/modulos/support/support.controller.ts` — injetado `ClientErrorsService`; adicionado endpoint `GET /super-admin/support/tickets/:id/related-client-errors`
- `backend/src/modulos/support/support.module.ts` — importado `ClientErrorsModule`
- `frontend/src/app/(protected)/layout.tsx` — adicionado `<ErrorBoundary>` e `<ErrorMonitoringInit />`
- `frontend/src/services/api.ts` — adicionado `reportApiError` para erros 5xx no interceptor de response
- `frontend/src/components/layout/Sidebar.tsx` — adicionado "Erros Frontend" com ícone `Bug` para SUPER_ADMIN
- `frontend/src/app/(protected)/super-admin/suporte/page.tsx` — adicionada seção "Erros relacionados" no detalhe do ticket

---

## 4. Migrations criadas

- `backend/src/database/migrations/1747500000000-CreateClientErrorReports.ts`
  - Tabela: `client_error_reports`
  - 7 índices: `tenant_id`, `support_ticket_id`, `frontend_trace_id`, `severity`, `route`, `created_at`, `last_seen_at`

---

## 5. Entidades criadas

| Entidade | Tabela | Descrição |
|---|---|---|
| `ClientErrorReport` | `client_error_reports` | Registro de erro frontend com contexto completo |

---

## 6. Rotas backend adicionadas

### Tenant autenticado
| Método | Rota | Descrição |
|---|---|---|
| POST | `/client-errors` | Registrar erro (tenantId do JWT) |

### Super Admin
| Método | Rota | Descrição |
|---|---|---|
| GET | `/super-admin/client-errors` | Listar com filtros e paginação |
| GET | `/super-admin/client-errors/:id` | Detalhe com stack trace |
| POST | `/super-admin/client-errors/:id/link-ticket` | Vincular a ticket |
| GET | `/super-admin/tenants/:tenantId/client-errors` | Erros por tenant |
| GET | `/super-admin/support/tickets/:id/related-client-errors` | Erros relacionados ao ticket |

---

## 7. Telas frontend adicionadas

| Rota | Descrição |
|---|---|
| `/super-admin/erros` | Lista de erros com filtros, detalhe, stack trace, vincular ticket |

---

## 8. Integração com suporte

- Ao abrir um ticket no painel Super Admin, a seção **Erros relacionados** carrega automaticamente:
  1. Erros com o mesmo `frontendTraceId` do ticket
  2. Erros do mesmo `tenantId` nos últimos 30 minutos
- Deduplicação por `frontendTraceId` na listagem mesclada
- Botão "Reportar problema" no `ErrorBoundary` redireciona para `/dashboard/suporte?traceId=...` para facilitar correlação

---

## 9. Segurança e LGPD

| Proteção | Implementação |
|---|---|
| `tenantId` do JWT, nunca do body | `client-errors.service.ts` linha 63 |
| Tenant não acessa erro de outro tenant | `listByTenant` sempre filtra por `tenantId` |
| Super Admin verificado manualmente | `checkSA(user)` em cada método |
| URLs sanitizadas | `sanitizeUrl()` remove params sensíveis |
| Textos com tokens mascarados | `maskSensitiveTokensInText()` |
| Metadata bloqueada por chaves | `sanitizeMetadata()` — 10 chaves bloqueadas |
| Sem cookies/JWT/senha coletados | `client-error-reporter.ts` — captura mínima documentada |
| Erros de `/client-errors` não reportados | `SKIP_URLS` no reporter — evita loop infinito |
| Erros de AbortError ignorados | `onunhandledrejection` verifica mensagem |
| Erros 401/403/404/422/429 não reportados | `reportApiError` lista `skipStatuses` |

---

## 10. Testes criados

**Arquivo:** `backend/src/modulos/client-errors/tests/client-errors.spec.ts`

**Total: 15 testes**

| Grupo | Caso |
|---|---|
| reportError | Usa tenantId do actor, não do body |
| reportError | Ignora tenantId arbitrário (body não tem campo) |
| reportError | Sanitiza URL com token nos query params |
| reportError | Sanitiza apiUrl com access_token |
| reportError | Deduplica erro nos últimos 10 minutos |
| reportError | Trunca message acima de 2000 chars |
| listAll | Lista todos os erros sem filtro de tenant |
| listAll | Filtra por severity |
| listAll | Filtra por frontendTraceId |
| listAll | Filtra por tenantId (listByTenant) |
| linkToTicket | Vincula erro a ticket do mesmo tenant |
| linkToTicket | Não vincula a ticket de outro tenant (ForbiddenException) |
| linkToTicket | Lança NotFoundException para ID inválido |
| Segurança | tenant não acessa erro global sem filtro de tenantId |
| Segurança | getOne retorna NotFoundException para id inválido |

---

## 11. Validações executadas

| Comando | Status | Observação |
|---|---|---|
| `backend npx tsc --noEmit` | ✅ PASS | 0 erros |
| `backend npm test` | ✅ PASS | 37 suites, 498 testes |
| `frontend npx tsc --noEmit` | ✅ PASS | 0 erros |
| `frontend npm run build` | ✅ PASS | Build Turbopack completo |

---

## 12. Como testar manualmente

Ver [client-error-reporting.md — Como testar manualmente](../client-error-reporting.md#como-testar-manualmente).

---

## 13. Riscos restantes

- Erros pré-autenticação (login page, rotas públicas) não são capturados — usuário sem JWT
- Rate limit específico para `POST /client-errors` não implementado (deduplicação mitiga)
- Stack trace pode ser ilegível em produção sem source maps configurados
- Erros em Server Components (SSR) não são capturados pelo ErrorBoundary client-side
- Alertas automáticos para `critical` não implementados

---

## 14. Próxima etapa recomendada

**Etapa 4 — Timeline Operacional do Tenant**

Objetivo: criar uma linha do tempo unificada por tenant juntando:
- Tickets de suporte criados e atualizados
- Erros frontend registrados
- Ações do Super Admin (comentários, resoluções)
- Eventos importantes (onboarding, mudança de plano, pagamentos)

Endpoint sugerido: `GET /super-admin/tenants/:id/timeline`

Interface sugerida: `/super-admin/tenants/:id` com aba Timeline.
