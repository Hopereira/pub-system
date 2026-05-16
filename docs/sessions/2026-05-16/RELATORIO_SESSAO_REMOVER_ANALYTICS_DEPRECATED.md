# Relatório de Sessão — Remoção de Rotas Deprecated do AnalyticsController

**Data:** 2026-05-16  
**Status:** ✅ CONCLUÍDO

---

## Objetivo

Remover fisicamente as rotas deprecated duplicadas do `AnalyticsController`, mantendo os endpoints canônicos exclusivamente no `PedidoAnalyticsController`.

---

## Base

- Auditoria: `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_RELATORIOS_ADMIN.md`
- Correção anterior: `docs/sessions/2026-05-16/RELATORIO_SESSAO_RELATORIOS_ADMIN_PENDENCIAS.md`

---

## Auditoria pré-remoção (FASE 1)

### Mapeamento de rotas por controller

| Endpoint | `AnalyticsController` | `PedidoAnalyticsController` | Ação |
|---|---|---|---|
| `GET /analytics/pedidos/relatorio-geral` | ✅ sim (deprecated — delegava) | ✅ sim (canônico) | **Removido do `AnalyticsController`** |
| `GET /analytics/pedidos/tempos` | ✅ sim (deprecated — delegava) | ✅ sim (canônico) | **Removido do `AnalyticsController`** |
| `GET /analytics/garcons/performance` | ✅ sim | ❌ não | Mantido |
| `GET /analytics/ambientes/performance` | ✅ sim | ❌ não | Mantido |
| `GET /analytics/produtos/mais-vendidos` | ✅ sim | ❌ não | Mantido |
| `GET /analytics/garcons/ranking` | ✅ sim | ❌ não | Mantido |
| `GET /analytics/garcons/:id/estatisticas` | ✅ sim | ❌ não | Mantido |

### Uso no frontend

- `analyticsService.ts` chama `/analytics/pedidos/relatorio-geral` → continua servido pelo `PedidoAnalyticsController`
- `analyticsService.ts` chama `/analytics/pedidos/tempos` → continua servido pelo `PedidoAnalyticsController`
- Zero impacto no frontend

### Testes

Não havia spec de `AnalyticsController` no projeto. Os testes cobertos são via `pedido-analytics.service.spec.ts` (9 testes) que cobre o service canônico.

---

## Rotas removidas do `AnalyticsController`

| Rota | Motivo | Substituto canônico |
|---|---|---|
| `GET /analytics/pedidos/relatorio-geral` | Duplicada — `PedidoAnalyticsController` responde primeiro (registrado antes no `app.module.ts`) | `PedidoAnalyticsController` |
| `GET /analytics/pedidos/tempos` | Duplicada — mesma razão | `PedidoAnalyticsController` |

---

## Rotas mantidas no `AnalyticsController`

| Rota | Motivo |
|---|---|
| `GET /analytics/garcons/performance` | Único — sem equivalente canônico |
| `GET /analytics/ambientes/performance` | Único — sem equivalente canônico |
| `GET /analytics/produtos/mais-vendidos` | Único — sem equivalente canônico |
| `GET /analytics/garcons/ranking` | Único — sem equivalente canônico |
| `GET /analytics/garcons/:id/estatisticas` | Único — sem equivalente canônico |

---

## Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `backend/src/modulos/analytics/analytics.controller.ts` | Removidos: import `PedidoAnalyticsService`, import `FiltroRelatorioDto`, injeção no construtor, métodos `getRelatorioGeral` e `getTemposPedidos` e seus comentários @deprecated |
| `backend/src/modulos/pedido/pedido-analytics.controller.ts` | Comentário atualizado — removida referência à duplicidade/conflito resolvido |
| `backend/src/modulos/analytics/analytics.module.ts` | Comentário atualizado — `PedidoAnalyticsService` não é mais mencionado como dependency da delegação |

---

## Validações backend

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ Sucesso |
| `npx jest --testPathPattern=pedido-analytics` | ✅ 9/9 |
| `npx jest --no-coverage` (suite completa) | ✅ **690/690** (46 suites) |

---

## Validações frontend

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ Sucesso |

---

## Estado final

- `GET /analytics/pedidos/relatorio-geral` → exclusivamente via `PedidoAnalyticsController`
- `GET /analytics/pedidos/tempos` → exclusivamente via `PedidoAnalyticsController`
- `AnalyticsController` mantém apenas 5 endpoints únicos sem equivalente canônico
- Duplicidade física eliminada
- Zero migration criada
- Zero auth alterada
- Tenant isolation preservada
- `Feature.ANALYTICS` preservada

---

## Riscos residuais

- `AnalyticsService` ainda é usado pelos 5 endpoints únicos do `AnalyticsController` — remoção futura só faz sentido se esses endpoints forem migrados para controllers canônicos específicos
- `GET /analytics/garcons/ranking` e `GET /analytics/garcons/:id/estatisticas` permitem `GARCOM` além de `ADMIN`/`GERENTE` — diferença de permissão intencional, não alterada
