# Relatório ZD5.2 — Correção Completa dos Runbooks de Incidentes

**Data:** 2026-06-17  
**Escopo:** RunbooksService, runbooks.registry, mapeamento contextual de sources  
**Produção:** nenhuma ação executada em produção

## Problema

O `RunbooksService` associava runbooks por regras genéricas de `source` e `service`, causando:

- `backup_inventory` → `p1-backup-degraded` (errado: inventário inconsistente não é emergência)
- `deploy_pipeline` → podia cair em `p0-global-api-down` (errado: deploy falho ≠ API down)
- `smoke_check` → `p1-deploy-failed` (errado: smoke falho pode ser problema de API, não deploy)

## Solução

### 1. Novo Runbook: `p2-backup-inventory-inconsistent`

Criado no `runbooks.registry.ts` com:
- **Severity:** P2 (não crítico)
- **Título:** "Inventário de Backups Inconsistente"
- **Instruções claras:** não criar backup manual, não publicar na status page, não tratar como emergência se houver backup recente válido
- **Quando escalar:** apenas se não houver backup válido, restore test falhar, ou evidência de exclusão não autorizada

### 2. Correção da Ordem de Associação

Regras específicas agora vêm **ANTES** dos fallbacks genéricos:

```
1. backup_inventory → p2-backup-inventory-inconsistent
2. backup_restore_test → p1-backup-degraded
3. backup_scan/monitor → p1-backup-degraded
4. [fallback] backup genérico → p1-backup-degraded

5. deploy_pipeline/github-actions → p1-deploy-failed
6. [fallback] deploy genérico → p1-deploy-failed

7. rollback_global → p0-rollback-executed
8. rollback_failed → p0-rollback-failed
9. [fallback] rollback genérico → p0-rollback-executed

10. emergency_flags/kill_switch → p1-kill-switch-changed

11. smoke_check (login/auth) → p0-login-down
12. smoke_check (pedidos) → p0-orders-down
13. smoke_check (genérico) → p0-global-api-down
```

### 3. Mapeamentos Específicos Corrigidos

| Source | Antes | Depois |
|--------|-------|--------|
| `backup_inventory` | `p1-backup-degraded` ❌ | `p2-backup-inventory-inconsistent` ✅ |
| `backup_scan` | `p1-backup-degraded` | `p1-backup-degraded` (mantido) |
| `backup_restore_test` | `p1-backup-degraded` | `p1-backup-degraded` (mantido) |
| `deploy_pipeline` | genérico/API | `p1-deploy-failed` ✅ |
| `github-actions` | genérico | `p1-deploy-failed` ✅ |
| `rollback_global` | genérico | `p0-rollback-executed` ✅ |
| `rollback_global_failed` | genérico | `p0-rollback-failed` ✅ |
| `emergency_flags` | genérico | `p1-kill-switch-changed` ✅ |
| `smoke_check` (genérico) | `p1-deploy-failed` ❌ | `p0-global-api-down` ✅ |
| `smoke_check_login` | genérico | `p0-login-down` ✅ |
| `smoke_check_pedidos` | genérico | `p0-orders-down` ✅ |

## Arquivos Alterados

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/modulos/runbooks/runbooks.registry.ts` | Novo runbook `p2-backup-inventory-inconsistent` (73 linhas) |
| `backend/src/modulos/runbooks/runbooks.service.ts` | Regras específicas antes de fallbacks genéricos (reescrito) |
| `backend/src/modulos/runbooks/tests/runbooks.service.spec.ts` | +17 testes de mapeamento contextual |

## Validação

| Comando | Resultado |
|---------|-----------|
| `npm run lint` | ✅ 0 erros / 150 warnings legados |
| `npm run build` | ✅ exit 0 |
| `npm test -- runbooks` | ✅ 49 testes passando |
| `npm test` | ✅ 71 suítes / 1243 testes |

## Compatibilidade

- ✅ Nenhuma migration criada
- ✅ Nenhuma entidade alterada
- ✅ Nenhuma tabela alterada
- ✅ Nenhum auth/tenant/scheduler/backup flow alterado
- ✅ Incidentes existentes preservados (apenas novos usam nova lógica)

## Critério de Aceite

Novo incidente:
```
source: backup_inventory
service: backup
severity: medium
```

Deve exibir:
```
Inventário de Backups Inconsistente (P2)
```

E não mais:
```
Backup Atrasado, Falhou ou Restore Test Falhou (P1)
```

O sistema agora orienta ações corretas para cada tipo de problema, sem criar falso positivo de emergência quando o problema é apenas inconsistência histórica de inventário.
