# Relatório Sprint 2.6.2 — Correção R5: Pedido Autenticado em Comanda Fechada

**Data:** 2026-06-23
**Classificação:** [BUG FUNCIONAL] [SEGURANÇA OPERACIONAL] [E2E] [CORREÇÃO CONTROLADA]
**Prioridade:** ALTA
**Resultado:** ✅ Correção aplicada, lint OK, build OK, E2E operacional **32/32** passando, E2E público **22/22** passando

---

## Objetivo

Corrigir o risco R5 identificado após a Sprint 2.6.1:

`POST /pedidos` — rota autenticada — também criava pedidos sem validar se a comanda estava `ABERTA`.

Garantir que:
- `POST /pedidos` com comanda `ABERTA` continua criando pedido (`201`).
- `POST /pedidos` com comanda `FECHADA` retorna `400`.
- `POST /pedidos` com comanda `PAGA` retorna `400`.
- A regra de domínio fica consistente entre fluxo público (`POST /pedidos/cliente`) e autenticado (`POST /pedidos`).

---

## Arquivos Auditados

| Arquivo | Escopo |
|---|---|
| `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_1_CORRECAO_R1_COMANDA_FECHADA.md` | Fonte mais recente do R1 corrigido |
| `backend/src/modulos/pedido/pedido.controller.ts` | Rota autenticada `POST /pedidos` |
| `backend/src/modulos/pedido/pedido.service.ts` | Método `create()` e correção prévia em `createFromCliente()` |
| `backend/src/modulos/comanda/entities/comanda.entity.ts` | Enum `ComandaStatus` |
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | E2E com tokens reais por papel |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | Regressão do R1 público |

---

## Fluxo Encontrado

```
GARCOM/ADMIN/GERENTE → POST /pedidos (body: { comandaId, itens })
  → PedidoController.create() [JwtAuthGuard + RolesGuard + EmployeeSessionGuard]
    → PedidoService.create()
      → getTenantId()
      → se tenantId existe:
           this.comandaRepository.findOne({ where: { id: comandaId } })
         senão:
           this.comandaRepository.rawRepository.findOne(...)
      → Validação: comanda existe? ✅
      → Validação: itens não vazio? ✅
      → Validação: comanda.status === ABERTA? ❌ AUSENTE
      → Busca produtos pelo tenant-aware repository
      → Cria itens e pedido herdando tenantId da comanda
      → Salva, invalida cache e emite WebSocket
```

Na rota autenticada normal, `tenantId` vem do JWT/contexto da requisição e o `ComandaRepository.findOne()` aplica o filtro tenant-aware. O problema não era isolamento de tenant, RBAC ou guard: era ausência da regra de estado da comanda.

---

## Causa Raiz

`PedidoService.create()` verificava:
1. Se a comanda existia.
2. Se o pedido tinha itens.
3. Se os produtos existiam.

Mas não verificava `comanda.status`.

Com isso, um usuário autenticado com role permitida (`GARCOM`, `ADMIN` ou `GERENTE`) poderia criar pedido em comanda `FECHADA` ou `PAGA`, reabrindo consumo lógico depois do fechamento financeiro.

---

## Correção Aplicada

Foi adicionada uma guarda condicional em `PedidoService.create()`, logo após a validação de existência da comanda e antes da validação/criação dos itens:

```typescript
if (comanda.status !== ComandaStatus.ABERTA) {
  throw new BadRequestException(
    'Não é possível criar pedidos em uma comanda que não está aberta.',
  );
}
```

A correção é análoga à Sprint 2.6.1, que já havia protegido `PedidoService.createFromCliente()`.

Nenhuma importação nova foi necessária: `BadRequestException` e `ComandaStatus` já existiam no arquivo.

---

## Arquivos Alterados

| Arquivo | Tipo | Mudança |
|---|---|---|
| `backend/src/modulos/pedido/pedido.service.ts` | Produção | Adicionada guarda de status em `create()` |
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | Teste E2E | Adicionados testes com `GARCOM` para comanda `FECHADA` e `PAGA` |
| `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_2_CORRECAO_R5_PEDIDO_AUTENTICADO_COMANDA_FECHADA.md` | Documentação | Este relatório |

