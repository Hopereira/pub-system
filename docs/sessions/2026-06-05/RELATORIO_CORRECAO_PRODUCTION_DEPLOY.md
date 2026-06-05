# Correção de Documentação de Deploy de Produção

**Data:** 2026-06-05  
**Tipo:** Correção de documentação — remoção de instruções legadas perigosas  
**Resultado:** ✅ Concluído

---

## Problema

`docs/deploy/production-deploy.md` foi atualizado para v2.0 (blue-green) no cabeçalho,
mas ainda continha blocos legados com instruções proibidas que contradiziam o próprio
cabeçalho. Além disso, outros 5 documentos operacionais ativos também instruíam comandos
proibidos como método de ação real.

### Instruções proibidas encontradas

| Documento | Instrução | Seção |
|-----------|-----------|-------|
| `production-deploy.md` | `git pull origin main` na VM | 3.2 Deploy Manual |
| `production-deploy.md` | `docker compose up -d --build` na VM | 3.2 Deploy Manual |
| `production-deploy.md` | `./scripts/rollback.sh` | 3.2, 7.2, 10 |
| `production-deploy.md` | `git pull origin main` | 3.3 Hotfix |
| `production-deploy.md` | `docker compose up -d --build --no-deps backend` | 3.3 Hotfix |
| `production-deploy.md` | Rollback automático via `deploy.sh` | 7.1 |
| `production-deploy.md` | `git checkout <hash>` + `docker compose up --build` | 7.4 |
| `production-deploy.md` | SSH + `./scripts/deploy.sh` | 9. Checklist |
| `production-deploy.md` | `./scripts/rollback.sh` | 9. Pos-deploy |
| `production-deploy.md` | `docker system prune -af --volumes` | 10. Disco cheio |
| `incident-response-playbook.md` | `docker system prune --volumes --filter "until=24h"` | Disco cheio |
| `PRODUCTION_OPERATIONS.md` | `git pull origin main` + `docker build` na VM | 5. Deploy Manual |
| `PRODUCTION_OPERATIONS.md` | `bash scripts/rollback.sh --force` | 6. Rollback |
| `DEPLOYMENT_GUIDE.md` | `docker build` na VM | 2.4 |
| `DEPLOYMENT_GUIDE.md` | `git pull` + `docker build` na VM | 3. Manual |
| `DEPLOYMENT_GUIDE.md` | `bash scripts/rollback.sh --force` | 4. Rollback |
| `production-readiness.md` | `bash scripts/rollback.sh --force` | Instruções de rollback |
| `INCIDENT_RUNBOOK.md` | `bash scripts/rollback.sh --code-only --force` (3x) | 2, 3, Quickref |
| `MIGRATIONS_EXPAND_CONTRACT.md` | `scripts/rollback.sh --code-only --force` | 6. Emergência |

### Por que são proibidas

| Instrução | Motivo |
|-----------|--------|
| `git pull` na VM | VM Oracle sem credenciais GitHub SSH |
| `docker build` na VM | VM tem 1GB RAM — OOM kill garantido (~30min sem sucesso) |
| `scripts/deploy.sh` | Bloqueado com `exit 1` desde 2026-06-05 |
| `scripts/rollback.sh` | Faz `git checkout HEAD~1` + `docker build` na VM (pré-ZD3) |
| `docker system prune --volumes` | Remove `infra_postgres_data` — perda total do banco |

---

## Arquivos corrigidos

| Arquivo | Alteração |
|---------|-----------|
| `docs/deploy/production-deploy.md` | Seções 3.2, 3.3, 7.1–7.4, 9 Checklist, 10 Disco cheio |
| `docs/observability/incident-response-playbook.md` | Seção disco cheio: `prune --volumes` → `image prune` + `builder prune` |
| `docs/operations/PRODUCTION_OPERATIONS.md` | Seções 5 Deploy e 6 Rollback |
| `docs/deploy/DEPLOYMENT_GUIDE.md` | Seções 2.4, 3 Manual, 4 Rollback |
| `docs/deploy/production-readiness.md` | Instruções de rollback |
| `docs/deploy/INCIDENT_RUNBOOK.md` | 3 ocorrências de `rollback.sh` + referência |
| `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md` | Seção 6 Emergência |

