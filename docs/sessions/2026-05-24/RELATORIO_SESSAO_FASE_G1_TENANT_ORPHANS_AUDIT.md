# Relatório de Sessão — Fase G1: Auditoria de Clientes com tenant_id IS NULL

**Data:** 2026-05-24  
**Tipo:** Somente leitura — nenhuma escrita executada  
**Resultado:** ✅ Auditoria concluída

---

## Backup confirmado

| Arquivo | Tamanho | Data |
|---|---|---|
| `backup_2026-05-24.sql` | 552 KB | 2026-05-24 03:00 |
| `pre-vm-cleanup-20260524-.sql` | 551 KB | 2026-05-24 20:33 |

Backup recente válido confirmado antes de qualquer consulta.

---

## Schema da tabela `clientes`

| Coluna | Tipo | Nullable |
|---|---|---|
| `tenant_id` | uuid | YES |
| `id` | uuid | NO |
| `cpf` | character varying | NO |
| `nome` | character varying | NO |
| `email` | character varying | YES |
| `celular` | character varying | YES |
| `ambiente_id` | uuid | YES |
| `ponto_entrega_id` | uuid | YES |

> **Ausente:** `created_at`, `updated_at`, `deleted_at` — tabela sem timestamps.

---

## Contagem

```
clientes com tenant_id IS NULL: 10
```

---

## Foreign Keys que referenciam `clientes`

| Tabela | Coluna | Tabela referenciada | Coluna referenciada |
|---|---|---|---|
| `comandas` | `clienteId` | `clientes` | `id` |
| `avaliacoes` | `clienteId` | `clientes` | `id` |

---

## Relações encontradas (totais)

| Tabela | Relações com clientes órfãos |
|---|---|
| `comandas` | **9** |
| `avaliacoes` | **5** |
| `pedidos` | N/A (sem FK direta para clientes) |

---

## Detalhamento por cliente

> PII mascarada. Nenhum dado completo exposto.

### Relações por cliente

| Cliente ID | Comandas | Avaliações | Tenant inferível (via comanda) |
|---|---|---|---|
| `1d7612d2` | 1 | 1 | `6fa1447d` (1 tenant) |
| `3919b1c0` | 1 | 0 | `6fa1447d` (1 tenant) |
| `5ae3e141` | 1 | 0 | `6fa1447d` (1 tenant) |
| `89e5cb23` | 1 | 1 | `6fa1447d` (1 tenant) |
| `b1dba138` | 1 | 1 | `6fa1447d` (1 tenant) |
| `b6459af4` | 1 | 0 | `0740be44` (1 tenant) |
| `c4e19e51` | 1 | 1 | `6fa1447d` (1 tenant) — **nome sugere teste** |
| `ca557a32` | 1 | 0 | `0740be44` (1 tenant) |
| `ce8fa5b3` | 0 | 0 | nenhum |
| `d6031381` | 1 | 1 | `6fa1447d` (1 tenant) |

### Tenant inferível via `ambiente_id`

| Cliente ID | ambiente_id | Tenant do ambiente |
|---|---|---|
| `1d7612d2` | `12d64d7a` | `6fa1447d` — **confirma comanda** |
| `3919b1c0` | `12d64d7a` | `6fa1447d` — **confirma comanda** |
| `5ae3e141` | `12d64d7a` | `6fa1447d` — **confirma comanda** |
| `b1dba138` | `12d64d7a` | `6fa1447d` — **confirma comanda** |
| `89e5cb23` | nenhum | — |
| `b6459af4` | nenhum | — |
| `c4e19e51` | nenhum | — |
| `ca557a32` | nenhum | — |
| `ce8fa5b3` | nenhum | — |
| `d6031381` | nenhum | — |

---

## Classificação dos 10 clientes

