# Relatório de Sessão — Fase G4-A: Auditoria pré-NOT NULL em clientes.tenant_id

**Data:** 2026-05-24  
**Tipo:** Somente leitura — auditoria de código e design  
**Resultado:** ⛔ NÃO APROVADO para migration NOT NULL nesta fase

---

## Contexto

Após a conclusão do ciclo G1→G3 (banco com `clientes.tenant_id IS NULL = 0`), esta fase avalia
se é seguro adicionar `NOT NULL` à coluna `tenant_id` da tabela `clientes`.

---

## Descoberta crítica — Decisão de design intencional

O `ClienteService` contém um comentário de arquitetura explícito:

```
@see ClienteRepository para métodos `*Public()` que ignoram tenant

DECISÃO DE DESIGN: CLIENTES SÃO GLOBAIS

Os clientes são identificados globalmente por CPF, não por tenant.
Um CPF = Um cliente no sistema inteiro.
O tenant_id do cliente é definido quando associado a uma comanda.
```

O `ClienteRepository` expõe intencionalmente:

- `createPublic(data)` — cria sem exigir tenant
- `savePublic(cliente)` — salva sem exigir tenant  
- `findByCpfPublic(cpf)` — busca sem filtro de tenant

Isso é arquitetura deliberada: **clientes são entidades cross-tenant por CPF**.

---

## Fluxos auditados

| Fluxo | Rota | `@Public`? | Origem do `tenant_id` | Define `tenant_id` no cliente? | Status |
|---|---|---|---|---|---|
| `POST /clientes` | Criar cliente | ✅ sim | Nenhuma — `savePublic()` | **NÃO** | `RISCO_CRIACAO_SEM_TENANT` |
| `POST /clientes/rapido` | Criar rápido | ✅ sim | Nenhuma — `savePublic()` | **NÃO** | `RISCO_CRIACAO_SEM_TENANT` |
| `POST /comandas` | Criar comanda | 🔒 autenticado | `tenantId` do JWT | NÃO (cliente já existe, não é atualizado) | `PUBLICO_COM_TENANT_EXPLICITO` |
| `POST /pedidos/garcom` | Pedido do garçom | 🔒 autenticado | `tenantId` do JWT | NÃO | `NAO_APLICAVEL` |
| `buscar()` | Busca cliente | 🔒 autenticado | filtro tenant via `BaseTenantRepository` | N/A — leitura | `SEGURO` |
| `findByCpf()` | Busca por CPF | 🔒 autenticado | `findByCpfPublic()` — sem tenant | N/A — leitura | `SEGURO` |

### Detalhe: `TenantAwareEntity`

```typescript
@Column({ type: 'uuid', name: 'tenant_id', nullable: true })
tenantId: string;
```

A coluna já é `nullable: true` na entidade TypeORM. Aplicar `NOT NULL` no banco sem alterar a entidade causaria erro de runtime no TypeORM ao tentar `save()` sem `tenantId`.

---

## Riscos encontrados

| Risco | Descrição | Gravidade | Correção necessária antes de G4-B |
|---|---|---|---|
| **Clientes criados sem `tenant_id`** | `POST /clientes` e `POST /clientes/rapido` são `@Public()` e usam `savePublic()` — criam sem tenant | 🔴 Alta | Definir `tenant_id` via contexto de request ou por design |
| **`TenantAwareEntity` com `nullable: true`** | A entidade base define a coluna como nullable — aplicar NOT NULL no banco quebraria o ORM | 🔴 Alta | Alterar `nullable: false` na entidade + migration coordenada |
| **`createPublic()` / `savePublic()`** | Métodos do repositório explicitamente ignoram tenant | 🟡 Médio | Definir se esses métodos devem receber `tenantId` opcional ou ser redesenhados |
| **Decisão de design global** | A arquitetura atual diz "clientes são globais" — NOT NULL contradiz esse design | 🟡 Médio | Decisão explícita: manter global ou tornar tenant-scoped? |

---

## Testes existentes — análise

Os testes em `cliente.service.spec.ts` **não verificam `tenant_id`** em nenhum caso:

