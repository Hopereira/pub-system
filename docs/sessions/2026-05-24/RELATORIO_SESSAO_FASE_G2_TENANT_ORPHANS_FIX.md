# Relatório de Sessão — Fase G2: Correção dos clientes órfãos com tenant_id inferível

**Data:** 2026-05-24  
**Tipo:** Escrita controlada — UPDATE transacional  
**Resultado:** ✅ Concluído com sucesso

---

## Backup

| Arquivo | Tamanho | Criado em |
|---|---|---|
| `pre-g2-clientes-orfaos-20260524-2243.sql` | 554 KB | 2026-05-24 22:43 |

Backup criado e validado antes de qualquer escrita.

---

## Pré-checks executados

| Check | Resultado |
|---|---|
| Contagem órfãos antes | **10** ✅ |
| Todos os 9 com `tenant_count = 1` | ✅ sem ambiguidade |
| `ce8fa5b3` sem relações | ✅ confirmado |
| Tenant `6fa1447d` (`pub-demo`) existe | ✅ |
| Tenant `0740be44` (`beatriz-xavier`) existe | ✅ |

---

## SQL executado (dentro de transação única)

```sql
BEGIN;

-- Grupo A: 7 clientes → tenant pub-demo
UPDATE clientes
SET tenant_id = '6fa1447d-3696-4496-90b2-ecc6113d6976'
WHERE tenant_id IS NULL
  AND id IN (
    '1d7612d2-42e9-4da5-9eb9-5c0934568c65',
    '3919b1c0-1b78-452a-9101-76c83b8b3e91',
    '5ae3e141-0da5-4691-add9-b95382566be2',
    '89e5cb23-fd1a-478d-9c4e-20ce5ddc53dc',
    'b1dba138-1920-4884-814c-126e29f3bc36',
    'c4e19e51-51b9-4583-818e-a68e4140648d',
    'd6031381-34d8-4b43-8f7d-dc76724d7aed'
  );

-- Grupo B: 2 clientes → tenant beatriz-xavier
UPDATE clientes
SET tenant_id = '0740be44-74fb-4fc6-9490-946a3485ff33'
WHERE tenant_id IS NULL
  AND id IN (
    'b6459af4-3d70-4a5d-b81c-fa3ba141dd8b',
    'ca557a32-eb8d-43b2-9ebe-25a841760cd0'
  );

COMMIT;
```

---

## Correções executadas

| Grupo | Tenant | Slug | Clientes corrigidos |
|---|---|---|---|
| A | `6fa1447d-3696-4496-90b2-ecc6113d6976` | `pub-demo` | **7** |
| B | `0740be44-74fb-4fc6-9490-946a3485ff33` | `beatriz-xavier` | **2** |
| **Total** | | | **9** |

---

## Contagem antes/depois

| Momento | Clientes com `tenant_id IS NULL` |
|---|---|
| Antes (G1) | **10** |
| Após G2 | **1** |

---

## Validações pós-correção

| Validação | Resultado |
|---|---|
| `orfaos_restantes = 1` | ✅ PASS |
| `ce8fa5b3` ainda órfão | ✅ PASS (não tocado) |
| `cliente_tenant = comanda_tenant` para todos os 9 | ✅ 9/9 `match=t` |
| `pub-demo` com 7 clientes corrigidos | ✅ PASS |
| `beatriz-xavier` com 2 clientes corrigidos | ✅ PASS |
| `/health` (`http://127.0.0.1:3000/health`) | ✅ `{"status":"ok","database":{"status":"up"}}` |
| `/login` externo | ✅ HTTP 200 |
| `/status` externo | ✅ HTTP 200 |

---

## Cliente pendente

| Cliente ID | Motivo pendência | Próxima ação |
|---|---|---|
| `ce8fa5b3-5e7e-4043-858b-6d4b2ee02ad3` | Sem comandas, sem avaliações, sem `ambiente_id` | Fase G3 — decisão explícita (remover com backup ou manter documentado) |

> Nota: a tabela `clientes` não possui `deleted_at` — soft delete requereria migration. Analisar na G3.

---

## Rollback disponível

Se necessário reverter os 9 clientes:

```sql
BEGIN;
UPDATE clientes
SET tenant_id = NULL
WHERE id IN (
    '1d7612d2-42e9-4da5-9eb9-5c0934568c65',
    '3919b1c0-1b78-452a-9101-76c83b8b3e91',
    '5ae3e141-0da5-4691-add9-b95382566be2',
    '89e5cb23-fd1a-478d-9c4e-20ce5ddc53dc',
    'b1dba138-1920-4884-814c-126e29f3bc36',
    'c4e19e51-51b9-4583-818e-a68e4140648d',
    'd6031381-34d8-4b43-8f7d-dc76724d7aed',
    'b6459af4-3d70-4a5d-b81c-fa3ba141dd8b',
    'ca557a32-eb8d-43b2-9ebe-25a841760cd0'
);
COMMIT;
```

Backup disponível em: `~/backups/pre-g2-clientes-orfaos-20260524-2243.sql`

---

## O que NÃO foi feito

- ✅ Nenhum `DELETE`
- ✅ Nenhum `ALTER`
- ✅ Nenhuma migration
- ✅ Nenhuma PII exposta
- ✅ `ce8fa5b3` não foi tocado
- ✅ Nenhum cliente com `tenant_id` já preenchido foi alterado
- ✅ Scripts temporários removidos da VM e do repositório

---

## Próxima fase

**Fase G3** — Tratar `ce8fa5b3-5e7e-4043-858b-6d4b2ee02ad3`:
- Verificar se existem outras referências não mapeadas
- Decidir: remoção física com backup, ou manter documentado como dado legado
- Considerar se precisa de migration para `deleted_at` antes de soft delete