---

## Validações

| Validação | Resultado |
|-----------|-----------|
| Busca por `scripts/rollback.sh` como instrução ativa em `docs/deploy/` | ✅ Zero ocorrências |
| Busca por `scripts/rollback.sh` como instrução ativa em `docs/operations/` | ✅ Zero ocorrências |
| Busca por `git pull origin` como instrução ativa | ✅ Apenas em contextos de "NUNCA" |
| Busca por `docker build` como instrução ativa | ✅ Apenas em contextos de "NUNCA" |
| Busca por `docker compose.*--build` como instrução ativa | ✅ Apenas em contextos de "NUNCA" |
| Busca por `docker system prune --volumes` como instrução ativa | ✅ Apenas em contextos de "NUNCA" |
| `scripts/deploy.sh` referenciado como método ativo | ✅ Zero — apenas em "NUNCA" e histórico |

---

## Padrão adotado

| Cenário | Método aprovado |
|---------|----------------|
| Deploy normal | `git push origin main` → CI/CD |
| Deploy em emergência | `gh workflow run ci.yml --ref main` |
| Hotfix urgente | branch → PR → push main → CI |
| Rollback (cor anterior disponível) | `./scripts/rollback-global.sh` |
| Rollback (cor anterior removida) | `git revert HEAD && git push origin main` |
| Rollback de banco | `./scripts/restore-db.sh <backup>` (destrutivo, com autorização) |
| Liberar espaço em disco | `docker image prune -af` + `docker builder prune -af` + `journalctl --vacuum` |

---

## Documentos não alterados (corretos ou históricos)

| Arquivo | Motivo |
|---------|--------|
| `docs/README.md` | Já continha `docker system prune --volumes` em bloco "NUNCA" ✅ |
| `docs/operations/p0-global-rollback-runbook.md` | Já em bloco "proibido" ✅ |
| `docs/operations/runbooks-catalog.md` | Já marcado `PROIBIDO` ✅ |
| `.windsurf/workflows/protocolo.md` | Já em bloco "NUNCA" ✅ |
| `docs/operations/ZD4-FINAL-validacao-producao.md` | Já em bloco "NUNCA" ✅ |
| `docs/sessions/2026-05-26/CORRECAO_CI_DEPLOY_BUNDLE_INVALIDO.md` | Relatório histórico ✅ |
| `docs/sessions/2026-05-28/ZD2-VALIDACAO-RELATORIO.md` | Relatório histórico ✅ |
| `docs/deploy/archive/` | Documentos arquivados — não são instruções ativas ✅ |

---

## Critério de aceite

- [x] `production-deploy.md` não instrui `git pull` na VM
- [x] `production-deploy.md` não instrui build Docker na VM
- [x] `production-deploy.md` não instrui execução de `scripts/deploy.sh`
- [x] `production-deploy.md` não instrui `docker system prune --volumes`
- [x] Rollback documentado usa `rollback-global.sh` ou fluxo blue-green via CI
- [x] Hotfix documentado passa por CI/CD
- [x] Deploy manual direto na VM está explicitamente não aprovado
- [x] Menções a comandos antigos aparecem apenas como "❌ NUNCA" ou histórico
- [x] Relatório criado (`RELATORIO_CORRECAO_PRODUCTION_DEPLOY.md`)
- [x] `incident-response-playbook.md` corrigido (disco cheio)
- [x] `PRODUCTION_OPERATIONS.md` corrigido (deploy e rollback)
- [x] `DEPLOYMENT_GUIDE.md` corrigido (build, deploy manual, rollback)
- [x] `INCIDENT_RUNBOOK.md` corrigido (3 ocorrências)
- [x] `MIGRATIONS_EXPAND_CONTRACT.md` corrigido (emergência)
