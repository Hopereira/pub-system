# Alertas Externos — ZD4.3

Sistema de alertas externos mínimos para P0/P1. Envia notificações fora do painel quando eventos críticos ocorrem, garantindo que o admin seja notificado mesmo se o painel/API estiver fora do ar.

---

## Variáveis de Ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `ALERTING_ENABLED` | `false` | Habilita/desabilita todos os canais externos |
| `ALERTING_TELEGRAM_ENABLED` | `false` | Habilita canal Telegram |
| `ALERTING_TELEGRAM_BOT_TOKEN` | — | Token do bot Telegram (`bot<TOKEN>`) |
| `ALERTING_TELEGRAM_CHAT_ID` | — | Chat ID de destino (pode ser negativo para grupos) |
| `ALERTING_EMAIL_ENABLED` | `false` | Habilita canal e-mail |
| `ALERTING_EMAIL_TO` | — | E-mail de destino para alertas |
| `ALERTING_WEBHOOK_ENABLED` | `false` | Habilita webhook genérico |
| `ALERTING_WEBHOOK_URL` | — | URL do webhook |
| `ALERTING_WEBHOOK_SECRET` | — | Secret enviado no header `X-Alerting-Secret` |
| `ALERTING_SEND_INFO` | `false` | Se `true`, envia também alertas de severidade `info` |

> **Padrão seguro:** todos os canais desabilitados por padrão. Não envia nada sem configuração explícita.

---

## Severidades

| Severidade | Enviado externamente | Condição |
|---|---|---|
| `critical` | ✅ Sempre (se canal habilitado) | |
| `warning` | ✅ Sempre (se canal habilitado) | |
| `info` | ⚠️ Apenas se `ALERTING_SEND_INFO=true` | |

---

## Canais Implementados

### Telegram

Usa a API REST do Telegram (`sendMessage`). Não requer dependência adicional — usa `fetch` nativo.

**Como configurar:**
1. Crie um bot em `@BotFather` → obtenha o `TOKEN`
2. Adicione o bot ao grupo de alertas e obtenha o `CHAT_ID`
3. Configure as variáveis de ambiente
4. Defina `ALERTING_ENABLED=true` e `ALERTING_TELEGRAM_ENABLED=true`

**Formato da mensagem:**
```
🚨 Pub System — CRITICAL
Título do alerta
Descrição sanitizada
Origem: backup_monitor
Ação: /super-admin/backups
```

**Timeout:** 8 segundos. Falha silenciosa com log `warn`.

---

### E-mail

Reutiliza o `EmailService` existente (Nodemailer, SMTP). Requer `EMAIL_ENABLED=true` + SMTP configurado.

**Formato:** HTML simples + texto plano. Subject: `🚨 [CRITICAL] Título`.

**Fallback:** Se `EmailService` não estiver disponível, ignora silenciosamente.

---

### Webhook Genérico

Envia `POST` para `ALERTING_WEBHOOK_URL` com payload JSON sanitizado.

**Payload:**
```json
{
  "severity": "critical",
  "title": "Título sanitizado",
  "message": "Mensagem sanitizada",
  "source": "backup_monitor",
  "service": null,
  "actionRoute": "/super-admin/backups",
  "incidentId": null,
  "sentAt": "2026-05-30T10:00:00.000Z"
}
```

> `tenantId` e `metadata` **nunca** são enviados no payload do webhook.

**Timeout:** 6 segundos. Header `X-Alerting-Secret` incluído se configurado.

---

## Eventos que disparam alertas externos

Todos os eventos `critical` ou `warning` criados pelo `SuperAdminAlertService` disparam alertas externos automaticamente:

| Evento | Severidade | Trigger |
|---|---|---|
| `backup_failed` | critical/warning | BackupCheckJob, BackupMonitorService |
| `backup_recovered` | info | BackupCheckJob |
| `restore_test_failed` | critical | BackupRestoreTestService |
| `sla_breached` | critical | SLA Monitor |
| `sla_warning` | warning | SLA Monitor |
| `client_errors_spike` | critical/warning | ClientErrorsMonitor |
| `api_5xx_spike` | critical/warning | ClientErrorsMonitor |
| `ticket_critical` | critical | SupportService |
| `trial_suspended` | warning | TrialLifecycleJob |
| `trial_expiring_no_activity` | warning | TrialLifecycleJob |
| `lead_stale` | warning | CommercialLeadJob |

---

## Sanitização

O helper `alert-sanitizer.ts` remove/mascara antes de qualquer envio externo:

- `password=`, `senha=`, `token=`, `authorization=`, `cookie=`, `refresh_token=`, `access_token=`, `secret=`
- Bearer tokens (JWT)
- CPF/CNPJ completo
- Telefone completo
- Número de cartão de crédito
- Stack traces (`at Object...`)
- Queries SQL brutas (SELECT/INSERT/UPDATE/DELETE)

**Limite:** mensagem truncada em 400 caracteres.

---

## Arquitetura

```
SuperAdminAlertService.alert()
  ↓
  Salva no banco (super_admin_notifications)
  ↓ (best-effort, .catch(() => {}))
AlertingService.send()
  ├── sendTelegram() ← fetch com timeout 8s
  ├── sendEmail()    ← EmailService existente
  └── sendWebhook()  ← fetch com timeout 6s
```

**Regra de best-effort:** falha em qualquer canal **nunca** propaga exceção para o chamador.

---

## Como testar o Telegram

```bash
# 1. Obter CHAT_ID (envie mensagem pro bot e consulte):
curl "https://api.telegram.org/bot<TOKEN>/getUpdates"

# 2. Teste direto via curl:
curl -X POST "https://api.telegram.org/bot<TOKEN>/sendMessage" \
  -H "Content-Type: application/json" \
  -d '{"chat_id": "<CHAT_ID>", "text": "🧪 Teste Pub System Alerting"}'

# 3. Configure as vars e force um alerta:
ALERTING_ENABLED=true
ALERTING_TELEGRAM_ENABLED=true
ALERTING_TELEGRAM_BOT_TOKEN=<TOKEN>
ALERTING_TELEGRAM_CHAT_ID=<CHAT_ID>
```

---

## O que ainda não está implementado (fora do escopo ZD4.3)

- Alerta automático quando a própria API cai (requereria processo externo/healthcheck fora do processo Node)
- Agendamento de alertas recorrentes
- Múltiplos destinatários por canal
- Histórico de envios externos no banco
- Retry automático em caso de falha temporária
- PagerDuty / OpsGenie / Slack (canais adicionais)
