# Relatorio - Auditoria PATCH /pedidos/item/:id/retirar retornando 400

**Data:** 2026-06-27
**Escopo:** Auditoria e correcao do fluxo `/pedidos/prontos` -> `/pedidos/item/:id/retirar` -> `/marcar-entregue`.

## Objetivo

Investigar por que itens exibidos como `PRONTO` na tela `/dashboard/operacional/pedidos-prontos` podiam retornar 400 ao executar `PATCH /pedidos/item/:id/retirar`, especialmente o item preso `49d6dab0-0264-4a1f-aa81-53e96c834df0`.

## Documentacao Consultada

| Documento | Motivo |
|---|---|
| `.devin/workflows/protocolo.md` | Ordem obrigatoria: auditar, decidir, medir impacto, alterar, validar. |
| `.devin/workflows/regra-de-ouro.md` | Regras de producao, deploy, tenant e sessao. |
| `docs/architecture/current-system.md` | Arquitetura, fluxo de pedidos e producao. |
| `docs/current/ARQUITETURA.md` | Arquitetura vigente e fluxo operacional. |
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Maquina de estado de `ItemPedido` e regras de posse/turno. |
| `docs/sessions/2026-06-26/AUDITORIA_TECNICA_MODULO_GARCOM.md` | Auditoria recente do modulo garcom. |
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_2_REFATORACAO_IDENTIDADE_OPERACIONAL.md` | Decisao de identidade operacional via JWT. |
| `docs/sessions/2026-06-24/RELATORIO_SPRINT_2_7_2_AUDITORIA_DOMINIO_LOCALIZACAO_ENTREGA.md` | Regras de turno e jornada de entrega. |

## Diagnostico

1. `/turnos/me/status` usava `checkOut: IsNull()`, mas `retirarItem`, `marcarComoEntregue` e fluxos adjacentes ainda usavam `checkOut: null as any`. Isso podia produzir divergencia entre o status exibido no frontend e a validacao interna do service.
2. O UPDATE atomico de `retirarItem` nao filtrava explicitamente `tenant_id`, entao `affected = 0` nao diferenciava concorrencia, status stale e tenant mismatch.
3. O filtro global de excecoes descartava `cause` e qualquer `errorCode`, impedindo o frontend de mostrar/logar a causa real do 400.
4. `/pedidos/prontos` listava itens `PRONTO`, mas nao excluia explicitamente itens ja associados a `retiradoPorGarcomId` nem itens com `tenantId` divergente do pedido.

## Arquivos Modificados

| Arquivo | Alteracao |
|---|---|
| `backend/src/common/filters/http-exception.filter.ts` | Preserva `errorCode` e `cause` no JSON de erro. |
| `backend/src/modulos/pedido/pedido.service.ts` | Adiciona log estruturado de auditoria, codigos de erro especificos, filtro de tenant no UPDATE atomico, `IsNull()` nas validacoes de turno e filtro mais restritivo em `findProntos`. |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | Toast e log passam a usar a mensagem real do backend e incluir `errorCode/cause`. |
| `frontend/src/services/pedidoService.ts` | Logs de erro de `retirarItem` e `marcarComoEntregue` incluem payload real do backend. |

## Codigos de Erro

`retirarItem` agora diferencia:

| Codigo | Causa |
|---|---|
| `ITEM_NOT_READY` | Item nao esta mais `PRONTO`. |
| `ITEM_ALREADY_TAKEN` | Item ja foi retirado por outro garcom. |
| `NO_ACTIVE_SHIFT` | Executor nao possui turno ativo valido. |
| `TENANT_MISMATCH` | Tenant do item diverge do tenant da request. |
| `STALE_READY_ITEM` | Item apareceu como pronto, mas o UPDATE atomico nao afetou linhas. |

## Validacao Online

| Comando | Resultado |
|---|---|
| `GET https://api.pubsystem.com.br/health` | `status: ok`, database `up`. |
| `GET https://api.pubsystem.com.br/health/ready` | `status: ok`, database/redis/bullmq/smtp `up`. |
| `GET https://api.pubsystem.com.br/health/metrics` | 401 sem JWT. |
| `GET https://api.pubsystem.com.br/internal/status` | 401 sem JWT. |

O deploy online esta respondendo e saudavel, mas o commit/hash implantado nao foi confirmavel por endpoint publico. A confirmacao de hash exige credencial JWT operacional ou acesso SSH/CI.

## Testes Realizados

| Teste | Resultado |
|---|---|
| `npm --prefix backend run build` | Passou. |
| `npm --prefix backend test -- pedido.service.spec.ts pedido.controller.spec.ts` | Passou: 94 testes. |
| `npm --prefix frontend run build` | Passou com rede liberada para Google Fonts. |

## Risco Residual

- A causa exata do item preso em producao sera confirmada nos logs estruturados `pedido_item_retirar_audit` apos deploy da correcao e nova tentativa no item `49d6dab0-0264-4a1f-aa81-53e96c834df0`.
- O hash implantado nao foi validado porque endpoints de metadata exigem autenticacao.
