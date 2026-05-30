# Catálogo de Runbooks — Pub System

> **Propósito**: Guias de ação para administradores durante incidentes. Todos os comandos são somente para cópia — nunca são executados automaticamente.

## Acesso

- Endpoint: `GET /super-admin/runbooks` (Super Admin only)
- Endpoint: `GET /super-admin/runbooks/:slug`
- Endpoint: `GET /super-admin/runbooks/recommend?source=...&service=...&severity=...`
- UI: Modal de incidente no painel `/super-admin/incidentes` → seção "Runbook / Ação Recomendada"
- UI: Detalhe de erro em `/super-admin/erros` → sidebar "Runbook Sugerido" (apenas erros critical/error)

---

## Runbooks Disponíveis

| Slug | Título | Severidade | Categoria |
|------|--------|-----------|-----------|
| `p0-global-api-down` | API Global Indisponível | P0 | BACKEND |
| `p0-login-down` | Login Global ou Super Admin Quebrado | P0 | BACKEND |
| `p0-orders-down` | Pedidos / Comandas / Caixa Falhando | P0 | BACKEND |
| `p0-rollback-executed` | Rollback Global Executado | P0 | DEPLOY |
| `p0-rollback-failed` | Rollback Global FALHOU | P0 | DEPLOY |
| `p1-deploy-failed` | Deploy Blue-Green Falhou | P1 | DEPLOY |
| `p1-kill-switch-changed` | Kill Switch Ativado ou Desativado | P1 | INFRA |
| `p1-backup-degraded` | Backup Atrasado ou Falhou | P1 | BACKUP |
| `p1-redis-down` | Redis / BullMQ Indisponível | P1 | INFRA |
| `p1-disk-high` | Uso de Disco Alto | P1 | INFRA |
| `p1-frontend-react-errors` | Spike de Erros no Frontend | P1 | FRONTEND |
| `p1-tenant-only` | Problema em Tenant Específico | P1 | TENANT |
| `p1-websocket-down` | Tempo Real Falhando | P1 | WEBSOCKET |
| `p1-payment-webhook-failing` | Webhook de Pagamento Falhando | P1 | PAYMENT |

---

## Estrutura de um Runbook

```ts
interface RunbookDefinition {
  slug: string;
  title: string;
  severity: 'P0' | 'P1' | 'P2' | 'P3';
  category: RunbookCategory;
  symptoms: string[];           // Como identificar que este runbook se aplica
  firstChecks: string[];        // Primeiros passos de diagnóstico
  recommendedActions: string[]; // O que fazer
  safeCommands?: SafeCommand[]; // Comandos somente-cópia (nunca executados automaticamente)
  escalation: string[];         // Quando e como escalar
  docsPath?: string;            // Link para documentação completa

## ZD4.5 — Campos adicionais nos incidentes

A partir de ZD4.5, cada incidente criado automaticamente ganha:
- `impactScope` — classificação de escopo (ver `incident-impact-scope.md`)
- `affectedRoutes` — rotas extraídas do erro de origem
- `runbookSlug` + `recommendedAction` — vinculados automaticamente (ZD4.4)

Endpoints novos: `POST /super-admin/incidents/:id/acknowledge`  
e `POST /super-admin/incidents/from-client-error/:clientErrorId`
}

interface SafeCommand {
  label: string;
  command: string;
  dangerLevel: 'safe-readonly' | 'safe-action' | 'dangerous-manual-approval';
  requiresConfirmation: boolean;
}
```

---

## Atribuição Automática

O `IncidentsService.autoCreateOrUpdate()` chama `RunbooksService.resolveSlugForAutoIncident()` ao criar novos incidentes. A lógica de mapeamento está em `runbooks.service.ts`:

| source/service contém | runbook atribuído |
|-----------------------|-------------------|
| `rollback_failed` | p0-rollback-failed |
| `rollback_executed` | p0-rollback-executed |
| `deploy_failed`, `smoke_failed` | p1-deploy-failed |
| `kill_switch` | p1-kill-switch-changed |
| service=`backup` | p1-backup-degraded |
| service=`payment` | p1-payment-webhook-failing |
| `redis`, `bullmq` | p1-redis-down |
| `disk` | p1-disk-high |
| service=`frontend` | p1-frontend-react-errors |
| service=`websocket` | p1-websocket-down |
| service=`tenant` | p1-tenant-only |
| `/auth/login`, `login` | p0-login-down |
| `/pedidos`, `/comandas` | p0-orders-down |
| service=`api`, `health` | p0-global-api-down |

---

## Segurança

- Todos os endpoints são SUPER_ADMIN-only.
- Nenhum comando é executado automaticamente pelo sistema.
- Comandos marcados como `dangerous-manual-approval` exibem aviso visual e requerem confirmação humana antes de execução manual.
- Nenhum segredo, senha ou token é exposto nos runbooks.

---

## Adicionando Novos Runbooks

1. Edite `backend/src/modulos/runbooks/runbooks.registry.ts`
2. Adicione o novo `RunbookDefinition` ao array `RUNBOOKS`
3. Atualize o mapeamento em `RunbooksService.recommend()` se necessário
4. Adicione linha a este catálogo

Não é necessária migration de banco — runbooks são 100% estáticos no código.
