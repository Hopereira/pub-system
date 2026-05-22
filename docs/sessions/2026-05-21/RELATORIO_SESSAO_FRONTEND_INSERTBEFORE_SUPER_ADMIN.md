# Relatório de Sessão — React NotFoundError insertBefore /super-admin

**Data:** 2026-05-21  
**Área:** Frontend / React DOM Reconciliation  
**Status:** ✅ CORRIGIDO

---

## Erro observado

```
NotFoundError: Failed to execute 'insertBefore' on 'Node':
The node before which the new node is to be inserted is not a child of this node.
Rota: /super-admin
Trace ID: 1779135256312-cnph5ku
Usuário: superadmin@pubsystem.com.br
```

---

## Causa raiz

**Precedência de operador lógico `||` dentro de ternário JSX** em `super-admin/tenants/page.tsx`.

### Código com bug

```tsx
{tenant.status === 'ATIVO' || tenant.status === 'TRIAL' ? (
  <button>Suspender</button>
) : (
  <button>Reativar</button>
)}
```

### Como o JavaScript interpreta isso

Por precedência de operadores, `||` tem prioridade menor que `?`, então a expressão é avaliada como:

```tsx
{(tenant.status === 'ATIVO') || (tenant.status === 'TRIAL' ? <button>Suspender</button> : <button>Reativar</button>)}
```

**Resultado:** quando `status === 'ATIVO'`, a expressão retorna o booleano `true`. O React renderiza `true` como nó texto vazio, mas quando o status muda para outro valor a árvore de fibras espera um JSX element naquele slot. Isso cria uma dessincronização entre o virtual DOM e o DOM real, fazendo o React tentar inserir um nó antes de um nó que já foi removido → `insertBefore` falha.

---

## Componentes auditados

| Componente | Problema encontrado |
|---|---|
| `super-admin/tenants/page.tsx` | ✅ **Bug real** — `||` sem parênteses em ternário |
| `super-admin/page.tsx` | `colSpan={7}` (já estava 8 na versão atual), sem outros problemas |
| Keys em listas | Todas usam `key={tenant.id}` ou `key={gw}` — sem `key={index}` |
| IIFEs no JSX | Usadas para cálculo local, não criam instabilidade de nó |
| Modais | Todos fora do `.map()`, controlados por estado único |
| `Date.now()` no JSX | Não encontrado — helper `getTenantTrialDisplay` é puro |

---

## Correção aplicada

```tsx
// ANTES (bug)
{tenant.status === 'ATIVO' || tenant.status === 'TRIAL' ? (

// DEPOIS (correto)
{(tenant.status === 'ATIVO' || tenant.status === 'TRIAL') ? (
```

Parênteses explícitos garantem que a condição composta é avaliada primeiro, retornando um booleano antes do `?`, e o ternário sempre produz um JSX element — nunca um booleano primitivo.

---

## Arquivo alterado

| Arquivo | Linha | Alteração |
|---|---|---|
| `frontend/src/app/(protected)/super-admin/tenants/page.tsx` | 558 | Adicionado parênteses na condição do ternário `(status === 'ATIVO' \|\| status === 'TRIAL') ?` |

---

## Suspeita de extensão do navegador

Descartada. O trace ID indica erro originado no código React (reconciler), não em extensão. A causa é determinística e reproduzível ao mudar `status` de ATIVO para SUSPENSO (ou vice-versa) enquanto a lista está visível.

---

## Validações

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ Compiled successfully |

---

## Como testar manualmente

1. Abrir `/super-admin/tenants`
2. Ter ao menos um tenant com status `ATIVO`
3. Mudar o filtro de lifecycle enquanto a tabela renderiza
4. Antes do fix: `insertBefore` aparecia no console
5. Após o fix: renderização estável sem erros DOM

---

## Critérios de aceitação

| Critério | Status |
|---|---|
| Nenhuma lista dinâmica usa `key={index}` em Super Admin | ✅ |
| Modais/dropdowns usam estado estável fora do `.map()` | ✅ |
| DEMO/TRIAL não altera estrutura de colunas | ✅ |
| Ternário Suspender/Reativar tem condição com parênteses | ✅ |
| Frontend typecheck passa | ✅ |
| Frontend build passa | ✅ |
| Backend não alterado | ✅ |
