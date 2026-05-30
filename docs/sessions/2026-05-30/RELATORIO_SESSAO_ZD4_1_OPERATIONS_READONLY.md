# Fase ZD4.1 — Operations Overview Read-Only

**Data:** 2026-05-30  
**Sessão:** ZD4.1  
**Branch:** main (após ZD3)

---

## 1. Resumo Executivo

| Item | Status | Observação |
|---|---|---|
| `GET /super-admin/operations/deploy-status` | ✅ | Lê `active-color`, `releases.json`, `rollback.log` |
| `GET /super-admin/operations/infra-status` | ✅ | Redis, BullMQ, Disco, Banco |
| `GET /super-admin/operations/smoke-status` | ✅ | `/health` e `/health/ready` on-demand |
| `GET /super-admin/operations/overview` | ✅ | Agrega os 3 acima em uma chamada |
| Platform Health compatível | ✅ | Nenhum campo removido, contrato mantido |
| Card Deploy Ativo | ✅ | Cor, porta, commit, rollback disponível |
| Card Infraestrutura | ✅ | Redis, BullMQ, Banco, Disco com latência |
| Card Smoke | ✅ | Botão "Verificar agora" read-only |
| Segurança SUPER_ADMIN-only | ✅ | `checkSuperAdmin` em todos os endpoints |
| Zero migration | ✅ | Nenhum schema alterado |
| Zero alteração de scripts | ✅ | rollback-global.sh, emergency-flags.sh intocados |
| Zero alteração de CI/CD | ✅ | ci.yml intocado |
| Backend build | ✅ | `nest build` — exit 0 |
| Backend testes | ✅ | 62 suítes / 1031 testes — todos passando |
| Frontend typecheck | ✅ | Erro pré-existente em `e2e/` (ZD2, não nosso) |
| Frontend build | ✅ | `next build` — 78 páginas — exit 0 |

---

## 2. Arquivos criados/alterados

| Arquivo | Tipo | Alteração |
|---|---|---|
| `backend/src/modulos/operations/operations.module.ts` | Novo | Módulo NestJS |
| `backend/src/modulos/operations/operations.service.ts` | Novo | Lógica de leitura filesystem + infra + smoke |
| `backend/src/modulos/operations/operations.controller.ts` | Novo | Endpoints REST SUPER_ADMIN-only |
| `backend/src/modulos/operations/dto/operations-status.dto.ts` | Novo | DTOs de retorno (sem decorators, só interfaces) |
| `backend/src/modulos/operations/tests/operations.service.spec.ts` | Novo | 15 testes unitários do service |
| `backend/src/modulos/operations/tests/operations.controller.spec.ts` | Novo | 8 testes unitários do controller |
| `backend/src/app.module.ts` | Alterado | Import + registro do `OperationsModule` |
| `frontend/src/services/operationsService.ts` | Novo | Serviço frontend com 4 métodos |
| `frontend/src/app/(protected)/super-admin/incidentes/page.tsx` | Alterado | 3 cards read-only + estado + funções de load |

---

## 3. Endpoints criados

| Endpoint | Guard | Retorno |
|---|---|---|
| `GET /super-admin/operations/deploy-status` | JwtAuthGuard + SUPER_ADMIN | `DeployStatusDto` |
| `GET /super-admin/operations/infra-status` | JwtAuthGuard + SUPER_ADMIN | `InfraStatusDto` |
| `GET /super-admin/operations/smoke-status` | JwtAuthGuard + SUPER_ADMIN | `SmokeStatusDto` |
| `GET /super-admin/operations/overview` | JwtAuthGuard + SUPER_ADMIN | `OperationsOverviewDto` |

### Fontes de dados

