# Relatório de Correção — Monitor de Backup: Erro Legado e Status Contraditório

**Data:** 2026-06-05  
**Módulo:** `BackupRestoreTestService` / `/super-admin/backups`  
**Tipo:** Correção de bug — dado legado no JSONB + renderização de erro sem checar status

---

## Problema

### Sintoma observado em produção

A tela `/super-admin/backups` exibia simultaneamente:

- Status visual: `Passou ✓` (verde)
- Sanity checks: `plans`, `tenants`, `migrations`
- **Erro vermelho:** `createdb failed: Command failed: createdb -d [DB_URL_MASKED] restore_test_xxx — createdb: unrecognized option: d`

### Cadeia causal (raiz)

| Passo | O que aconteceu |
|-------|----------------|
| 1 | Versão antiga do serviço usava `createdb ['-d', restoreUrl, tempDbName]` — a flag `-d` foi removida no PostgreSQL 18 |
| 2 | Esse bug foi corrigido em 2026-05-30 (commit `b5eaa625`) → substituído por `psql -d URL -c 'CREATE DATABASE'` |
| 3 | Porém, o `persistTestResult` na época **não limpava** `restoreTestSafeError` do JSONB ao salvar um novo sucesso |
| 4 | Execução subsequente passou → `restoreTestStatus = passed`, `restoreTestSanityCounts` preenchido, mas `restoreTestSafeError` do erro antigo permaneceu no `metadata` JSONB |
| 5 | `getLastResult()` retornava `safeErrorMessage` **direto do JSONB sem filtrar por status** |
| 6 | Frontend renderizava `safeErrorMessage` **sem verificar `status === 'failed'`** |

### Bugs corrigidos nesta sessão

#### Bug 1 — Backend `getLastResult()` (raiz imediata)

`getLastResult()` retornava `restoreTestSafeError` do JSONB sem verificar o status atual, expondo erro legado mesmo quando o teste havia passado.

**Arquivo:** `backend/src/modulos/backup-monitor/backup-restore-test.service.ts`

```ts
// ANTES (linha 100):
safeErrorMessage: (meta?.restoreTestSafeError as string) ?? null,

// DEPOIS:
safeErrorMessage: currentStatus === BackupRestoreTestStatus.PASSED
  ? null
  : (meta?.restoreTestSafeError as string) ?? null,
```

#### Bug 2 — Frontend `page.tsx` (sintoma visível)

O card renderizava `safeErrorMessage` sem checar o status, exibindo erro antigo ao lado de "Passou ✓".

**Arquivo:** `frontend/src/app/(protected)/super-admin/backups/page.tsx`

```tsx
// ANTES:
{restoreTestResult.safeErrorMessage && (
  <div ...>Erro: {restoreTestResult.safeErrorMessage}</div>
)}

// DEPOIS:
{restoreTestResult.status === 'failed' && restoreTestResult.safeErrorMessage && (
  <div ...>Erro: {restoreTestResult.safeErrorMessage}</div>
)}
```

#### Confirmação — `persistTestResult` já estava correto

O método `persistTestResult` já continha o `delete prevMeta['restoreTestSafeError']` (corrigido em sessão anterior). Não houve regressão aqui — o dado legado no banco é pré-correção.

### Bug de `createdb -d` (já corrigido anteriormente)

Confirmado por `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD4_8_RESTORE_TEST_PRODUCAO.md`:  
O uso de `createdb -d URL` foi removido em 2026-05-30 (commit `b5eaa625`).  
O código atual usa corretamente:

```ts
'psql', ['-d', restoreUrl, '-c', `CREATE DATABASE "${tempDbName}"`, '--quiet']
```

Nenhuma ocorrência de `createdb` ou `dropdb` existe em `backend/src/` atualmente.

---

## Correção

| Item | Ação | Arquivo |
|------|------|---------|
| `getLastResult()` retorna erro legado quando `status = passed` | ✅ Corrigido — `safeErrorMessage: null` se `status === PASSED` | `backup-restore-test.service.ts` |
| Frontend renderiza erro sem checar status | ✅ Corrigido — condição `status === 'failed'` obrigatória | `backups/page.tsx` |
| Testes de regressão adicionados | ✅ 7 novos testes | `backup-restore-test.spec.ts` |

---

## Testes adicionados

**`getLastResult()` — 4 testes novos:**

| Teste | O que valida |
|-------|-------------|
| `retorna NOT_CONFIGURED quando não há registro no banco` | `createQueryBuilder` retornando null |
| `não retorna safeErrorMessage quando status é passed — mesmo com dado legado no JSONB` | **Regressão exata do bug** — registro com `restoreTestStatus=passed` + `restoreTestSafeError` legado → `safeErrorMessage` deve ser `null` |
| `retorna safeErrorMessage quando status é failed` | Erro real deve aparecer quando `status=failed` |

**`persistTestResult()` — 2 testes novos:**

| Teste | O que valida |
|-------|-------------|
| `limpa restoreTestSafeError quando novo teste passou` | Metadata sem `restoreTestSafeError` após `status=passed` |
| `mantém restoreTestSafeError quando teste falhou` | Metadata com `restoreTestSafeError` após `status=failed` |

---

## Regras de renderização (frontend) — pós correção

| Situação | UI correta |
|----------|-----------|
| Último teste passou | Card verde, sanity checks visíveis, **sem erro vermelho** |
| Último teste falhou | Card vermelho, `safeErrorMessage` visível |
| Erro antigo no JSONB + último teste passou | Backend retorna `safeErrorMessage: null`; frontend não renderiza erro |
| Histórico de eventos | Aba "Histórico" ainda mostra eventos com falhas antigas (`restore_test_failed`) |
| Teste em andamento | `status === 'running'` → spinner azul |

---

## Validações

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend testes | ✅ 67 suítes / 1155 testes / 0 falhas (+7 novos) |
| Frontend tsc `src/` | ✅ zero erros (erro pré-existente em `e2e/` não bloqueador) |
| Frontend build | ✅ exit 0 |
| `createdb` em `backend/src/` | ✅ zero ocorrências |
| `dropdb` em `backend/src/` | ✅ zero ocorrências |
| `safeErrorMessage` null quando `status=passed` | ✅ coberto por teste de regressão |
| Frontend não renderiza erro em `status=passed` | ✅ condição `status === 'failed'` aplicada |

---

## Arquivos modificados

| Arquivo | Tipo | Mudança |
|---------|------|---------|
| `backend/src/modulos/backup-monitor/backup-restore-test.service.ts` | fix | `getLastResult()` — `safeErrorMessage: null` quando `status === PASSED` |
| `frontend/src/app/(protected)/super-admin/backups/page.tsx` | fix | Erro vermelho condicional a `status === 'failed'` |
| `backend/src/modulos/backup-monitor/tests/backup-restore-test.spec.ts` | test | `createQueryBuilder` no `makeRepo`; 7 novos testes `getLastResult` + `persistTestResult` |

---

## Resumo

O backup em produção **não estava ruim**. O problema era exclusivamente na **exibição** de um erro legado gravado no banco antes da correção do `createdb -d`. Com as duas correções cirúrgicas (backend filtra erro por status, frontend só renderiza erro em `failed`), a UI agora é consistente: `Passou ✓` sem erro vermelho.
