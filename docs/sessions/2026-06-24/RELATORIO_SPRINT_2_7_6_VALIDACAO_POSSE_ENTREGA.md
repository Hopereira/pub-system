# RELATÓRIO SPRINT 2.7.6 — Validação de Posse na Entrega

**Data:** 2026-06-24  
**Sprint:** 2.7.6  
**Objetivo:** Enforçar a regra "Garçom que retira → mesmo garçom entrega ou declara cliente não encontrado", prevenir race condition em `retirarItem`, e cobrir tudo com testes E2E.

---

## 1. Contexto

A Sprint 2.7.5 fez a auditoria e identificou três vetores de vulnerabilidade:

| Vetor | Risco identificado |
|---|---|
| `marcarComoEntregue` | Qualquer garçom com turno poderia marcar o item de outro como ENTREGUE |
| `deixarNoAmbiente` | Qualquer garçom poderia declarar "cliente não encontrado" em item que não retirou |
| `retirarItem` | Race condition: dois garçons simultâneos podiam sobrescrever `retiradoPorGarcomId` |

Esta sprint implementou os três patches corretivos e os testes de verificação.

---

## 2. Patches Aplicados

### Patch A — Posse check em `marcarComoEntregue`

**Arquivo:** `backend/src/modulos/pedido/pedido.service.ts`  
**Posição:** após validação de turno, antes do cálculo de `tempoEntregaFinalMinutos`

```typescript
// Valida posse: apenas o garçom que retirou pode marcar como entregue
if (item.retiradoPorGarcomId && item.retiradoPorGarcomId !== dto.garcomId) {
  throw new BadRequestException(
    'Apenas o garçom que retirou o item pode marcar como entregue.',
    { cause: 'POSSE_VIOLADA' },
  );
}
```

**Efeito:** Garçom B não consegue entregar item retirado por Garçom A → HTTP 400.  
**Impacto em ranking/medalhas:** Zero — `retiradoPorGarcomId` não é alterado.

---

### Patch B — UPDATE atômico em `retirarItem`

**Arquivo:** `backend/src/modulos/pedido/pedido.service.ts`  
**Substitui:** `await this.itemPedidoRepository.save(item)` por QueryBuilder com condição atômica

```typescript
const retirarUpdate = await this.itemPedidoRepository.rawRepository
  .createQueryBuilder()
  .update(ItemPedido)
  .set(retirarSetValues)
  .where(
    'id = :id AND status = :status AND retirado_por_garcom_id IS NULL',
    { id: itemPedidoId, status: PedidoStatus.PRONTO },
  )
  .execute();

if (retirarUpdate.affected === 0) {
  throw new BadRequestException(
    'Item não está disponível para retirada. ' +
      'Verifique se outro garçom já o retirou.',
  );
}
```

**Efeito:** A condição `AND retirado_por_garcom_id IS NULL` garante que apenas um garçom "vence" a corrida. O segundo a tentar recebe 400.  
**Verificado pelo teste S5** (race condition simultânea com `Promise.all`).

---

### Patch C — Rewrite de `deixarNoAmbiente`

**Arquivo:** `backend/src/modulos/pedido/pedido.service.ts`  
**Substitui:** corpo completo do método (linhas 825–975 originais)

Mudanças principais:

1. **Pré-condição de status:** item DEVE estar `RETIRADO` (não mais `PRONTO`)
2. **Validação de garçom:** busca `Funcionario` e verifica existência
3. **Validação de turno:** mesmo padrão de `retirarItem`/`marcarComoEntregue`
4. **Valida posse:** `item.retiradoPorGarcomId !== dto.garcomId` → `POSSE_VIOLADA`
5. **Persiste autoria:** `item.deixadoPorGarcomId` e `item.deixadoNoAmbienteEm` (novos campos)
6. **Cria `RetiradaItem`:** auditoria completa com `observacao: 'CLIENTE_NAO_ENCONTRADO: ...'`
7. **WebSocket:** emite para as 3 rooms corretas (`tenant_`, `comanda_`, `public_comanda_`)

---

## 3. Entidade e Migration

### Novos campos em `ItemPedido`

```typescript
@Column({ nullable: true })
deixadoPorGarcomId: string | null;

@Column({ type: 'timestamp', nullable: true })
deixadoNoAmbienteEm: Date | null;
```

### Migration `1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido`

```sql
ALTER TABLE itens_pedido
  ADD COLUMN IF NOT EXISTS deixado_por_garcom_id UUID NULL,
  ADD COLUMN IF NOT EXISTS deixado_no_ambiente_em TIMESTAMP NULL;
```

Migration executada com sucesso em todos os ambientes de teste.

---

## 4. Atualização de DTOs

**`DeixarNoAmbienteDto`** — adicionado campo obrigatório `garcomId`:

```typescript
@IsUUID()
@IsNotEmpty()
garcomId: string;
```

---

## 5. Resultados dos Testes

### Suíte `deixado-no-ambiente.e2e-spec.ts` — 13 testes

| Caso | Descrição | Resultado |
|---|---|---|
| Setup | Cria comanda, pedido e item | ✅ |
| Caso 2 | Sem turno ativo → 400 ao tentar retirar | ✅ |
| Caso 1 | Check-in + retira + deixa no ambiente | ✅ |
| Caso 1 | Valida campos `deixadoPorGarcomId` e `deixadoNoAmbienteEm` | ✅ |
| Caso 1 | 2 registros em `retiradas_itens` (retirada + cliente_nao_encontrado) | ✅ |
| Caso 1 | `ambienteRetiradaId` aponta para ambiente do produto | ✅ |
| Caso 3 | Garçom inexistente → 404 | ✅ |
| Caso 4 | Item não RETIRADO → 400 | ✅ |
| Caso 5 | Ranking não quebra → 200 | ✅ |

