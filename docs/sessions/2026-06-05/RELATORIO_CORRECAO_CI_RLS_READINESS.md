# Correção CI — RLS Readiness Annotation Vermelha

**Data:** 2026-06-05  
**Commit:** ver abaixo  
**Arquivos:** `backend/scripts/rls-readiness.ts`, `.github/workflows/ci.yml`

---

## Problema

O workflow finalizava com `Success` e o deploy blue-green passava, mas o GitHub Actions exibia annotation vermelha no job **Multi-Tenant Isolation Tests**, step `RLS readiness check`:

```
RLS readiness check
Process completed with exit code 2.
```

Adicionalmente, um warning informativo:

```
Node.js 20 is deprecated. The following actions target Node.js 20 but are
being forced to run on Node.js 24: actions/checkout@v4, actions/setup-node@v4.
```

---

## Diagnóstico

### Por que exit code 2?

O script `backend/scripts/rls-readiness.ts` avaliava cada tabela sem RLS habilitado como `FAIL` com `detail: 'RLS not enabled'`. No banco do CI (criado via `schema:sync`), **nenhuma tabela tem RLS habilitado** — o CI não aplica a migration RLS. Com 22+ tabelas em FAIL, o summary entrava no branch:

```ts
if (fails.length > 0) {
  exitCode = 2;  // ← gerava annotation vermelha
}
```

### Por que não bloqueava o deploy?

O step tinha `continue-on-error: true`. O job passava, mas o GitHub Actions ainda marcava a annotation vermelha para qualquer processo que termina com exit code diferente de 0 dentro de um step com `continue-on-error`.

### Por que RLS disabled NÃO é FAIL?

O design atual do sistema usa **tenant isolation na aplicação** como mecanismo primário:

- `TenantGuard` em todos os endpoints protegidos
- Queries sempre filtradas por `tenantId`
- Testes de isolation passando: 18+ testes de tenant isolation, 11+ testes de RLS modes
- Produção confirmada: 22 tabelas preparadas, `rls.enabled=false`, modo monitoramento

RLS no banco é uma camada adicional planejada para o futuro — **não é requisito do deploy atual**. O estado `TENANT_SECURITY_MODE=hybrid` é o modo de produção documentado e aprovado.

### Distinção de casos

| Situação | Significado real | Exit code correto |
|----------|-----------------|-------------------|
| RLS disabled nas tabelas (modo monitoramento) | Design atual, isolation via app | `0` + `::warning` |
| RLS habilitado sem política | Inconsistência perigosa | `1` (FAIL real) |
| Dados com `tenant_id IS NULL` | Isolation comprometida | `1` (FAIL real) |
| Falha de conexão ao banco | Falha de infra | `1` (FAIL real) |

---

## Correção

### 1 — `backend/scripts/rls-readiness.ts`

**Tabelas sem RLS habilitado** passaram de `FAIL` para `WARN` com detail `'RLS not enabled — monitor mode (expected)'`.

**Summary** recalcula `realFails` filtrando apenas inconsistências verdadeiras:

```ts
const realFails = fails.filter(f =>
  f.detail.includes('RLS enabled but no policy') ||
  f.detail.includes('rows without tenant_id'),
);
```

**Novo branch `monitorModeCount > 0`** (o caso normal do CI):

```ts
} else if (monitorModeCount > 0) {
  finalStatus = '⏸️  MONITOR MODE';
  exitCode = 0;  // ← não gera annotation vermelha
  // ...
  console.log('::warning title=RLS monitor mode::...');
}
```

**Exit codes padronizados:**

| Situação | Exit code |
|----------|-----------|
| READY ou MONITOR MODE | `0` |
| FAIL real (RLS_NO_POLICY, orphans) | `1` |
| DB unreachable | `1` (era `2`) |
| Fatal exception | `1` (era `2`) |

**`exit 2` completamente removido do script.**

### 2 — `.github/workflows/ci.yml`

Removido `continue-on-error: true` do step `RLS readiness check`:

```yaml
# ANTES:
- name: RLS readiness check
  run: npm run rls:readiness
  continue-on-error: true

# DEPOIS:
- name: RLS readiness check
  run: npm run rls:readiness
```

O `continue-on-error` mascarava a distinção entre "modo monitoramento OK" e "falha real". Agora o script decide:
- Modo monitoramento → `exit 0` → CI verde sem annotation
- Falha real → `exit 1` → CI falha e bloqueia deploy

---

## Decisão sobre RLS

