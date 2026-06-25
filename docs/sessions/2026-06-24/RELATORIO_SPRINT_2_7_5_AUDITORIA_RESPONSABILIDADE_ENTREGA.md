# RELATORIO_SPRINT_2_7_5 — Auditoria de Responsabilidade de Entrega e Fechamento Operacional

**Data:** 2026-06-24
**Sprint:** 2.7.5 — Auditoria (somente leitura)
**Tipo:** Auditoria técnica — zero linhas de código alteradas
**Status:** FINALIZADO ✅

---

## Correção de Premissa

Esta auditoria parte da regra de negócio confirmada pelo produto:

```
Garçom retira
↓
Mesmo garçom entrega

Se cliente não encontrado:
  Garçom retira
  ↓
  DEIXADO_NO_AMBIENTE
  ↓
  Cliente busca no local de preparo
```

**Não existe fluxo padrão de transferência entre garçons.**

---

## Arquivos Lidos

| Arquivo | Linhas |
|---------|--------|
| `pedido.service.ts` | 980–1337 (métodos `retirarItem`, `marcarComoEntregue`, `deixarNoAmbiente`) |
| `entities/item-pedido.entity.ts` | 1–133 |
| `analytics/analytics.service.ts` | 1–728 (completo) |
| `medalha/medalha.service.ts` | 1–264 (completo) |
| `pedidos.gateway.ts` | 70–250 (auditoria anterior) |

---

## Perguntas Obrigatórias — Respostas

### Retirada

**1. Quem retira fica registrado?**
SIM.
```ts
// pedido.service.ts:1068
item.retiradoPorGarcomId = dto.garcomId;
item.retiradoEm = agora;
```
Campo `retirado_por_garcom_id` em `itens_pedido` + registro em `retiradas_itens`.

**2. Onde fica registrado?**
Dois locais:
- `itens_pedido.retirado_por_garcom_id` — campo direto no item
- `retiradas_itens` — tabela de histórico com garcomId, ambienteId, retiradoEm, tempoReacaoMinutos

**3. O registro é obrigatório?**
SIM. O DTO `RetirarItemDto` exige `garcomId: UUID` (não optional). O serviço também valida existência do garçom e turno ativo.

**4. Pode ser sobrescrito?**
SIM — race condition presente.
Se dois garçons chamam `retirarItem` no mesmo item ao mesmo tempo, o segundo sobrescreve `retiradoPorGarcomId`. Não existe lock otimista ou verificação de estado `retiradoPorGarcomId != null`. Dois registros também serão inseridos em `retiradas_itens`.

---

### Entrega

**5. Quem entrega fica registrado?**
SIM.
```ts
// pedido.service.ts:1255
item.garcomEntregaId = dto.garcomId;
item.entregueEm = agora;
item.tempoEntregaFinalMinutos = tempoEntregaFinalMinutos;
```

**6. O sistema exige que seja o mesmo garçom?**
**NÃO.**
Não existe nenhuma comparação `dto.garcomId === item.retiradoPorGarcomId` em `marcarComoEntregue`. A única validação é: item em status RETIRADO + garçom existente + turno ativo.

**7. Outro garçom consegue entregar hoje?**
**SIM.** João retira, Maria chama `PATCH /pedidos/item/:id/marcar-entregue` com `garcomId: Maria.id`. O sistema aceita. `garcomEntregaId = Maria`, `retiradoPorGarcomId = João`.

**8. Outro garçom consegue concluir hoje?**
**SIM.** Mesma brecha do item anterior.

---

### Cliente Não Encontrado

**9. Quem pode marcar?**
Qualquer garçom com ID válido e turno ativo. Após Sprint 2.7.4, `dto.garcomId` é obrigatório.

**10. O sistema exige que seja o mesmo garçom?**
**NÃO.** Não existe `dto.garcomId === item.retiradoPorGarcomId` em `deixarNoAmbiente`.

**11. Outro garçom consegue marcar?**
**SIM.** João retira, Maria chama `PATCH /pedidos/item/:id/deixar-no-ambiente` com `garcomId: Maria.id`. O sistema aceita.

**12. Existe validação?**
Apenas: garçom existe + turno ativo + item em status PRONTO. Nenhuma validação de identidade.

---

### Ranking

**13. Ranking usa `retiradoPorGarcomId` ou `garcomEntregaId`?**