### Suíte `posse-entrega.e2e-spec.ts` — 17 testes

| Simulação | Descrição | Resultado |
|---|---|---|
| S1 | João retira + João entrega → 200 | ✅ |
| S2 | João retira + Maria tenta entregar → 400 | ✅ |
| S2 | `retiradoPorGarcomId` intacto após violação | ✅ |
| S2 | `garcomEntregaId` permanece NULL após violação | ✅ |
| S3 | João retira + Maria tenta DEIXADO_NO_AMBIENTE → 400 | ✅ |
| S3 | `deixadoPorGarcomId` permanece NULL após violação | ✅ |
| S4 | João retira + João declara DEIXADO_NO_AMBIENTE → 200 | ✅ |
| S4 | Autoria consistente: mesmo garçom nas duas ações | ✅ |
| S5 | Race condition: apenas um dos dois garçons retira | ✅ |
| S5 | `retiradoPorGarcomId` tem exatamente um detentor | ✅ |
| S5 | Somente 1 registro em `retiradas_itens` | ✅ |

### Suíte existente `jornada-operacional-papeis-reais.e2e-spec.ts` — 32 testes

**Todos passando** — sem regressão nos fluxos existentes.

### Totais consolidados

```
Test Suites: 3 passed, 3 total
Tests:       62 passed, 62 total
```

---

## 6. Verificações de Qualidade

| Check | Resultado |
|---|---|
| `npm run lint` | ✅ 0 errors (163 warnings pré-existentes) |
| `npm run build` | ✅ exit 0 |
| E2E `deixado-no-ambiente` | ✅ 13/13 |
| E2E `posse-entrega` | ✅ 17/17 |
| E2E `jornada-operacional` | ✅ 32/32 |
| 3 suítes em conjunto (isolamento) | ✅ 62/62 |

---

## 7. Análise de Impacto

### Ranking e Medalhas — SEM ALTERAÇÃO

- `AnalyticsService.getRankingGarcons` usa exclusivamente `retiradoPorGarcomId`
- `MedalhaService.calcularEstatisticas` filtra por `retiradoPorGarcomId`
- Nenhum dos patches modifica esse campo após a atribuição inicial
- O campo `garcomEntregaId` não é usado em cálculos de ranking

### SLA — SEM ALTERAÇÃO

- `tempoReacaoMinutos` calculado em `retirarItem` e salvo atomicamente pelo Patch B
- `tempoEntregaFinalMinutos` calculado em `marcarComoEntregue` após o Patch A
- Nenhuma fórmula de SLA foi modificada

### WebSocket — CORRIGIDO

- `deixarNoAmbiente` agora emite para as 3 rooms corretas:
  - `tenant_${tenantId}`
  - `comanda_${tenantId}_${comandaId}`
  - `public_comanda_${tenantId}_${comandaId}`
- Room legada `comanda_${comandaId}` removida do emit

### Auditoria — MELHORADA

- `RetiradaItem` criado tanto em `retirarItem` quanto em `deixarNoAmbiente`
- Campos `deixadoPorGarcomId` e `deixadoNoAmbienteEm` preenchidos
- Rastreabilidade completa: quem retirou + quem declarou "cliente não encontrado"

---

## 8. Arquivos Modificados/Criados

| Arquivo | Tipo | Descrição |
|---|---|---|
| `backend/src/modulos/pedido/pedido.service.ts` | Modificado | Patches A + B + C |
| `backend/src/modulos/pedido/dto/deixar-no-ambiente.dto.ts` | Modificado | Campo `garcomId` adicionado |
| `backend/src/modulos/pedido/entities/item-pedido.entity.ts` | Modificado | Campos `deixadoPorGarcomId` e `deixadoNoAmbienteEm` |
| `backend/src/database/migrations/1751500000000-AddDeixadoNoAmbienteFieldsToItensPedido.ts` | Criado | Migration dos novos campos |
| `backend/test/deixado-no-ambiente.e2e-spec.ts` | Atualizado | Fluxo correto (PRONTO→RETIRADO→DEIXADO_NO_AMBIENTE) |
| `backend/test/posse-entrega.e2e-spec.ts` | Criado | 5 simulações de posse + race condition |
| `docker-compose.yml` | Corrigido | Port mapping `5433:5432` (conflito com Windows PG local) |

---

## 9. Observação de Infraestrutura

Durante a execução dos testes foi identificado um conflito de porta entre o PostgreSQL instalado localmente no Windows (porta 5432) e o container Docker do projeto. O `docker-compose.yml` foi corrigido de `"5432:5432"` para `"5433:5432"`, alinhando com o `backend/.env` que já definia `DB_PORT=5433`.

**Comando para executar os testes E2E localmente:**

```powershell
$env:DB_PORT='5433'; $env:DB_HOST='127.0.0.1'
npx jest --config ./test/jest-e2e.json --testPathPattern="posse-entrega|deixado-no-ambiente|jornada-operacional" --runInBand
```

---

## 10. Conclusão

A regra de negócio **"Garçom que retira → mesmo garçom entrega"** está agora plenamente enforçada em todas as transições de status possíveis:

- `RETIRADO → ENTREGUE`: validado pelo Patch A
- `RETIRADO → DEIXADO_NO_AMBIENTE`: validado pelo Patch C
- `PRONTO → RETIRADO` (concurrent): protegido pelo UPDATE atômico do Patch B

O sistema mantém rastreabilidade completa, sem alterações em ranking, medalhas ou SLA, e sem regressões nos fluxos existentes.