| Endpoint | Fonte | Fallback |
|---|---|---|
| `deploy-status` | `~/pub-system/deploy/active-color`, `releases.json`, `rollback.log` via `OPERATIONS_DEPLOY_DIR` | `status: unknown`, sem 500 |
| `infra-status` | Redis via CACHE_MANAGER, DB via DataSource, disco via `df` | item individual `degraded/unknown`, resposta parcial |
| `smoke-status` | HTTP GET interno `/health` e `/health/ready` | `status: down`, sem 500 |

### Variáveis de ambiente (opcionais)

| Var | Default | Descrição |
|---|---|---|
| `OPERATIONS_DEPLOY_DIR` | `~/pub-system/deploy` | Caminho do deploy no container |
| `OPERATIONS_DISK_PATH` | `/` | Mount point para verificação de disco |
| `OPERATIONS_DISK_WARNING_PCT` | `80` | % uso para `degraded` |
| `OPERATIONS_DISK_CRITICAL_PCT` | `90` | % uso para `down` |
| `OPERATIONS_INTERNAL_API_URL` | `http://localhost:3001` | URL interna para smoke |

---

## 4. Validação visual

| Tela | Resultado |
|---|---|
| `/super-admin/incidentes` | Card **Deploy Ativo** — cor ativa, porta, commit, rollback disponível |
| `/super-admin/incidentes` | Card **Infraestrutura** — Redis, BullMQ, Banco, Disco com status e latência |
| `/super-admin/incidentes` | Card **Smoke Check** — botão "Verificar agora", resultados `/health` e `/health/ready` |
| `/super-admin/incidentes` | Lista de incidentes existente: **intacta, sem regressão** |
| `/super-admin/platform-health` | Contrato mantido: campos anteriores presentes |

---

## 5. Testes executados

| Comando | Resultado |
|---|---|
| `npm run build` (backend) | ✅ exit 0 |
| `npm test -- --testPathPattern="operations"` | ✅ 23 testes novos passando |
| `npm test` (suíte completa) | ✅ 62 suítes / 1031 testes — exit 0 |
| `npm run build` (frontend) | ✅ exit 0, 78 páginas |

---

## 6. Riscos residuais

| Risco | Status |
|---|---|
| **Alertas externos ainda não existem** | P0 aberto — se API cair, admin só saberá pelo painel |
| `deploy-status` retorna `unknown` no container se `OPERATIONS_DEPLOY_DIR` não estiver montado | Esperado — sem impacto funcional |
| Disco: `df` pode não funcionar em alguns ambientes container sem shell | Fallback para `unknown`, sem crash |
| Runbooks ainda não acoplados aos incidentes | ZD4.4 |
| Incidentes automáticos de deploy/rollback ainda não existem | ZD4.2 |
| Rollback e kill switch continuam via SSH | Intencional nesta fase |

---

## 7. Critérios de aceite — checklist final

- [x] `GET /super-admin/operations/deploy-status` existe
- [x] `GET /super-admin/operations/infra-status` existe
- [x] `GET /super-admin/operations/smoke-status` existe
- [x] `/super-admin/platform-health` continua compatível
- [x] `/super-admin/incidentes` mostra deploy ativo
- [x] `/super-admin/incidentes` mostra Redis/BullMQ/disco
- [x] `/super-admin/incidentes` mostra smoke on-demand
- [x] Nenhum botão de ação perigosa criado
- [x] Arquivo ausente não gera 500 (retorna `unknown`)
- [x] Endpoints são SUPER_ADMIN-only
- [x] Backend build passa
- [x] Backend testes passam (1031/1031)
- [x] Frontend typecheck (erro pré-existente em e2e/, não introduzido aqui)
- [x] Frontend build passa
- [x] Documentação de sessão criada

---

## 8. Próxima fase recomendada

**ZD4.3 — Alertas externos mínimos (Telegram/e-mail/webhook)**

Prioridade: **P0 aberto**. Se o painel/API cair, o admin precisa ser avisado fora do sistema.
Escopo mínimo: 1 canal (Telegram ou e-mail) para P0/P1 com webhook configurável.
