# Relatório Sprint 2.6.1 — Correção R1: Pedido Público em Comanda Fechada

**Data:** 2026-06-23
**Classificação:** [BUG FUNCIONAL] [SEGURANÇA OPERACIONAL] [E2E] [CORREÇÃO CONTROLADA]
**Prioridade:** ALTA
**Resultado:** ✅ Correção aplicada, lint OK, build OK, **22/22 E2E passando**

---

## Objetivo

Corrigir o risco R1 (alta severidade) identificado na Sprint 2.6:
`POST /pedidos/cliente` aceitava criação de pedidos em comanda com status `FECHADA`.

Garantir que:
- Comanda `ABERTA` continua aceitando pedidos (201).
- Comanda `FECHADA` (ou `PAGA`) rejeita novos pedidos (400).
- O comportamento fica protegido por teste E2E automatizado.

---

## Arquivos Auditados

| Arquivo | Escopo |
|---------|--------|
| `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_JORNADA_PUBLICA_QR_E2E.md` | Documentação do R1 |
| `backend/src/modulos/pedido/pedido.controller.ts` | Rota `POST /pedidos/cliente` |
| `backend/src/modulos/pedido/pedido.service.ts` | Método `createFromCliente()` |
| `backend/src/modulos/comanda/comanda.controller.ts` | Rotas públicas de comanda |
| `backend/src/modulos/comanda/comanda.service.ts` | Validações existentes de status |
| `backend/src/modulos/comanda/entities/comanda.entity.ts` | Enum `ComandaStatus` |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | Characterization test do R1 |

---

## Fluxo Encontrado

```
Cliente → POST /pedidos/cliente (body: { comandaId, itens })
  → PedidoController.createFromCliente() [@Public @SkipTenantGuard @SkipRateLimit]
    → PedidoService.createFromCliente()
      → this.comandaRepository.rawRepository.findOne({ where: { id: comandaId } })
      → Validação: comanda existe? ✅
      → Validação: itens não vazio? ✅
      → Validação: comanda.status === ABERTA? ❌ AUSENTE
      → Cria pedido com status FEITO, herda tenantId da comanda
```

---

## Causa Raiz

O método `createFromCliente()` em `pedido.service.ts` (linha 92) carrega a comanda via
`rawRepository.findOne()` e verifica apenas:
1. Se a comanda existe (`NotFoundException` se null).
2. Se a lista de itens não está vazia (`BadRequestException`).

**Não havia verificação do campo `comanda.status`.**

O enum `ComandaStatus` (em `comanda.entity.ts:21`) define:
- `ABERTA = 'ABERTA'`
- `FECHADA = 'FECHADA'`
- `PAGA = 'PAGA'`

O campo `status` é uma coluna simples, já carregada pelo `findOne` — apenas a guarda condicional
estava ausente.

Nota: o método `create()` (rota autenticada, `pedido.service.ts:162`) também carrega a comanda sem
checar status. Porém, rotas autenticadas passam pelo `BaseTenantRepository` com filtro de tenant,
e o fluxo operacional (garçom/caixa) normalmente não opera sobre comandas fechadas. O escopo desta
sprint é exclusivamente a rota pública (`createFromCliente`).

---

## Correção Aplicada

**1 bloco adicionado** — 4 linhas de código de produção em `pedido.service.ts`:

```typescript
// Linha 109 (após a verificação de existência da comanda)
if (comanda.status !== ComandaStatus.ABERTA) {
  throw new BadRequestException(
    'Não é possível criar pedidos em uma comanda que não está aberta.',
  );
}
```

A validação usa:
- `ComandaStatus.ABERTA` — já importado na linha 15 do arquivo.
- `BadRequestException` — já importado na linha 2 do arquivo.

Nenhuma importação nova foi necessária.

---

## Arquivos Alterados

| Arquivo | Tipo | Mudança |
|---------|------|---------|
| `backend/src/modulos/pedido/pedido.service.ts` | **Produção** | +4 linhas: guarda de status em `createFromCliente()` |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | **Teste E2E** | Converteu characterization test R1 de `expect(201)` → `expect(400)` |
| `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_1_CORRECAO_R1_COMANDA_FECHADA.md` | **Documentação** | Este arquivo |

---

## Testes Executados

### Comando
```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-publica-qr --runInBand
```

### Resultado
```
PASS test/jornada-publica-qr.e2e-spec.ts (13.232 s)
Test Suites: 1 passed, 1 total
Tests:       22 passed, 22 total
```

### Testes relevantes para o R1

| Teste | Status | Antes | Depois |
|-------|--------|-------|--------|
| `CLIENTE cria pedido público na comanda` (ABERTA) | ✅ PASS | 201 | 201 |
| `CLIENTE não cria pedido em comanda FECHADA (R1 corrigido)` | ✅ PASS | 201 ⚠️ | 400 ✅ |

### Validação adicional
```
npm run lint   → 0 errors (159 warnings pré-existentes)
npm run build  → OK
```

---

## Resultado

| Critério | Status |
|----------|--------|
| lint passa | ✅ |
| build passa | ✅ |
| jornada-publica-qr verde (22/22) | ✅ |
| Pedido em comanda FECHADA rejeitado (400) | ✅ |
| Pedido em comanda ABERTA funciona (201) | ✅ |
| Relatório gerado | ✅ |

---

## Impacto em Produção

- **Positivo:** impede criação de pedidos em comandas já fechadas/pagas, protegendo a integridade
  financeira (pedidos criados após fechamento não seriam contabilizados nem cobrados).
- **Escopo:** apenas a rota pública `POST /pedidos/cliente`. Rotas autenticadas (`POST /pedidos`)
  não foram alteradas nesta sprint.
- **Mensagem de erro:** `"Não é possível criar pedidos em uma comanda que não está aberta."` —
  retornada como HTTP 400 Bad Request, padrão já usado pelo sistema para validações de negócio.

---

## Risco de Regressão

**Mínimo.**

- A alteração é uma **guarda condicional pura** (if/throw), sem efeito colateral.
- Não altera o fluxo feliz (comanda ABERTA → pedido criado normalmente).
- Não altera consultas, cache, WebSocket, ou qualquer outra parte do pipeline.
- O teste E2E existente (`CLIENTE cria pedido público na comanda`) garante que o fluxo ABERTA
  continua funcional.
- O teste convertido (`CLIENTE não cria pedido em comanda FECHADA`) regride automaticamente se a
  guarda for removida.

---

## Riscos remanescentes (não tratados nesta sprint)

| # | Severidade | Descrição | Referência |
|---|-----------|-----------|-----------|
| R2 | Média | `PATCH /:id/ponto-entrega` aceita ponto de outro tenant | Sprint 2.6 |
| R3 | Média | `/:id/public` retorna comanda de qualquer tenant por UUID | Sprint 2.6 |
| R4 | Baixa | `PATCH /:id/ponto-entrega` não limpa a `mesa` | Sprint 2.6 |
| R5 | Baixa | `POST /pedidos` (rota autenticada) também não checa `comanda.status` | Identificado nesta auditoria |

---

## Próxima Sprint Recomendada

1. **Sprint 2.6.2 (R5):** Adicionar a mesma guarda de status na rota autenticada `create()` do
   `PedidoService` — correção análoga de 1 bloco.
2. **Sprint 2.7:** Tratar R2/R3 — formalizar o modelo de segurança das rotas públicas
   (capability-URL vs. filtro de tenant).
3. **Sprint 2.8:** Jornada Pública de Eventos (`paginaEventoId`/`eventoId`), ainda sem cobertura E2E.
