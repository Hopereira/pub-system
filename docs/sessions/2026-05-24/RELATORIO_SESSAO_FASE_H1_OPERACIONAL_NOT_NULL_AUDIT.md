# Relatório de Sessão — Fase H1: Auditoria pré-NOT NULL em tabelas operacionais

**Data:** 2026-05-24  
**Tipo:** Somente leitura — auditoria de schema, código e testes  
**Resultado:** ✅ SURPREENDENTE — banco já possui `NOT NULL` em `comandas` e `pedidos`

---

## Descoberta principal

> **`comandas.tenant_id` e `pedidos.tenant_id` já são `NOT NULL` em produção.**

A constraint foi aplicada anteriormente (via TypeORM `synchronize` ou migration anterior).  
A H1 chegou para preparar uma migration que **já existe implicitamente no banco**.

---

## 1. Schema real em produção

| Tabela | Coluna | `is_nullable` | Tipo | Resultado |
|---|---|---|---|---|
| `comandas` | `tenant_id` | **NO** | `uuid` | ✅ Já é NOT NULL |
| `pedidos` | `tenant_id` | **NO** | `uuid` | ✅ Já é NOT NULL |

---

## 2. Contagem de órfãos

| Tabela | Órfãos |
|---|---|
| `comandas` | **0** ✅ |
| `pedidos` | **0** ✅ |

---

## 3. Índices existentes

| Tabela | Índice | Tipo |
|---|---|---|
| `comandas` | `IDX_dd9aa4b5bbd83a6045dca5a30a` | `btree(tenant_id)` |
| `comandas` | `idx_comandas_tenant_id` | `btree(tenant_id)` |
| `comandas` | `idx_comanda_status_tenant` | `btree(status, tenant_id)` |
| `pedidos` | `IDX_9f7acc7942b79ddd6454777f7f` | `btree(tenant_id)` |
| `pedidos` | `idx_pedidos_tenant_id` | `btree(tenant_id)` |
| `pedidos` | `idx_pedido_status_tenant` | `btree(status, tenant_id)` |

Índices compostos `(status, tenant_id)` indicam boas práticas de query já implementadas.

---

## 4. FK de tenant_id

| Tabela | Coluna | Referência |
|---|---|---|
| `comandas` | `tenant_id` | `tenants` |
| `pedidos` | `tenant_id` | `tenants` |

FK existe e aponta para `tenants` — integridade referencial garantida.

---

## 5. Total de registros

| Tabela | Total |
|---|---|
| `comandas` | 23 |
| `pedidos` | 28 |

---

## 6. Auditoria de entidades TypeORM

| Entidade | Herda de | `tenantId` nullable na entidade? | Banco é NOT NULL? | Mismatch? |
|---|---|---|---|---|
| `Comanda` | `TenantAwareEntity` | `nullable: true` (herdado) | **NOT NULL** | ⚠️ **SIM** |
| `Pedido` | `TenantAwareEntity` | `nullable: true` (herdado) | **NOT NULL** | ⚠️ **SIM** |

### Detalhe do mismatch

`TenantAwareEntity` define:
```typescript
@Column({ type: 'uuid', name: 'tenant_id', nullable: true })
tenantId: string;
```

O banco tem `is_nullable = NO`, mas a entidade TypeORM diz `nullable: true`.  
Com `synchronize: false` (esperado em produção), o TypeORM **não sobrescreve** o banco — o banco permanece correto.

**Risco:** Se alguém rodar `synchronize: true` acidentalmente ou criar uma migration baseada na entidade sem verificar o banco, o `nullable: true` da entidade poderia reverter a constraint.

---

## 7. Auditoria de fluxos de criação

### Comandas

| Fluxo | Rota | `@Public`? | Como `tenantId` é definido | Seguro? |
|---|---|---|---|---|
| Criar comanda autenticada | `POST /comandas` | Parcial | JWT → `request.user.tenantId` | ✅ |
| Comanda por QR/evento público | `POST /comandas` | ✅ sim | Fallback 1: `paginaEvento.tenantId` | ✅ |
| Comanda sem paginaEvento | `POST /comandas` | ✅ sim | Fallback 2: `evento.tenantId` | ✅ |
| Comanda por abertura de mesa | `POST /comandas` | Parcial | Fallback 3: `mesa.tenantId` | ✅ |
| Nenhuma fonte de tenant | `POST /comandas` | — | `throw BadRequestException` | ✅ seguro |

O `ComandaService.create()` tem **3 camadas de fallback** + guard explícito:
```typescript
if (!tenantId) {
  throw new BadRequestException('Tenant não identificado. Impossível criar comanda.');
}
```

### Pedidos — fluxo público (`createFromCliente`)

