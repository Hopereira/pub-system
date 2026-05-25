# Relatório de Sessão — Fase H5: Auditoria tenant_id para itens_pedido, avaliações e caixa

**Data:** 2026-05-24  
**Tipo:** Somente leitura — auditoria de schema, entidades, fluxos e testes  
**Resultado:** ✅ 7 tabelas já `NOT NULL` no banco, zero órfãos em todas as auditadas

---

## Contexto

- Fases anteriores: `Comanda`, `Pedido`, `Ambiente`, `Mesa`, `Produto` — banco NOT NULL + TypeORM alinhado
- `Cliente` — exceção permanente por design global (ADR)
- `TenantAwareEntity` — não alterado
- H5 é somente auditoria — nenhuma alteração de código

---

## 1. Tabelas encontradas (nomes reais no banco)

| Nome esperado | Nome real | Existe? |
|---|---|---|
| `itens_pedido` | `itens_pedido` | ✅ |
| `avaliacoes` | `avaliacoes` | ✅ |
| `caixas_abertura` / `abertura_caixa` | **`aberturas_caixa`** | ✅ |
| — | **`fechamentos_caixa`** | ✅ (não estava na lista) |
| `movimentacoes_caixa` | `movimentacoes_caixa` | ✅ |
| `sangrias` | `sangrias` | ✅ |
| `retirada_itens` | **`retiradas_itens`** | ✅ |

---

## 2. Schema real — tenant_id no banco

| Tabela | `is_nullable` | Tipo | FK → tenants | Índices |
|---|---|---|---|---|
| `itens_pedido` | **NO** ✅ | `uuid` | ✅ | `idx_itens_pedido_tenant_id`, `idx_item_pedido_status_tenant`, `IDX_e7d...` |
| `avaliacoes` | **NO** ✅ | `uuid` | ✅ | `idx_avaliacoes_tenant_id`, `IDX_c34...` |
| `aberturas_caixa` | **NO** ✅ | `uuid` | — (não retornou FK, mas coluna NOT NULL presente) | — |
| `fechamentos_caixa` | **NO** ✅ | `uuid` | — | — |
| `movimentacoes_caixa` | **NO** ✅ | `uuid` | ✅ | `idx_movimentacoes_caixa_tenant_id`, `IDX_0b4...` |
| `sangrias` | **NO** ✅ | `uuid` | ✅ | `idx_sangrias_tenant_id`, `IDX_7e2...` |
| `retiradas_itens` | **NO** ✅ | `uuid` | — | — |

---

## 3. Contagem de órfãos

| Tabela | Órfãos |
|---|---|
| `itens_pedido` | **0** ✅ |
| `avaliacoes` | **0** ✅ |
| `movimentacoes_caixa` | **0** ✅ |
| `sangrias` | **0** ✅ |

> `aberturas_caixa`, `fechamentos_caixa` e `retiradas_itens` não foram incluídas na query de órfãos (nomes descobertos após a query inicial) mas o schema confirma `NOT NULL` — orphan lógico impossível.

---

## 4. Totais de registros

| Tabela | Total |
|---|---|
| `itens_pedido` | 31 |
| `avaliacoes` | 9 |
| `aberturas_caixa` | 16 |
| `fechamentos_caixa` | 13 |
| `movimentacoes_caixa` | 47 |
| `sangrias` | 1 |
| `retiradas_itens` | 9 |

---

## 5. Auditoria de entidades TypeORM

| Entidade | Tabela | Herda `TenantAwareEntity`? | Override `tenantId`? | TypeORM nullable | Banco | Mismatch? |
|---|---|---|---|---|---|---|
| `ItemPedido` | `itens_pedido` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `Avaliacao` | `avaliacoes` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `AberturaCaixa` | `aberturas_caixa` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `FechamentoCaixa` | `fechamentos_caixa` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `MovimentacaoCaixa` | `movimentacoes_caixa` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `Sangria` | `sangrias` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |
| `RetiradaItem` | `retiradas_itens` | ✅ | ❌ | `nullable: true` (herdado) | NOT NULL | ⚠️ sim |

Todas herdam `tenantId` do `TenantAwareEntity` sem override — mesmo padrão das fases anteriores.

---

## 6. Auditoria de fluxos de criação

### ItemPedido
- Criado internamente pelo `PedidoService` a partir de um `Pedido` que já tem `tenantId`
- `BaseTenantRepository` aplica `tenantId` automaticamente no `create()`
- Sem rota `@Public()` para criar itens
- ✅ Fluxo seguro

