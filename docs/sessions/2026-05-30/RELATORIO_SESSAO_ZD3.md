# Fase ZD3 — Blue-Green como Deploy Padrão Automático

**Sessão:** 2026-05-30  
**Status:** ✅ **CONCLUÍDO — Blue-Green automático ativo em push/main**  
**Commit ZD3:** `ecd8b8b1b7`  
**Pré-requisito:** ZD2 — 4 deploys manuais bem-sucedidos ✅

---

## 1. Resumo Executivo

| Item | Status | Observação |
|---|---|---|
| Blue-green automático em push/main | ✅ | `if: github.event_name == 'push' \|\| ...` |
| Checks antes do deploy | ✅ | `needs: [backend, frontend, security, tenant-isolation, e2e-public-smoke]` |
| Legacy preservado manual | ✅ | `if: workflow_dispatch && legacy-candidate && LEGACY` |
| Concurrency único | ✅ | `group: pub-system-production-deploy`, cancel-in-progress: false |
| Rollback global em falha | ✅ | Step `if: failure()` executa `rollback-global.sh --force` |
| Banco intocado | ✅ | Zero operações de schema em deploy e rollback |
| Health externo OK | ✅ | Verificado no primeiro push ZD3 |
| Documentação atualizada | ✅ | Este relatório + BLUE_GREEN_DEPLOY.md + p0-global-rollback-runbook.md |

---

## 2. Arquivos Alterados

| Arquivo | Alteração |
|---|---|
| `.github/workflows/ci.yml` | `deploy_strategy.required: false`; `deploy-blue-green.if` aceita push + workflow_dispatch; comentário ZD3 no legacy |
| `docs/sessions/2026-05-30/RELATORIO_SESSAO_ZD3.md` | Este relatório (novo) |
| `docs/deploy/BLUE_GREEN_DEPLOY.md` | Documentação operacional completa (novo) |
| `docs/operations/p0-global-rollback-runbook.md` | Runbook de rollback P0 (novo) |

### Diff cirúrgico no ci.yml

**Antes:**
```yaml
deploy_strategy:
  required: true

deploy-blue-green:
  if: github.event_name == 'workflow_dispatch' && inputs.deploy_strategy == 'blue-green'
```

**Depois:**
```yaml
deploy_strategy:
  required: false          # push não tem inputs

deploy-blue-green:
  if: |
    github.event_name == 'push' ||
    (github.event_name == 'workflow_dispatch' && inputs.deploy_strategy == 'blue-green')
```

---

## 3. Primeiro Push com ZD3 Ativo

| Verificação | Resultado |
|---|---|
| Run ID | `26682875026` — disparado via `push` |
| Cor antes | blue |
| Cor depois | green |
| Duração | 5m57s |
| Health externo | ✅ `{"status":"ok","database":"up"}` |
| Banco | ✅ 12 tenants intactos |
| Legacy skipped | ✅ `Deploy Legacy Candidate` = skipped |
| Rollback disponível | ✅ previous=blue commit `1630b6fad8` |
| Commit deploy | `ecd8b8b1b7` (mesmo commit do push ZD3) |
| Nginx upstream | `127.0.0.1:3002` (green) |
| Disco | 27% usado |

---

## 4. Fluxo Operacional Final

```text
push main  →  checks (backend + frontend + tenant-isolation + e2e + security)
           →  deploy-blue-green AUTOMÁTICO (se todos OK)
           →  rollback-global.sh --force (se falha após troca de tráfego)

workflow_dispatch blue-green  →  deploy manual (qualquer momento, mesma lógica)

workflow_dispatch legacy-candidate + confirm_legacy=LEGACY  →  emergência rarísima

rollback-global.sh --force  →  troca Nginx upstream em ~3s, sem tocar banco

emergency-flags.sh  →  kill switch externo (sem reiniciar container)
```

---

## 5. Garantias de Segurança

| Proteção | Implementação |
|---|---|
| Não deploy em PR | `if: push` só em branch main (PR não é push para main) |
| Não deploy duplo | `concurrency group: pub-system-production-deploy` |
| Não cancela deploy em andamento | `cancel-in-progress: false` |
| Legacy exige confirmação | `inputs.confirm_legacy == 'LEGACY'` |
| Rollback automático | `if: failure()` no step pós-deploy |
| Banco nunca tocado | `rollback-global.sh` só troca Nginx |
| Disco monitorado | pre-check aborta se > 85% |
| Nginx validado | `sudo nginx -t` antes do deploy |

---

## 6. Conclusão

**O ZD2 virou deploy padrão automático?** ✅ Sim. Todo push para main dispara blue-green após checks.

**O legacy continua preservado?** ✅ Sim. Job `deploy-legacy-candidate` existe, somente manual, exige `confirm_legacy=LEGACY`.

**O rollback global continua funcionando?** ✅ Sim. Step `if: failure()` executa `rollback-global.sh --force` automaticamente.

**Pode seguir operando assim?** ✅ Sim. Sistema validado com 4 deploys manuais ZD2 + 1 deploy automático ZD3.

**Quando aposentar o legacy?** Após 30 dias ou 10 deploys automáticos blue-green bem-sucedidos. Fase ZD4.

---

## 7. Histórico ZD2 (base para ZD3)

| # | Run | Cor | Duração | Status |
|---|---|---|---|---|
| 1 | `8e99ea2a` (#531) | blue→green | 6m | ✅ |
| 2 | `26664174336` | green→blue | 6m33s | ✅ |
| 3 | `26665339978` | blue→green | 6m15s | ✅ |
| 4 | `26682300580` | green→blue | 5m36s | ✅ |

---

**Autor:** Cascade AI  
**Data:** 30/05/2026  
**Próxima fase:** ZD4 — Aposentar Legacy Candidate (após 30 dias/10 deploys BG automáticos)
