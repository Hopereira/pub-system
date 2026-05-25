# Relatório de Sessão — Fase H3: Auditoria NOT NULL para mesas, produtos e ambientes

**Data:** 2026-05-24  
**Tipo:** Somente leitura — auditoria de schema, entidades, fluxos e testes  
**Resultado:** ✅ Todas as três tabelas já são `NOT NULL` no banco com zero órfãos

---

## Contexto

- `clientes` — exceção permanente, design global por CPF, ver ADR
- `comandas` e `pedidos` — alinhados na H2 (override TypeORM + 8 testes)
- **H3 foco:** `mesas`, `produtos`, `ambientes`

---

## 1. Schema real em produção

| Tabela | `is_nullable` | Tipo | Resultado |
|---|---|---|---|
| `ambientes` | **NO** | `uuid` | ✅ Já é NOT NULL |
| `mesas` | **NO** | `uuid` | ✅ Já é NOT NULL |
| `produtos` | **NO** | `uuid` | ✅ Já é NOT NULL |

---

## 2. Contagem de órfãos

| Tabela | Órfãos |
|---|---|
| `mesas` | **0** ✅ |
| `produtos` | **0** ✅ |
| `ambientes` | **0** ✅ |

---

## 3. Índices existentes

| Tabela | Índice | Tipo |
|---|---|---|
| `ambientes` | `IDX_5367a65b809e6270cfd3876c2b` | `btree(tenant_id)` |
| `ambientes` | `idx_ambientes_tenant_id` | `btree(tenant_id)` |
| `ambientes` | `idx_ambiente_nome_tenant` | `UNIQUE btree(nome, tenant_id)` |
| `mesas` | `IDX_2d1152915e9d44f76428a690cd` | `btree(tenant_id)` |
| `mesas` | `idx_mesas_tenant_id` | `btree(tenant_id)` |
| `mesas` | `idx_mesa_numero_ambiente_tenant` | `UNIQUE btree(numero, ambiente_id, tenant_id)` |
| `produtos` | `IDX_5214ae4bf6c90fcc4b3596e78b` | `btree(tenant_id)` |
| `produtos` | `idx_produtos_tenant_id` | `btree(tenant_id)` |

Nota: `ambientes` e `mesas` têm índice `UNIQUE` composto com `tenant_id` — garante unicidade por nome/número **dentro do tenant**.  
`produtos` não tem índice composto com `tenant_id` — pode ser considerado para H4-C se houver requisito de unicidade por nome/ambiente.

---

## 4. FK de tenant_id

| Tabela | Referência |
|---|---|
| `ambientes` | `tenants` |
| `mesas` | `tenants` |
| `produtos` | `tenants` |

FK existe e aponta para `tenants` — integridade referencial garantida nas três tabelas.

---

## 5. Total de registros

| Tabela | Total |
|---|---|
| `mesas` | 58 |
| `produtos` | 19 |
| `ambientes` | 24 |

---

## 6. Auditoria de entidades TypeORM

| Entidade | Herda `TenantAwareEntity`? | Override `tenantId`? | `nullable` TypeORM | Banco | Mismatch? |
|---|---|---|---|---|---|
| `Ambiente` | ✅ sim | ❌ não | `nullable: true` (herdado) | `NOT NULL` | ⚠️ SIM |
| `Mesa` | ✅ sim | ❌ não | `nullable: true` (herdado) | `NOT NULL` | ⚠️ SIM |
| `Produto` | ✅ sim | ❌ não | `nullable: true` (herdado) | `NOT NULL` | ⚠️ SIM |

Mesmo padrão encontrado em `Comanda` e `Pedido` antes da H2.  
`synchronize: false` protege o banco — o TypeORM não reverte o `NOT NULL` em produção.  
A resolução (override com `declare tenantId`) é simples e idêntica à aplicada na H2.

---

## 7. Auditoria de fluxos de criação

### Ambientes

| Arquivo | Método | Auth? | Origem `tenantId` | Define explicitamente? | Seguro? |
|---|---|---|---|---|---|
| `ambiente.service.ts` | `create()` | ✅ JWT obrigatório | `BaseTenantRepository.create()` | Implícito via repo | ✅ |
| `ambiente.service.ts` | `update()` | ✅ JWT obrigatório | `BaseTenantRepository` | Implícito via repo | ✅ |

Nenhuma rota `@Public()` em `ambiente`. Somente admin/gerente cria ambientes.

### Mesas