| Fluxo | Rota | `@Public`? | Como `tenantId` é definido | Seguro? |
|---|---|---|---|---|
| Pedido pelo cliente (QR) | `POST /pedidos` | ✅ sim | `comanda.tenantId` herdado | ✅ |
| Pedido autenticado | `POST /pedidos` | 🔒 não | JWT + `BaseTenantRepository` | ✅ |

Tanto `createFromCliente` quanto `createFromPublic` fazem:
```typescript
tenantId: comanda.tenantId, // Herdar tenant da comanda
```

### ⚠️ Risco encontrado — `createPedidoGarcom`

```typescript
// pedido.service.ts linha ~339-391
const novaComanda = this.comandaRepository.create({
  cliente: { id: clienteId } as any,
  mesa: mesaId ? ({ id: mesaId } as any) : null,
  status: ComandaStatus.ABERTA,
  // ← tenantId NÃO é passado explicitamente aqui
});
comanda = await this.comandaRepository.save(novaComanda);
```

O `comandaRepository.create()` usa `BaseTenantRepository`, que injeta `tenantId` automaticamente via contexto. Mas o pedido criado em seguida não passa `tenantId` explicitamente:

```typescript
const pedido = this.pedidoRepository.create({
  comanda,
  itens: itensPedido,
  total: total.toNumber(),
  status: PedidoStatus.FEITO,
  // ← tenantId NÃO é passado explicitamente
});
```

O `BaseTenantRepository.create()` injeta o tenant do contexto automaticamente — o banco salva corretamente graças ao `BaseTenantRepository`. Porém se o contexto falhar, não há fallback explícito nem guard de validação.

**Classificação:** `PRECISA_TESTE_ADICIONAL` — funciona na prática, mas sem teste cobrindo o cenário de falha de tenant.

---

## 8. Auditoria de testes

| Área | Testa criação? | Verifica `tenantId` explicitamente? | Status |
|---|---|---|---|
| `comanda.service.spec.ts` | ✅ sim | ❌ não — mock retorna `'tenant-uuid'` mas não valida no output | `PRECISA_TESTE_ADICIONAL` |
| `pedido.service.spec.ts` — `create()` | ✅ sim | ❌ não | `PRECISA_TESTE_ADICIONAL` |
| `pedido.service.spec.ts` — `createPedidoGarcom` | ❌ não existe | — | `PRECISA_TESTE_ADICIONAL` |
| `pedido.service.spec.ts` — `createFromPublic` | ❌ não existe | — | `PRECISA_TESTE_ADICIONAL` |

Nenhum teste verifica que o pedido/comanda salvo possui `tenantId` preenchido.

---

## 9. Veredito por tabela

| Tabela | `is_nullable` no banco | Órfãos | Fluxos setam tenant | Testes cobrem `tenantId` | Veredito |
|---|---|---|---|---|---|
| `comandas` | **NOT NULL** (já!) | 0 | ✅ com 3 fallbacks + guard | ❌ parcial | ✅ **JÁ PROTEGIDA** |
| `pedidos` | **NOT NULL** (já!) | 0 | ✅ herda da comanda | ❌ parcial | ✅ **JÁ PROTEGIDA** |

---

## 10. Riscos residuais

| Risco | Gravidade | Ação recomendada |
|---|---|---|
| **Mismatch ORM x banco** — `TenantAwareEntity` diz `nullable: true`, banco é `NOT NULL` | 🟡 Médio | H2: alinhar entidade com `nullable: false` em override ou corrigir base |
| **`createPedidoGarcom` sem `tenantId` explícito** | 🟡 Médio | H2: adicionar teste que valida `tenantId` no pedido criado pelo garçom |
| **Sem teste para `createFromPublic`** | 🟡 Médio | H2: adicionar testes de criação pública com validação de `tenantId` |
| **Sem migration registrada** para `NOT NULL` | 🟡 Médio | H2: criar migration de documentação/formalização (sem `up()` destrutivo) |

---

## 11. Validação de produção

| Check | Resultado |
|---|---|
| `/health` | ✅ `{"status":"ok","database":{"status":"up"}}` |
| `comandas.tenant_id` NOT NULL | ✅ confirmado no banco |
| `pedidos.tenant_id` NOT NULL | ✅ confirmado no banco |

---

## O que NÃO foi feito

- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma alteração de código
- ✅ Nenhuma alteração de produção
- ✅ `clientes.tenant_id` não foi tocado

---

## Próxima fase

**Fase H2** — Formalizar e proteger o estado atual:

1. **Alinhar `TenantAwareEntity`** com `nullable: false` (ou override por entidade) — resolver mismatch ORM x banco
2. **Criar migration de formalização** para `comandas` e `pedidos` — documentar que `NOT NULL` é intencional
3. **Adicionar testes** cobrindo `tenantId` em `createPedidoGarcom` e `createFromPublic`
4. **Auditar próxima onda**: `mesas`, `produtos`, `ambientes` (Fase H3)