| Teste | Verifica `tenant_id`? | Situação |
|---|---|---|
| `create()` — cria com sucesso | ❌ não | Testa apenas CPF e retorno |
| `create()` — CPF duplicado | ❌ não | Testa ConflictException |
| `createRapido()` — com CPF | ❌ não | Testa CPF e retorno |
| `createRapido()` — CPF existente | ❌ não | Testa retorno do existente |
| `createRapido()` — CPF temporário | ❌ não | Testa prefixo `999` |
| `findByCpf()` | ❌ não | Testa NotFoundException |
| `buscar()` | ❌ não | Testa filtro por nome/CPF |

**Nenhum teste verifica que `tenant_id` é preenchido ou rejeitado.**

---

## Análise da decisão de design

O comentário no `ClienteService` diz explicitamente:

> "O tenant_id do cliente é definido quando associado a uma comanda"

Mas na prática, ao auditar `comanda.service.ts`, verificou-se que **a comanda recebe `tenantId` mas o cliente associado não é atualizado**:

```typescript
// comanda.service.ts linha ~279
const comanda = transactionalEntityManager.create(Comanda, {
  mesa,
  cliente,          // ← cliente associado, mas tenant_id do cliente NÃO é atualizado
  status: ComandaStatus.ABERTA,
  tenantId,         // ← só a comanda recebe tenantId
});
```

Portanto: a promessa do comentário ("será definido quando associado") **nunca é cumprida no código atual**.

---

## Veredito

**⛔ NÃO aprovar G4-B nesta sessão.**

### Por que não?

1. `NOT NULL` no banco com `nullable: true` na entidade TypeORM → quebra runtime imediato
2. Dois fluxos `@Public()` criam clientes sem `tenant_id` — quebrariam com constraint
3. A decisão de design "clientes globais" precisa de revisão explícita antes de mudar
4. Zero testes verificam `tenant_id` no ciclo de vida do cliente

### O que precisa acontecer antes de G4-B

| Item | O que fazer |
|---|---|
| **Decisão de design** | Definir explicitamente: clientes são globais (CPF único) ou tenant-scoped? |
| **Se tenant-scoped:** | `POST /clientes` e `POST /rapido` precisam de tenant no contexto |
| **Se global (manter design atual):** | `NOT NULL` em `clientes.tenant_id` é **incorreto** — a constraint não deve ser aplicada |
| **Entidade TypeORM** | Alterar `nullable: true → false` em `TenantAwareEntity` ou em override na entidade `Cliente` |
| **Testes** | Adicionar testes que verificam `tenant_id` nos fluxos de criação |
| **`createPublic` / `savePublic`** | Decidir se mantém, depreca ou adapta |

---

## Recomendação

A constraint `NOT NULL` em `clientes.tenant_id` é **prematura** dado o design atual.

**Opções:**

| Opção | Descrição | Complexidade |
|---|---|---|
| **A — Manter design global** | Remover `tenant_id` da entidade `Cliente` (ela não deveria herdar de `TenantAwareEntity`) | Alta — migration + refactor |
| **B — Tornar tenant-scoped** | Passar `tenantId` no contexto das rotas públicas via `x-tenant-id` header; migrar `createPublic` para usar tenant | Média — precisa de decisão de UX |
| **C — Manter nullable com documentação** | Aceitar que `tenant_id` de cliente é opcional por design, adicionar NOT NULL apenas em tabelas operacionais (comandas, pedidos) | Baixa — status quo documentado |

**Recomendação imediata:** Opção C — documentar que `clientes.tenant_id` é nullable por design, e focar NOT NULL nas tabelas com risco operacional real (`comandas`, `pedidos`).

---

## O que NÃO foi feito

- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma alteração de código
- ✅ Nenhuma alteração de produção

---

## Decisão pós-auditoria (G4-A2 — 2026-05-24)

**G4-B bloqueada.**  
`clientes.tenant_id NOT NULL` não será criado nesta fase.

A decisão arquitetural foi registrada em:
- `docs/architecture/adr/ADR-CLIENTES-GLOBAIS-VS-TENANT-SCOPED.md`
- `docs/database/orphan-tenant-audit.md` (seção "Decisão G4-A")
- `docs/current/SEGURANCA.md` (seção "Clientes e multi-tenant")

---

## Próxima fase

**Fase H — Auditoria NOT NULL em tabelas operacionais tenant-scoped.**

Começar por `comandas.tenant_id` e `pedidos.tenant_id`, que têm risco operacional real e não possuem o mesmo conflito de design que `clientes`.