**`retiradoPorGarcomId` — exclusivamente.**

```ts
// analytics.service.ts:497-514
const itensRetirados = await this.itemPedidoRepository.find({
  where: { retiradoEm: MoreThanOrEqual(dataInicio) },
  relations: ['retiradoPorGarcom', ...],
});

itensFiltrados.forEach((item) => {
  if (item.retiradoPorGarcom) {
    const key = item.retiradoPorGarcom.id;
    // acumula totalEntregas, tempoReacaoMinutos, tempoEntregaFinalMinutos
  }
});
```

`garcomEntregaId` não é lido em nenhum método de ranking ou estatísticas.

**14. Medalhas usam:**

`retiradoPorGarcomId` — exclusivamente.

```ts
// medalha.service.ts:166-168
const itens = await this.itemPedidoRepository.find({
  where: { retiradoPorGarcomId: garcomId },
});
```

- **VELOCISTA** — `entregasRapidas` = itens onde `retiradoPorGarcomId = garcomId` AND `tempoReacaoMinutos < 2`
- **MARATONISTA** — `entregasHoje` = itens onde `retiradoPorGarcomId = garcomId` AND `retiradoEm` hoje
- **ROOKIE** — `totalEntregas >= 1` via `retiradoPorGarcomId`

`garcomEntregaId` não é referenciado em nenhuma regra de medalha.

**SLA** = `tempoReacaoMinutos < 2` (PRONTO → RETIRADO), atribuído ao `retiradoPorGarcomId`.

**15. Se outro garçom concluir, o ranking fica incorreto?**

**SIM — distorção parcial.**

Cenário: João retira (PRONTO→RETIRADO), Maria entrega (RETIRADO→ENTREGUE).

| Métrica | Atribuição atual | Atribuição correta |
|---------|-----------------|-------------------|
| `totalEntregas` | João ✅ | João ✅ |
| `tempoReacaoMinutos` (PRONTO→RETIRADO) | João ✅ | João ✅ |
| `percentualSLA` (reação < 2min) | João ✅ | João ✅ |
| `tempoEntregaFinalMinutos` (RETIRADO→ENTREGUE) | João ⚠️ | Maria |

João recebe crédito por um tempo que ele não controlou (o tempo foi determinado pelo quanto Maria demorou para encontrar o cliente). Maria recebe zero crédito pelo trabalho de entrega final.

---

### Segurança Operacional

**16. Existe risco de um garçom assumir crédito por entrega de outro?**

**NÃO no ranking atual** — o ranking usa `retiradoPorGarcomId`, então Maria não "rouba" os pontos de João ao entregar. Mas existe inconsistência: `garcomEntregaId` fica registrado como Maria enquanto o ranking credita João, criando dados contraditórios.

**17. Existe risco de sobrescrever autoria?**

**SIM — race condition no `retirarItem`.**

Dois garçons podem chamar `retirarItem` no mesmo item antes de um deles persistir. Não existe:
- Lock pessimista (SELECT FOR UPDATE)
- Lock otimista (campo `version`)
- Verificação `WHERE retiradoPorGarcomId IS NULL`

O segundo `save()` sobrescreve `retiradoPorGarcomId` e cria dois registros em `retiradas_itens`.

**18. Existe risco de fraude operacional?**

**SIM — moderado.**

Cenário de abuso: João retira um item. João encontra o cliente e entrega. João depois convence Maria a chamar `marcarComoEntregue` com `garcomId: Maria.id`. Resultado: João não precisa pagar o crédito da entrega, mas João ainda fica como `retiradoPorGarcomId` no ranking. O efeito no ranking é neutro para João, mas cria dados inconsistentes.

Cenário mais preocupante: Maria pode chamar `marcarComoEntregue` em qualquer item RETIRADO, mesmo sem nunca ter tocado nele, bastando ter turno ativo. Isso pode ser usado para inflar `tempoEntregaFinalMinutos` de outro garçom (aumentar o tempo) ou simplesmente causar inconsistências de auditoria.

---

## Simulações

### S1 — João retira, João entrega
**Resultado: VÁLIDO ✅**

```
retiradoPorGarcomId = João
garcomEntregaId = João
tempoReacaoMinutos → João no ranking
tempoEntregaFinalMinutos → João no ranking
```