| Arquivo | Método | Auth? | Origem `tenantId` | Define explicitamente? | Seguro? |
|---|---|---|---|---|---|
| `mesa.service.ts` | `create()` | ✅ JWT | `BaseTenantRepository.create()` | Implícito via repo | ✅ |
| `mesa.service.ts` | `findMesasLivres()` | ❌ `@Public` | `request.tenant.id` / header slug resolvido / fallback vazio | Filtro explícito por `tenantId` | ✅ |
| `mesa.service.ts` | `update()` | ✅ JWT | `BaseTenantRepository` | Implícito via repo | ✅ |

Rota pública `GET /mesas/publicas/livres` usa `rawRepository.find({ where: { tenantId } })` com fallback para retornar lista vazia se sem tenant — **correto e seguro**.

### Produtos

| Arquivo | Método | Auth? | Origem `tenantId` | Define explicitamente? | Seguro? |
|---|---|---|---|---|---|
| `produto.service.ts` | `create()` | ✅ JWT | `BaseTenantRepository.create()` | Implícito via repo | ✅ |
| `produto.service.ts` | `update()` | ✅ JWT | `BaseTenantRepository` | Implícito via repo | ✅ |
| `produto.service.ts` | `findAllPublic()` | ❌ `@Public` | `request.tenant.id` / slug resolvido / fallback vazio | `rawRepository.findAndCount({ where: { tenantId, ativo: true } })` | ✅ |
| `produto.service.ts` | `findAll()` | ✅ JWT | `BaseTenantRepository` automático | Via repo | ✅ |

Rota pública `GET /produtos/publicos/cardapio` usa `rawRepository` com filtro explícito `where: { tenantId, ativo: true }` e fallback para lista vazia — **correto e seguro**.

---

## 8. Auditoria de rotas públicas

| Rota pública | Tabela | Filtro tenant explícito? | Risco |
|---|---|---|---|
| `GET /mesas/publicas/livres` | `mesas` | ✅ `where: { tenantId }` + fallback `[]` | ✅ seguro |
| `GET /produtos/publicos/cardapio` | `produtos` | ✅ `where: { tenantId, ativo: true }` + fallback `[]` | ✅ seguro |

Nenhuma rota pública existe para `ambientes`. Nenhuma rota pública lê dados cross-tenant.

---

## 9. Auditoria de testes existentes

| Spec | Cria entidade? | Verifica `tenantId`? | Status |
|---|---|---|---|
| `ambiente.service.spec.ts` | ✅ `create()` testado | ❌ não verifica no resultado | `PRECISA_TESTE_ADICIONAL` |
| `mesa.service.spec.ts` | ✅ `create()` testado | ❌ não verifica no resultado | `PRECISA_TESTE_ADICIONAL` |
| `produto.service.spec.ts` | ✅ `create()` testado | ❌ não verifica no resultado | `PRECISA_TESTE_ADICIONAL` |

Nenhum spec verifica que o objeto salvo possui `tenantId` preenchido. O mesmo gap encontrado em `comanda`/`pedido` antes da H2.

---

## 10. Veredito por tabela

| Tabela | Banco `NOT NULL`? | Órfãos | Fluxos seguros? | TypeORM alinhado? | Testes cobrem `tenantId`? | Veredito |
|---|---|---|---|---|---|---|
| `ambientes` | ✅ | 0 | ✅ | ⚠️ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + `PRECISA_TESTES` |
| `mesas` | ✅ | 0 | ✅ | ⚠️ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + `PRECISA_TESTES` |
| `produtos` | ✅ | 0 | ✅ | ⚠️ mismatch | ❌ | **JA_NOT_NULL_ALINHAR_TYPEORM** + `PRECISA_TESTES` |

---

## 11. Plano para H4

### H4-A — Ambientes
1. Override `declare tenantId` + `@Column({ nullable: false })` em `Ambiente`
2. Adicionar 2 testes: criar com tenant salva `tenantId`; `findAll()` é scoped ao tenant

### H4-B — Mesas
1. Override `declare tenantId` + `@Column({ nullable: false })` em `Mesa`
2. Adicionar 3 testes: criar salva `tenantId`; `findMesasLivres()` filtra por tenant; sem tenant retorna `[]`

### H4-C — Produtos
1. Override `declare tenantId` + `@Column({ nullable: false })` em `Produto`
2. Adicionar 3 testes: criar salva `tenantId`; `findAllPublic()` filtra por tenant; sem tenant retorna lista vazia

---

## 12. O que NÃO foi feito

- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma alteração de código
- ✅ `clientes.tenant_id` não foi tocado
- ✅ `TenantAwareEntity` não foi tocado
