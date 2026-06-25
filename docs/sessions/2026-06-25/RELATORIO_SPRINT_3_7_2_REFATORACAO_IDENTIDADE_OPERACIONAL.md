# Sprint 3.7.2 — Refatoração da Identidade Operacional nos Pedidos

## Objetivo

Implementar a decisão da Sprint 3.7.1: o `garcomId` dos endpoints operacionais de pedido deve ser **derivado exclusivamente do JWT**, eliminando a necessidade de o frontend enviar identidade operacional no corpo da requisição.

## Escopo

- Remover `garcomId` dos DTOs operacionais de pedido.
- Refatorar `PedidoController` para extrair o executor do JWT via `@CurrentUser()`.
- Refatorar `PedidoService` para receber `executorId` como parâmetro separado.
- Remover `garcomId` das chamadas de ação do frontend.
- Atualizar testes unitários e E2E afetados.
- Manter campos de domínio (`retiradoPorGarcomId`, `garcomEntregaId`, `deixadoPorGarcomId`, `criadoPorId`) intactos — eles continuam registrando quem executou a ação.

## O que NÃO mudou

- **Schema do banco de dados:** nenhuma migration.
- **Infraestrutura:** nenhuma alteração em VM, Docker, Redis ou deploy.
- **Endpoints de turno:** `funcionarioId` em check-in/check-out permanece como está (já sobrescrito pelo JWT quando necessário).
- **Ranking/analytics:** `garcomId` usado como filtro ou path parameter permanece inalterado, pois representa consulta, não ação operacional.

## Arquivos Alterados

### Backend

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/modulos/pedido/dto/retirar-item.dto.ts` | Removido `garcomId`; adicionado `observacao` opcional (extensibilidade futura). |
| `backend/src/modulos/pedido/dto/marcar-entregue.dto.ts` | Removido `garcomId`; adicionado `observacao` opcional. |
| `backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts` | Removido `garcomId`; mantido `motivo`. |
| `backend/src/modulos/pedido/dto/create-pedido-garcom.dto.ts` | Removido `garcomId`. |
| `backend/src/modulos/pedido/pedido.controller.ts` | Adicionado `@CurrentUser()` nos endpoints `createPedidoGarcom`, `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue`. Passa `user.id` como `executorId`. |
| `backend/src/modulos/pedido/pedido.service.ts` | Métodos `createPedidoGarcom`, `retirarItem`, `deixarNoAmbiente`, `marcarComoEntregue` agora recebem `executorId` e o usam para validação, auditoria e persistência. |
| `backend/src/modulos/pedido/pedido.service.spec.ts` | Testes atualizados para passar `executorId` explicitamente; DTOs sem `garcomId`. |
| `backend/src/modulos/pedido/pedido.controller.spec.ts` | Testes atualizados para simular `@CurrentUser()` e verificar `executorId` do JWT. |
| `backend/test/deixado-no-ambiente.e2e-spec.ts` | Corpos de requisição sem `garcomId`; novo caso de teste de spoofing que prova que `garcomId` no body é ignorado. |
| `backend/test/posse-entrega.e2e-spec.ts` | Corpos de requisição sem `garcomId`. |
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | Corpos de requisição sem `garcomId`. |

### Frontend

| Arquivo | Alteração |
|---------|-----------|
| `frontend/src/services/pedidoService.ts` | `retirarItem`, `marcarComoEntregue`, `criarPedidoGarcom` não recebem mais `garcomId`. |
| `frontend/src/services/__tests__/pedidoService.test.ts` | Testes atualizados para payloads sem `garcomId`. |
| `frontend/src/app/(protected)/dashboard/gestaopedidos/MapaPedidos.tsx` | Chamadas de `retirarItem` e `marcarComoEntregue` sem `user.id`. |
| `frontend/src/app/(protected)/dashboard/operacional/pedidos-prontos/page.tsx` | Chamadas de `retirarItem` e `marcarComoEntregue` sem `user.id`. |
| `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx` | Chamada de `criarPedidoGarcom` sem `user.id`. |
| `frontend/src/components/pedidos/DeixarNoAmbienteModal.tsx` | Chamada de `deixarNoAmbiente` sem `garcomId`. |

## Decisões de Segurança

- **Anti-spoofing:** o `garcomId` enviado no body é ignorado pelo backend (whitelist do DTO). A autoria real vem do `sub` do JWT.
- **Posse protegida:** as regras de posse (garçom que retira é o mesmo que entrega/deixa no ambiente) continuam válidas e agora usam o executor do JWT.
- **Race condition:** o UPDATE atômico em `retirarItem` continua impedindo que dois garçons retirem o mesmo item simultaneamente.

## Resultados dos Testes

### Backend

- **Build:** `npm --prefix backend run build` ✅
- **Lint nos arquivos modificados:** 19 warnings preexistentes, 0 erros ✅
- **Unit tests:**
  - `pedido.service.spec.ts` ✅ 34 passaram
  - `pedido.controller.spec.ts` ✅ 52 passaram
- **E2E:** não executável neste ambiente porque o banco de testes (127.0.0.1:5433) não está disponível. Todos os E2E afetados foram atualizados para não enviar `garcomId` e devem ser rodados no ambiente com DB de testes.

### Frontend

- **Build:** `npm --prefix frontend run build` ✅
- **Lint:** 162 warnings preexistentes, 0 erros ✅
- **Unit tests:** `pedidoService.test.ts` ✅ 14 passaram

## Comandos para Reproduzir

```bash
# Backend
npm --prefix backend run build
npm --prefix backend test -- pedido.service.spec.ts pedido.controller.spec.ts

# Frontend
npm --prefix frontend run build
npm --prefix frontend test -- pedidoService.test.ts

# E2E (requer DB de testes em 127.0.0.1:5433)
npm --prefix backend run test:e2e -- --testPathPattern='deixado-no-ambiente|posse-entrega|jornada-operacional'
```

## Próximos Passos

1. Executar a suite completa de E2E no ambiente com DB de testes.
2. Validar o fluxo de `DEIXADO_NO_AMBIENTE` ponta a ponta no ambiente de staging.
3. Desbloquear a RC1 após validação E2E.

## Referências

- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_1_AUDITORIA_IDENTIDADE_OPERACIONAL_GARCOM.md`
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_1B_AUDITORIA_NOMENCLATURA_IDENTIDADE.md`
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_RELEASE_READINESS_RC1.md`