Dados consistentes. Ranking correto.

---

### S2 — João retira, Maria tenta entregar
**Resultado: PERMITIDO ⚠️**

O sistema **não bloqueia**. Maria chama `PATCH /pedidos/item/:id/marcar-entregue` com `garcomId: Maria.id`.

Efeito:
```
retiradoPorGarcomId = João       (inalterado)
garcomEntregaId = Maria          (registrado)
tempoEntregaFinalMinutos → João no ranking (distorcido — tempo foi de Maria)
Métricas de Maria = zero crédito
```

**O sistema permite. A regra de negócio é violada silenciosamente.**

---

### S3 — João retira, Maria tenta marcar DEIXADO_NO_AMBIENTE
**Resultado: PERMITIDO ⚠️**

O sistema **não bloqueia**. Maria chama `PATCH /pedidos/item/:id/deixar-no-ambiente` com `garcomId: Maria.id`.

Efeito:
```
retiradoPorGarcomId = João       (inalterado)
deixadoPorGarcomId = Maria       (registrado)
retiradas_itens → observacao: "CLIENTE_NAO_ENCONTRADO" com garcomId=Maria
```

A narrativa fica contraditória: João retirou, Maria declarou cliente não encontrado. Quem estava realmente com o item?

**O sistema permite. A regra de negócio é violada silenciosamente.**

---

### S4 — João retira, cliente não encontrado, item DEIXADO_NO_AMBIENTE, cliente busca
**Resultado: FLUXO COMPLETO DOCUMENTADO**

```
1. Item PRONTO
2. João → retirarItem → item RETIRADO
   retiradoPorGarcomId = João
   retiradoEm = T1

3. João não encontra cliente → deixarNoAmbiente
   deixadoPorGarcomId = João
   deixadoNoAmbienteEm = T2
   item DEIXADO_NO_AMBIENTE
   WebSocket → public_comanda_${tenantId}_${comandaId}

4. Cliente recebe notificação: "Pedido pronto no Ambiente X"
5. Cliente vai buscar o item no local de preparo
6. → Não existe endpoint RETIRADO_PELO_CLIENTE ou status final
   → O item permanece em DEIXADO_NO_AMBIENTE indefinidamente no banco
   → Não há transição para ENTREGUE ou CONCLUIDO
```

**Gap identificado: o status DEIXADO_NO_AMBIENTE é um terminal sem saída.**
O sistema não registra quando (ou se) o cliente efetivamente retirou o item. Não há confirmação de conclusão do fluxo.

---

## Respostas Finais

### O sistema já garante responsabilidade da entrega?
**NÃO.**
Não existe validação `dto.garcomId === item.retiradoPorGarcomId` em `marcarComoEntregue` nem em `deixarNoAmbiente`.

### Existe brecha operacional?
**SIM.**
Qualquer garçom com turno ativo pode marcar como entregue (ou deixar no ambiente) qualquer item com status RETIRADO (ou PRONTO). O sistema não verifica quem retirou.

### Existe risco de fraude de métricas?
**SIM — moderado e indireto.**
`tempoEntregaFinalMinutos` é atribuído ao `retiradoPorGarcomId` mas pode ter sido gerado por outro garçom, distorcendo a métrica de última milha. Race condition em `retirarItem` pode sobrescrever `retiradoPorGarcomId`.

### É necessário lock de posse?
**SIM — para a race condition de `retirarItem`.**
Um lock simples (`WHERE status = 'PRONTO' AND retiradoPorGarcomId IS NULL`) resolve o sobrescrito acidental.

### É necessário campo `assumidoPorGarcomId`?
**NÃO.**
Os campos já existem: `retiradoPorGarcomId` + `garcomEntregaId`. O que falta é uma **validação** em `marcarComoEntregue` e `deixarNoAmbiente` que verifique `dto.garcomId === item.retiradoPorGarcomId`.

---

## Análise de Impacto por Domínio

### Ranking — `getRankingGarcons()` e `getEstatisticasGarcom()`

