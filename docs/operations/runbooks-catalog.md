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
| `p2-backup-inventory-inconsistent` | Inventário de Backups Inconsistente | P2 | BACKUP |
| `p1-backup-degraded` | Backup Atrasado, Falhou ou Restore Test Falhou | P1 | BACKUP |
| `p1-redis-down` | Redis / BullMQ Indisponível | P1 | INFRA |
| `p1-disk-high` | Uso de Disco Alto | P1 | INFRA |
| `p1-frontend-react-errors` | Spike de Erros no Frontend | P1 | FRONTEND |
| `p1-tenant-only` | Problema em Tenant Específico | P1 | TENANT |
| `p1-tenant-hard-delete` | Hard Delete de Tenant  Operação Irreversível | P1 | TENANT |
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

## ZD4.8 — Backup Restore Test Automático

A partir de ZD4.8, o sistema valida automaticamente que o backup pode ser restaurado:

### Como funciona

1. **Job cron semanal** (`BackupCheckJob.runScheduledRestoreTest`) — toda segunda-feira às 3h
2. **Ativado por** `BACKUP_RESTORE_TEST_ENABLED=true` (default: false — não ativo em produção sem configuração manual)
3. **Banco isolado** — cria `restore_test_TIMESTAMP_HASH` dentro do mesmo Postgres, **nunca** toca em produção
4. **Cleanup garantido** — banco temporário é dropado mesmo em falha

### Variáveis de ambiente necessárias

| Variável | Padrão | Descrição |
|---|---|---|
| `BACKUP_RESTORE_TEST_ENABLED` | `false` | Ativar restore test automático |
| `BACKUP_RESTORE_TEST_DATABASE_URL` | — | URL do Postgres para criar DB temporário (≠ banco de produção) |
| `BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB` | `512` | Tamanho máximo do backup para testar |
| `BACKUP_RESTORE_TEST_TIMEOUT_SECONDS` | `300` | Timeout total em segundos |
| `BACKUP_RESTORE_TEST_RETENTION_DAYS` | `7` | Retenção dos eventos de validação |

### Status possíveis no painel

| Status | Significado |
|---|---|
| `not_configured` | `BACKUP_RESTORE_TEST_ENABLED=false` ou URL não definida |
| `not_tested` | Nunca executado desde criação do registro |
| `passed` | Último restore test passou ✓ |
| `failed` | Último restore test falhou — incidente criado automaticamente |
| `skipped` | Backup grande demais ou nenhum backup disponível |
| `running` | Teste em andamento |
| `disabled` | Desativado por env |

### Segurança

- `validateRestoreUrlSafety()` bloqueia qualquer URL que aponte para o banco de produção
- `PROIBIDO`: `docker system prune --volumes` (apaga `pub_postgres_data`)
- Cleanup é chamado no `finally` — DB temporário nunca fica sobrando em caso normal
- Se cleanup falhar: verificar via `docker exec pub-postgres psql -U pubuser -c '\l' | grep restore_test`

### Endpoints

- `GET /super-admin/backups/restore-test/status` — último resultado
- `POST /super-admin/backups/restore-test/run` — executar manualmente
- `GET /super-admin/backups/restore-test/events` — histórico de eventos

---

## Adicionando Novos Runbooks

1. Edite `backend/src/modulos/runbooks/runbooks.registry.ts`
2. Adicione o novo `RunbookDefinition` ao array `RUNBOOKS`
3. Atualize o mapeamento em `RunbooksService.recommend()` se necessário
4. Adicione linha a este catálogo

Não é necessária migration de banco — runbooks são 100% estáticos no código.