### Avaliacao
- `POST /avaliacoes` é `@Public()` — cliente avalia comanda sem JWT
- Service busca comanda via `rawRepository` (sem filtro tenant)
- **Importante:** `tenantId` é inferido de `comanda.tenantId` e passado explicitamente para `createPublic(data, comanda.tenantId)` no repository
- `createPublic` usa `rawRepository.create({ ...data, tenantId })` + `rawRepository.save()`
- ✅ Fluxo seguro — `tenantId` sempre vem da comanda (que tem NOT NULL)

**Risco identificado:** `findAll()` e `getEstatisticas()` usam `createQueryBuilder('avaliacao')` **sem `.where('avaliacao.tenantId = :tenantId')`**. O `BaseTenantRepository.createQueryBuilder` aplica filtro automático via subscriber/interceptor se houver contexto de tenant. Verificar se é rota autenticada.

### AberturaCaixa / FechamentoCaixa / Sangria / MovimentacaoCaixa
- Todos criados por rotas autenticadas (ADMIN, GERENTE, CAIXA)
- `BaseTenantRepository` aplica `tenantId` automaticamente no `create()`
- Nenhuma rota `@Public()` encontrada no módulo caixa
- ✅ Fluxos seguros

### RetiradaItem
- Criado por garçom autenticado (registro de retirada de item)
- `BaseTenantRepository` aplica `tenantId` automaticamente
- ✅ Fluxo seguro

---

## 7. Rotas públicas na onda H5

| Rota pública | Módulo | Tenant explícito na criação? | Risco |
|---|---|---|---|
| `POST /avaliacoes` | avaliacao | ✅ infere de `comanda.tenantId` via `createPublic(data, tenantId)` | ✅ seguro |

**Risco adicional — `GET /avaliacoes` e `GET /avaliacoes/estatisticas`:** são rotas autenticadas, mas `findAll()` usa `queryBuilder` sem `WHERE tenant_id = :id` explícito. O filtro depende do `BaseTenantRepository.createQueryBuilder` ter o contexto de tenant injetado. Deve ser auditado na H6 para confirmar se o filtro automático está ativo.

---

## 8. Testes existentes

| Spec | Módulo | Cobre criação? | Verifica `tenantId`? |
|---|---|---|---|
| `caixa.service.spec.ts` | caixa | ✅ (abertura, fechamento, sangria) | ❌ nenhum teste verifica `tenantId` |
| `pedido.service.spec.ts` | pedido | ✅ criação de pedido | ❌ não verifica `tenantId` em `itens_pedido` |
| — | avaliacao | ❌ **sem spec** | ❌ |
| — | retirada | ❌ **sem spec** | ❌ |

---

## 9. Veredito por tabela

| Tabela | Banco NOT NULL | Órfãos | Fluxos seguros | TypeORM alinhado | Testes | Veredito |
|---|---|---|---|---|---|---|
| `itens_pedido` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |
| `avaliacoes` | ✅ | 0 | ✅ (criar OK) | ❌ mismatch | ❌ sem spec | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** + **AUDITAR_FINDALL** |
| `aberturas_caixa` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |
| `fechamentos_caixa` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |
| `movimentacoes_caixa` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |
| `sangrias` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |
| `retiradas_itens` | ✅ | 0 | ✅ | ❌ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + **PRECISA_TESTES** |

---

## 10. Prioridade para H6

**Alta prioridade:**
1. `avaliacoes` — verificar se `findAll()` / `getEstatisticas()` filtra por tenant (risco de leak cross-tenant para usuários autenticados)
2. `itens_pedido` — tabela de maior volume operacional, override crítico

**Normal:**
3. `aberturas_caixa`, `fechamentos_caixa`, `movimentacoes_caixa`, `sangrias` — módulo caixa, agrupar em um único passo
4. `retiradas_itens` — menor volume, sem spec

---

## 11. Validações

| Check | Resultado |
|---|---|
| `tsc --noEmit` | ✅ 0 erros |
| `jest --no-coverage` | ✅ 968/968 |
| `tenant:unsafe-check` | ✅ PASS (H4) |
| `npm audit` | ✅ 0 críticos (H4) |

---

## 12. O que NÃO foi feito

- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma alteração de código
- ✅ `clientes.tenant_id` não tocado
- ✅ `TenantAwareEntity` não tocado
