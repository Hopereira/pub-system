# Super Admin — Alertas Automáticos

## Visão Geral

O sistema de alertas automáticos para Super Admin centraliza notificações de eventos críticos de operação em um único painel (`/super-admin/notificacoes`). Os alertas são criados de forma **best-effort** (nunca quebram o fluxo chamador), **deduplicados** por janela de tempo, e carregam um `actionRoute` para navegação direta à fonte do problema.

---

## Arquitetura

```
Jobs / Services
    │
    ├─ BackupCheckJob ──────────────► SuperAdminAlertService.alert()
    ├─ TrialLifecycleJob ───────────► SuperAdminAlertService.alert()
    ├─ ClientErrorsService ─────────► notificationRepo.save() (direct, evita circular)
    └─ SupportService (SLA) ────────► SuperAdminNotificationService.create()
                                               │
                                               ▼
                                   super_admin_notifications (DB)
                                               │
                                               ▼
                              GET /super-admin/notifications
                                               │
                                               ▼
                              /super-admin/notificacoes (Frontend)
```

---

## SuperAdminAlertService

**Arquivo:** `backend/src/modulos/support/super-admin-alert.service.ts`

### Método principal

```typescript
await alertService.alert({
  type: SuperAdminAlertType.BACKUP_FAILED,
  severity: 'critical',
  title: 'Falha no backup detectada',
  message: 'Detalhes seguros sem PII.',
  source: 'backup_monitor',
  tenantId: 'uuid-do-tenant',   // opcional
  actionRoute: '/super-admin/backups', // opcional — calculado automaticamente
  dedupWindowMinutes: 60,        // opcional — padrão por severidade
});
```

### Deduplicação por janela

| Severidade | Janela padrão |
|------------|---------------|
| `critical` | 30 minutos    |
| `warning`  | 120 minutos   |
| `info`     | 1440 minutos (24h) |

A deduplicação verifica: mesmo `type` + `tenantId` + `sourceId` com `readAt IS NULL` dentro da janela.

### Feature flag

```env
SUPER_ADMIN_ALERTS_ENABLED=false   # desativa todos os alertas (default: ativo)
SUPER_ADMIN_ALERTS_DEDUP_WINDOW_MINUTES=60  # sobrescreve janela global
```

---

## Tipos de Alerta

| Tipo | Severidade | Origem | actionRoute |
|------|-----------|--------|-------------|
| `backup_failed` | critical/warning | BackupCheckJob | `/super-admin/backups` |
| `backup_recovered` | info | BackupCheckJob | `/super-admin/backups` |
| `restore_test_failed` | critical | BackupCheckJob | `/super-admin/backups` |
| `restore_test_recovered` | info | BackupCheckJob | `/super-admin/backups` |
| `sla_warning` | warning | SupportService | `/super-admin/suporte` |
| `sla_breached` | critical | SupportService | `/super-admin/suporte` |
| `sla_first_response_breached` | critical | SupportService | `/super-admin/suporte` |
| `sla_resolution_breached` | critical | SupportService | `/super-admin/suporte` |
| `ticket_critical` | critical | SupportService | `/super-admin/suporte` |
| `ticket_enterprise` | warning | SupportService | `/super-admin/suporte` |
| `client_errors_spike` | warning | ClientErrorsService | `/super-admin/erros` |
| `api_5xx_spike` | warning | (futuro) | `/super-admin/erros` |
| `trial_expiring_no_activity` | warning | TrialLifecycleJob | `/super-admin/tenants` |
| `trial_suspended` | warning | TrialLifecycleJob | `/super-admin/tenants` |
| `lead_stale` | info | (futuro) | `/super-admin/leads` |

---

## Spike de Erros Frontend

O `ClientErrorsService` detecta spikes automaticamente após cada erro reportado:

- **Threshold:** `SUPER_ADMIN_ERROR_SPIKE_THRESHOLD` (default: 10 erros)
- **Janela:** `SUPER_ADMIN_ERROR_SPIKE_WINDOW_MINUTES` (default: 10 minutos)
- **Dedup de alerta:** 30 minutos

```env
SUPER_ADMIN_ERROR_SPIKE_THRESHOLD=10
SUPER_ADMIN_ERROR_SPIKE_WINDOW_MINUTES=10
```

---

## Entidade

```typescript
// super_admin_notifications
{
  id: uuid,
  type: string,          // ver tabela acima
  severity: 'info' | 'warning' | 'critical',
  title: varchar(255),
  message: text,
  source: varchar(64),
  sourceId: uuid,
  tenantId: uuid,
  actionRoute: varchar(255),  // NOVO — adicionado na Fase 10
  readAt: timestamp,
  createdAt: timestamp,
}
```

**Migration:** `1749000000000-AddActionRouteToNotifications`

---

## Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| `GET` | `/super-admin/notifications` | Lista paginada com total e unread |
| `GET` | `/super-admin/notifications/unread-count` | Contagem de não lidas |
| `POST` | `/super-admin/notifications/:id/read` | Marcar como lida |
| `POST` | `/super-admin/notifications/read-all` | Marcar todas como lidas |

Todos exigem `cargo === 'SUPER_ADMIN'`.

---

## Segurança

- **Sem PII:** título e mensagem não devem conter e-mail, CPF, nome, senha ou token
- **Sem stack trace:** erros internos são resumidos com mensagem segura
- **Sem paths internos:** não expor caminhos de diretório ou variáveis de ambiente
- **Best-effort:** falha do alerta nunca lança exceção nem afeta o fluxo chamador
- **Tenant-scoped:** `tenantId` quando aplicável — alertas globais (backup) sem tenantId

---

## Testes

**Arquivo:** `backend/src/modulos/support/tests/super-admin-alert.spec.ts`

Cobertura dos 17 testes:
1. Criação básica de alerta crítico
2. Deduplicação dentro da janela
3. Criação após janela expirar
4. Ausência de PII/stack na mensagem
5–7. `actionRoute` automático por tipo (backup, trial, erros)
8. Best-effort — repositório com erro não lança exceção
9. Flag `SUPER_ADMIN_ALERTS_ENABLED=false`
10–14. Criação para todos os tipos (parameterized)
15. Truncamento de título a 255 chars
16. Truncamento de mensagem a 1000 chars
17. `actionRoute` customizado sobrescreve padrão

---

## Frontend

**Arquivo:** `frontend/src/app/(protected)/super-admin/notificacoes/page.tsx`

Melhorias na Fase 10:
- `TYPE_LABELS` expandido com 9 novos tipos
- Link de ação dinâmico via `actionRoute` (antes hardcoded para `/suporte`)
- `ACTION_ROUTE_LABELS` mapeando rota → label do link
- Fallback: se sem `actionRoute` mas com `sourceId`, exibe link para suporte

---

## Variáveis de Ambiente (resumo)

```env
# Controle global
SUPER_ADMIN_ALERTS_ENABLED=true          # false para desativar tudo
SUPER_ADMIN_ALERTS_DEDUP_WINDOW_MINUTES= # sobrescreve janela padrão por severidade

# Spike de erros frontend
SUPER_ADMIN_ERROR_SPIKE_THRESHOLD=10
SUPER_ADMIN_ERROR_SPIKE_WINDOW_MINUTES=10
```