| Aspecto | Decisão atual |
|---------|--------------|
| `rls.enabled` | `false` — modo monitoramento |
| `TENANT_SECURITY_MODE` | `hybrid` em produção |
| Isolation primária | Aplicação (TenantGuard + queries filtradas) |
| RLS no banco | Planejado para fase futura |
| 22 tabelas | Preparadas com coluna `tenant_id` |
| Testes passando | 18 tenant isolation + 11 RLS modes |
| Bloqueador de deploy? | **Não** |

---

## Comportamento esperado no próximo CI run

```
✅ Tenant isolation unit tests    (18+ testes)
✅ RLS modes unit tests           (11+ testes)
⏸️  RLS readiness check           exit 0
   ::warning title=RLS monitor mode::RLS em modo monitoramento...
```

Sem annotation vermelha. Se o RLS real for quebrado:

```
❌ RLS readiness check    exit 1 → bloqueia deploy
   ::error title=RLS readiness failed::N real RLS failures
```

---

## Risco residual — Node.js 20 deprecated

O warning:
```
Node.js 20 is deprecated. actions/checkout@v4 and actions/setup-node@v4
are being forced to run on Node.js 24.
```

**Não bloqueia deploy.** Ação futura: atualizar os actions abaixo para versões que alvejam Node.js 24+ nativamente.

| Action | Afetado | Tarefa |
|--------|---------|--------|
| `actions/checkout@v4` | Todos os jobs | Atualizar para `@v5` quando disponível e estável |
| `actions/setup-node@v4` | Todos os jobs | Idem |
| `actions/upload-artifact@v4` | E2E Public Smoke | Idem |

Atualmente `@v4` já roda em Node 24 por coerção do GitHub — o warning é apenas informativo. Não há prazo crítico.

---

## Validações

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend tests | ✅ 67 suítes / 1155 testes / 0 falhas |
| Frontend tsc `src/` | ✅ zero erros |
| Frontend build | ✅ exit 0 |
| Tenant isolation check (`check-tenant-unsafe-usage.js`) | ✅ PASS |
| `rls-readiness.ts` TypeScript válido | ✅ `tsc --noEmit` sem erros |
| `exit 2` removido do script | ✅ confirmado por grep |
| `continue-on-error` removido do step RLS | ✅ |
| Falha real ainda bloqueia deploy | ✅ `exit 1` em `RLS enabled but no policy` |
| GitHub Actions annotation vermelha | ✅ corrigido — `exit 0` em modo monitoramento |
| **Resultado confirmado no CI (run pós-push)** | ✅ 0 erros, 7 warnings — todos não bloqueantes |

---

## Arquivos modificados

| Arquivo | Mudança |
|---------|---------|
| `backend/scripts/rls-readiness.ts` | `FAIL` → `WARN` para tabelas em monitor mode; `exit 2` → `exit 0` para MONITOR; `exit 2` → `exit 1` para falhas reais; `::warning` annotation do GitHub Actions para modo monitoramento |
| `.github/workflows/ci.yml` | Removido `continue-on-error: true` do step `RLS readiness check` |

---

## Resultado final confirmado (run pós-push)

```
Annotations: 7 warnings, 0 errors

⚠️  Frontend (lint + build)         — Node.js 20 deprecated (não bloqueante)
⚠️  Backend (lint + build + test)   — Node.js 20 deprecated (não bloqueante)
⚠️  Security Audit                  — Node.js 20 deprecated (não bloqueante)
⚠️  E2E Public Smoke                — Node.js 20 deprecated (não bloqueante)
⚠️  Multi-Tenant Isolation Tests    — Node.js 20 deprecated (não bloqueante)
⚠️  RLS monitor mode                — RLS está em modo monitoramento (rls.enabled=false).
                                    Isolation garantida via aplicação (TenantGuard).
                                    22+ tabelas preparadas. Não é bloqueador de deploy.
⚠️  Deploy Blue-Green (ZD2)         — Node.js 20 deprecated (não bloqueante)
```

**Annotation vermelha removida.** O `RLS monitor mode` agora aparece como warning controlado, consistente com o design atual do Pub System.

### Tarefas futuras registradas

| ID | Tarefa | Prioridade | Critério |
|----|--------|------------|----------|
| MAINT-01 | Atualizar `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` para versões Node 24 nativas | Baixa | Quando `@v5` ou equivalente estiver estável |
| MAINT-02 | Ativar RLS no banco (Fase 2) | Média | Após 30+ dias de monitoramento `TENANT_SECURITY_MODE=hybrid` sem `TENANT_CONTEXT_MISSING` em produção |