| Cliente ID | Nome (mascarado) | Comandas | Avaliações | Tenant inferível? | Padrão teste? | Classificação | Ação sugerida G2 |
|---|---|---|---|---|---|---|---|
| `1d7612d2` | `ma***` | 1 | 1 | ✅ `6fa1447d` (comanda + ambiente) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `3919b1c0` | `Cl***` | 1 | 0 | ✅ `6fa1447d` (comanda + ambiente) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `5ae3e141` | `cl***` | 1 | 0 | ✅ `6fa1447d` (comanda + ambiente) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `89e5cb23` | `Jo***` | 1 | 1 | ✅ `6fa1447d` (só comanda) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `b1dba138` | `jo***` | 1 | 1 | ✅ `6fa1447d` (comanda + ambiente) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `b6459af4` | `An***` | 1 | 0 | ✅ `0740be44` (só comanda) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `c4e19e51` | `te***` | 1 | 1 | ✅ `6fa1447d` (só comanda) | **Sim (nome)** | `POSSIVEL_TESTE` | `VINCULAR_TENANT` + `INVESTIGAR_MANUALMENTE` |
| `ca557a32` | `cl***` | 1 | 0 | ✅ `0740be44` (só comanda) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |
| `ce8fa5b3` | `ma***` | 0 | 0 | ❌ sem relações | Não | `ORFAO_SEM_RELACAO` | `SOFT_DELETE` ou `ANONIMIZAR` |
| `d6031381` | `Ja***` | 1 | 1 | ✅ `6fa1447d` (só comanda) | Não | `ORFAO_COM_TENANT_INFERIVEL` | `VINCULAR_TENANT` |

---

## Distribuição por tenant inferível

| Tenant | Clientes vinculáveis |
|---|---|
| `6fa1447d-3696-4496-90b2-ecc6113d6976` | 8 clientes |
| `0740be44-74fb-4fc6-9490-946a3485ff33` | 2 clientes |
| Sem relação | 1 cliente (`ce8fa5b3`) |

---

## Recomendação para G2

### Grupo A — Vincular `tenant_id` (8 clientes, tenant `6fa1447d`)

Clientes `1d7612d2`, `3919b1c0`, `5ae3e141`, `89e5cb23`, `b1dba138`, `c4e19e51`, `d6031381` têm:
- 1 comanda cada, todas do mesmo tenant `6fa1447d`
- 4 deles também têm `ambiente_id` confirmando o mesmo tenant

**Ação G2:** `UPDATE clientes SET tenant_id = '6fa1447d-...' WHERE id IN (...)` após backup e com janela controlada.

> `c4e19e51` tem nome sugerindo "teste" — confirmar manualmente antes de vincular.

### Grupo B — Vincular `tenant_id` (2 clientes, tenant `0740be44`)

Clientes `b6459af4`, `ca557a32` têm 1 comanda cada, tenant `0740be44`.

**Ação G2:** `UPDATE clientes SET tenant_id = '0740be44-...' WHERE id IN (...)` após backup.

### Grupo C — Sem relação (1 cliente)

Cliente `ce8fa5b3` sem comandas, sem avaliações, sem `ambiente_id`.

**Ação G2:** `SOFT_DELETE` (se a tabela tiver `deleted_at`) ou anonimização.  
> Atenção: a tabela `clientes` **não tem** `deleted_at` — avaliar se o soft delete é via coluna a adicionar ou remoção física com backup prévio.

---

## O que NÃO foi feito

- ✅ Nenhum `UPDATE`
- ✅ Nenhum `DELETE`
- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma PII exposta (nomes, CPFs, emails, celulares mascarados)
- ✅ Scripts temporários removidos da VM e do repositório

---

## Produção

- `/health`: ✅ `{"status":"ok","database":{"status":"up"}}`

---

## Próxima fase

**Fase G2** — Plano de saneamento com backup e execução controlada:

1. Criar backup manual pré-correção
2. Executar `UPDATE` nos grupos A e B com IDs explícitos
3. Tratar `ce8fa5b3` separadamente (investigar antes de remover)
4. Confirmar `COUNT(*) WHERE tenant_id IS NULL = 0` após execução
5. Validar `/health` e comandas dos clientes corrigidos