---

## Testes Executados

### Lint

```bash
npm run lint
```

Resultado:

```text
0 errors, 159 warnings pré-existentes
```

### Build

```bash
npm run build
```

Resultado:

```text
OK
```

### E2E operacional com papéis reais

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-operacional-papeis-reais --runInBand
```

Resultado final:

```text
PASS test/jornada-operacional-papeis-reais.e2e-spec.ts
Test Suites: 1 passed, 1 total
Tests:       32 passed, 32 total
```

Testes relevantes:

| Teste | Papel | Resultado |
|---|---|---|
| `GARCOM cria pedido com itens na comanda` | GARCOM | `201` |
| `GARCOM não cria pedido em comanda FECHADA (400)` | GARCOM | `400` |
| `GARCOM não cria pedido em comanda PAGA (400)` | GARCOM | `400` |

Nota operacional: a primeira execução na sandbox passou todos os testes (`32 passed`) mas o Jest terminou com `EPERM` ao abrir arquivos em `backend/logs/*.log`. A suíte foi repetida fora da sandbox e passou integralmente.

### E2E público QR

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-publica-qr --runInBand
```

Resultado:

```text
PASS test/jornada-publica-qr.e2e-spec.ts
Test Suites: 1 passed, 1 total
Tests:       22 passed, 22 total
```

Validação de regressão do R1:

| Teste | Resultado |
|---|---|
| `CLIENTE cria pedido público na comanda` | `201` |
| `CLIENTE não cria pedido em comanda FECHADA (R1 corrigido)` | `400` |

---

## Resultado

| Critério | Status |
|---|---|
| `POST /pedidos` em comanda `ABERTA` continua funcionando | ✅ |
| `POST /pedidos` em comanda `FECHADA` retorna `400` | ✅ |
| `POST /pedidos` em comanda `PAGA` retorna `400` | ✅ |
| R1 público não regrediu | ✅ |
| lint passa | ✅ |
| build passa | ✅ |
| `jornada-operacional-papeis-reais` passa | ✅ 32/32 |
| `jornada-publica-qr` passa | ✅ 22/22 |
| relatório criado | ✅ |

---

## Impacto em Produção

Impacto positivo e limitado:
- Impede criação de pedidos autenticados em comandas já encerradas.
- Evita inconsistência financeira após fechamento/pagamento.
- Mantém o comportamento de comanda `ABERTA` inalterado.
- Não altera Docker, `.env`, migrations, banco, tenant guard, RBAC, rotas públicas ou modelo capability URL.

---

## Risco de Regressão

Baixo.

A mudança é uma guarda condicional pura em `PedidoService.create()`, antes de qualquer criação de item/pedido. O fluxo feliz permanece coberto pelo E2E operacional, e os fluxos `FECHADA`/`PAGA` agora têm regressão automatizada com token real de `GARCOM`.

---

## Riscos Remanescentes

| # | Severidade | Descrição | Status |
|---|---|---|---|
| R2 | Média | `PATCH /comandas/:id/ponto-entrega` aceita ponto de entrega de outro tenant | Pendente |
| R3 | Média | `/comandas/:id/public` retorna comanda de qualquer tenant por UUID | Pendente / decisão de produto |
| R4 | Baixa | `PATCH /:id/ponto-entrega` não limpa `mesa` | Pendente |

R1 e R5 estão corrigidos.

---

## Próxima Sprint Recomendada

**Sprint 2.7 — R2/R3/R4**

1. Corrigir ou formalizar o modelo de segurança das rotas públicas por UUID.
2. Para R2, validar que o ponto de entrega pertence ao mesmo tenant da comanda antes de atualizar.
3. Para R3, decidir oficialmente se `/comandas/:id/public` é capability URL por UUID ou se deve exigir `publicAccessToken`.
4. Para R4, se a regra de negócio continuar sendo `Mesa XOR PontoEntrega`, limpar `mesa` ao definir `pontoEntrega`.
