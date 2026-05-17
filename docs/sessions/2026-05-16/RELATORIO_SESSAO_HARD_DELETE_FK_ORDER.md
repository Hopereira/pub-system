# Relatório de Sessão — Correção de Hard Delete (Ordem de FK)

**Data:** 2026-05-16  
**Status:** ✅ CONCLUÍDO — aguardando verificação em produção

---

## Objetivo

Corrigir o `500 Internal Server Error` no endpoint `DELETE /super-admin/tenants/:id/hard` causado por violações de foreign key durante a deleção de dados do tenant.

---

## Contexto

O método `hardDeleteTenant` em `backend/src/common/tenant/services/super-admin.service.ts` deletava tabelas em ordem incorreta, violando foreign keys. Além disso, algumas queries SQL usavam nomes de colunas/tabelas incorretos (snake_case) quando o banco real usa camelCase (padrão TypeORM sem `SnakeCaseNamingStrategy`).

---

## Problemas corrigidos (por commit)

### Commit `291ae31` — Ordem inicial de deleção

**Erro:** FK violation `mesas` → `comandas`  
**Causa:** `mesas` era deletada antes de `comandas`  
**Fix:** Reordenar deleção; substituir TypeORM `repository.delete()` por `safeQuery` (SQL direto) para garantir execução explícita

### Commit `e3e2273` — Avaliacoes e retiradas_itens

**Erro:** FK violation `avaliacoes` → `comandas`  
**Causa:** `avaliacoes` não tem `onDelete: 'CASCADE'` na entidade; era deletada após `comandas`  
**Fix:** Adicionar step explícito para deletar `avaliacoes` antes de `comandas`

**Erro adicional:** FK `retiradas_itens` → `item_pedido` sem CASCADE  
**Fix:** Adicionar step explícito para deletar `retiradas_itens` antes de `item_pedido`

### Commit `38e5b66` — Coluna camelCase em avaliacoes

**Erro:** FK violation `avaliacoes` → `comandas` persistia após deploy  
**Causa raiz:** Query usava `WHERE comanda_id = $1` mas a coluna real no banco é `"comandaId"` (camelCase — TypeORM sem naming strategy). O `safeQuery` capturava o erro `"column does not exist"` silenciosamente e não deletava os registros.  
**Fix:** Mudar para `DELETE FROM avaliacoes WHERE tenant_id = $1` — usa `tenant_id` (snake_case confirmado no banco) em vez da coluna FK camelCase

### Commit `e04e6e1` — Tabelas e colunas incorretas (auditoria completa)

**Erro:** FK violation `ambientes` → `produtos`  
**Causa raiz (mesma):** Query usava `WHERE ambiente_id IN (...)` mas a coluna real em `produtos` é `"ambienteId"` (camelCase). Adicionalmente, `item_pedido` não é o nome real da tabela — o banco usa `itens_pedido`.

**Auditoria via `\d` no PostgreSQL:**

| Tabela | Coluna FK no código | Coluna real no banco | Problema |
|--------|--------------------|--------------------|---------|
| `itens_pedido` | `item_pedido` (nome da tabela) | `itens_pedido` | Tabela com nome errado |
| `itens_pedido` | `pedido_id` | `"pedidoId"` | camelCase |
| `produtos` | `ambiente_id` | `"ambienteId"` | camelCase |

**Fix:** Usar `WHERE tenant_id = $1` para todas as tabelas que possuem `tenant_id`, eliminando dependência de nomes de FK potencialmente inconsistentes.

---

## Ordem final de deleção (correta)

```
retiradas_itens → itens_pedido → pedidos → comanda_agregados → avaliacoes
→ comandas → mesas → produtos → pontos_entrega → ambientes
→ clientes → turnos → funcionarios → empresa → tenant
```

---

## Padrão definitivo adotado

> **Usar `WHERE tenant_id = $1` sempre que a tabela possui `tenant_id`**, em vez de `WHERE coluna_fk IN (subquery)`. Isso elimina o risco de nomes de coluna camelCase/snake_case incorretos.

---

## Entidades confirmadas sem `onDelete: 'CASCADE'` (precisam deleção explícita)

| Tabela | FK para | Relação |
|--------|---------|---------|
| `avaliacoes` | `comandas."comandaId"` | `@ManyToOne` sem CASCADE |
| `produtos` | `ambientes."ambienteId"` | `@ManyToOne` sem CASCADE |
| `pedidos` | `comandas."comandaId"` | `@ManyToOne` sem CASCADE |
| `itens_pedido` | `pedidos."pedidoId"` | `@ManyToOne` com CASCADE (mas tabela tinha nome errado no código) |

---

## Entidades com `onDelete: 'CASCADE'` (deleção automática — deletadas explicitamente mesmo assim)

| Tabela | FK para |
|--------|---------|
| `retiradas_itens` | `itens_pedido` |
| `comanda_agregados` | `comandas` |
| `sangrias` | `turnos`, `funcionarios` |
| `abertura_caixa` | `turnos`, `funcionarios` |
| `fechamento_caixa` | `turnos`, `funcionarios` |
| `movimentacao_caixa` | `funcionarios` |
| `medalhas_garcons` | `funcionarios` |
| `refresh_tokens` | `funcionarios` |
| `password_resets` | `funcionarios` |

---

## Arquivo alterado

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/common/tenant/services/super-admin.service.ts` | Reordenar steps de deleção; corrigir nomes de tabelas e colunas; usar `tenant_id` como critério de deleção |

---

## Commits desta sessão

| Commit | Mensagem |
|--------|---------|
| `291ae31` | fix(super-admin): corrigir ordem de delecao no hardDelete para respeitar FKs |
| `e3e2273` | fix(super-admin): adicionar avaliacoes e retiradas_itens na ordem de hard delete |
| `38e5b66` | fix(super-admin): corrigir nome da coluna em DELETE avaliacoes (comandaId camelCase, usar tenant_id) |
| `e04e6e1` | fix(super-admin): corrigir nomes reais de tabelas e colunas no hard delete (itens_pedido, ambienteId camelCase, usar tenant_id) |

---

## Validações

| Validação | Status |
|-----------|--------|
| Backend compila sem erros | ✅ (verificado nos commits anteriores) |
| CI/CD deploy executado | ✅ (commits `38e5b66` e `e04e6e1` pusheados para `main`) |
| Hard delete testado em produção | ⏳ Aguardando verificação após deploy do commit `e04e6e1` |

---

## Riscos residuais

- **Verificação em produção pendente** — o commit `e04e6e1` corrige os nomes de tabela/coluna, mas o hard delete não foi testado end-to-end após este commit. O usuário deve testar após o CI (~8 min).
- **Novas FKs futuras** — se novas entidades forem adicionadas sem `onDelete: 'CASCADE'` e referenciando entidades do tenant, o hard delete precisará ser atualizado novamente. Recomenda-se adicionar `onDelete: 'CASCADE'` nas entidades ou seguir o padrão `WHERE tenant_id = $1`.
- **Tabelas sem `tenant_id`** — entidades que não possuem `tenant_id` diretamente (ex: `retiradas_itens`, `comanda_agregados`) ainda dependem de subquery — mas com os nomes corretos de tabela/coluna agora confirmados via `\d` no banco.

---

## Critérios de aceitação

- [x] Ordem de deleção respeita todas as FKs conhecidas
- [x] Nomes de tabelas e colunas correspondem ao banco real
- [x] `safeQuery` usado em todos os steps (sem TypeORM `repository.delete()`)
- [x] Commits pusheados para `main`
- [ ] Hard delete testado sem erro `500` em produção (pendente)