| Campo lido | Fonte | Observação |
|-----------|-------|-----------|
| `retiradoPorGarcomId` | `itens_pedido` | Usado como chave de agrupamento |
| `tempoReacaoMinutos` | `itens_pedido` | PRONTO→RETIRADO — correto |
| `tempoEntregaFinalMinutos` | `itens_pedido` | RETIRADO→ENTREGUE — atribuído ao `retiradoPorGarcomId`, potencialmente distorcido |
| `garcomEntregaId` | — | **NÃO lido pelo ranking** |
| `tendencia` | — | Hardcoded `'estavel'` — TODO não implementado |
| `medalhas` | — | Array vazio `[]` — TODO não implementado |

### Medalhas — `calcularEstatisticas()` / `verificarRequisitos()`

| Tipo | Métrica usada | Campo base |
|------|--------------|-----------|
| VELOCISTA | `entregasRapidas` (`tempoReacao < 2`) | `retiradoPorGarcomId` |
| MARATONISTA | `entregasHoje` | `retiradoPorGarcomId` |
| ROOKIE | `totalEntregas >= 1` | `retiradoPorGarcomId` |
| PONTUAL | — | **TODO não implementado** |
| MVP | — | **TODO não implementado** |
| CONSISTENTE | — | **TODO não implementado** |

### SLA
SLA = `tempoReacaoMinutos < 2` (PRONTO→RETIRADO). Atribuído ao garçom que retirou. Este campo é imutável após `retirarItem` — não é distorcido por quem faz a entrega.

---

## Próxima Sprint Recomendada

**Sprint 2.7.6 — Validação de Posse na Entrega**

### Objetivo
Garantir que apenas o garçom que retirou o item possa marcá-lo como entregue ou deixar no ambiente, cumprindo a regra de negócio confirmada pelo produto.

### Mudanças mínimas necessárias

#### 1. `marcarComoEntregue` — validação de identidade
```ts
// ADICIONAR após busca do garçom:
if (item.retiradoPorGarcomId && item.retiradoPorGarcomId !== dto.garcomId) {
  throw new BadRequestException(
    `Este item foi retirado por outro garçom. ` +
    `Apenas o garçom que retirou pode marcar como entregue.`,
    { cause: 'POSSE_VIOLADA' }
  );
}
```

#### 2. `deixarNoAmbiente` — validação de identidade
```ts
// ADICIONAR após busca do garçom:
if (item.retiradoPorGarcomId && item.retiradoPorGarcomId !== dto.garcomId) {
  throw new BadRequestException(
    `Este item foi retirado por outro garçom. ` +
    `Apenas o garçom que retirou pode marcar como cliente não encontrado.`,
    { cause: 'POSSE_VIOLADA' }
  );
}
```

#### 3. `retirarItem` — lock otimista (race condition)
```ts
// Adicionar campo `version` à entidade ItemPedido
// Ou usar query com WHERE para garantir atomicidade:
const updated = await this.itemPedidoRepository.rawRepository
  .createQueryBuilder()
  .update(ItemPedido)
  .set({ status: PedidoStatus.RETIRADO, retiradoPorGarcomId: dto.garcomId, ... })
  .where('id = :id AND status = :status AND retiradoPorGarcomId IS NULL', {
    id: itemPedidoId,
    status: PedidoStatus.PRONTO,
  })
  .execute();

if (updated.affected === 0) {
  throw new BadRequestException('Item já foi retirado por outro garçom.');
}
```

#### 4. Transição de DEIXADO_NO_AMBIENTE (gap de fechamento)
Definir com produto: o status DEIXADO_NO_AMBIENTE é terminal? Ou o cliente precisa confirmar a retirada? Se necessário, criar endpoint `PATCH /pedidos/item/:id/confirmado-retirado-pelo-cliente` com status `CONCLUIDO`.

### Migrations necessárias
- Nenhuma nova coluna. A validação é apenas lógica no service.
- Para lock otimista: adicionar campo `version INTEGER DEFAULT 0` à `itens_pedido`.

### Impacto em testes
- Atualizar `jornada-operacional-papeis-reais.e2e-spec.ts` com cenários S2 e S3 (agora 400)
- Novo spec `posse-entrega.e2e-spec.ts`

---

## Critério de Sucesso desta Sprint

✅ Responsabilidade da entrega documentada
✅ Impacto em ranking documentado
✅ Impacto em medalhas documentado
✅ Impacto em SLA documentado
✅ Riscos de fraude documentados
✅ Zero linhas de código alteradas

---

*Relatório gerado como auditoria pura. Nenhum arquivo do projeto foi alterado.*
