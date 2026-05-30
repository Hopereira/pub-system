# Fase ZD4.3 — Alertas Externos Mínimos P0/P1

**Data:** 2026-05-30  
**Sessão:** ZD4.3  
**Branch:** main (após ZD4.1)

---

## 1. Resumo Executivo

| Item | Status | Observação |
|---|---|---|
| `AlertingService` criado | ✅ | `send()`, `sendTelegram()`, `sendEmail()`, `sendWebhook()` |
| Canal Telegram | ✅ | `fetch` nativo, timeout 8s, sem dep. adicional |
| Canal E-mail | ✅ | Reutiliza `EmailService` existente (Nodemailer) |
| Canal Webhook genérico | ✅ | `POST` com `X-Alerting-Secret`, timeout 6s |
| Sanitizador implementado | ✅ | Remove token, senha, CPF, stack trace, SQL, JWT |
| Integração `SuperAdminAlertService` | ✅ | critical/warning → `alertingService.send()` automático |
| best-effort garantido | ✅ | falha externa nunca propaga para o fluxo principal |
| Nenhum segredo logado | ✅ | mensagens sanitizadas antes de qualquer log externo |
| Zero migration | ✅ | Nenhum schema alterado |
| Zero alteração de scripts | ✅ | rollback-global.sh, ci.yml intocados |
| Backend build | ✅ | exit 0 |
| Backend testes | ✅ | 63 suítes / 1055 testes — todos passando |

---

## 2. Arquivos criados/alterados

| Arquivo | Tipo | Alteração |
|---|---|---|
| `backend/src/modulos/alerting/dto/alert-payload.dto.ts` | Novo | DTO `AlertPayload` com `AlertSeverity` |
| `backend/src/modulos/alerting/alert-sanitizer.ts` | Novo | `sanitize()` + `formatExternalMessage()` |
| `backend/src/modulos/alerting/alerting.service.ts` | Novo | `AlertingService` com 3 canais + best-effort |
| `backend/src/modulos/alerting/alerting.module.ts` | Novo | `AlertingModule` exportando `AlertingService` |
| `backend/src/modulos/alerting/tests/alerting.service.spec.ts` | Novo | 24 testes unitários |
| `backend/src/modulos/support/super-admin-alert.service.ts` | Alterado | Injeção `@Optional()` de `AlertingService` + chamada best-effort |
| `backend/src/modulos/support/support.module.ts` | Alterado | Import do `AlertingModule` |
| `backend/src/app.module.ts` | Alterado | Import + registro do `AlertingModule` |
| `docs/operations/external-alerting.md` | Novo | Documentação completa |

---

## 3. Variáveis de ambiente adicionadas

| Variável | Padrão | Canal |
|---|---|---|
| `ALERTING_ENABLED` | `false` | Global (master switch) |
| `ALERTING_TELEGRAM_ENABLED` | `false` | Telegram |
| `ALERTING_TELEGRAM_BOT_TOKEN` | — | Telegram |
| `ALERTING_TELEGRAM_CHAT_ID` | — | Telegram |
| `ALERTING_EMAIL_ENABLED` | `false` | E-mail |
| `ALERTING_EMAIL_TO` | — | E-mail |
| `ALERTING_WEBHOOK_ENABLED` | `false` | Webhook |
| `ALERTING_WEBHOOK_URL` | — | Webhook |
| `ALERTING_WEBHOOK_SECRET` | — | Webhook |
| `ALERTING_SEND_INFO` | `false` | Global (controla envio de `info`) |

> Todos os canais **desabilitados por padrão**. Nenhuma env obrigatória.

---

## 4. Arquitetura de dispatch

```
SuperAdminAlertService.alert()
  ↓
  [dedup check]
  ↓
  Salva no banco → super_admin_notifications
  ↓ (severity=critical|warning only, .catch(() => {}))
AlertingService.send()
  ├── sendTelegram()  — fetch, timeout 8s
  ├── sendEmail()     — EmailService existente
  └── sendWebhook()   — fetch, timeout 6s
```

---

## 5. Sanitização — o que é removido

- Chaves sensíveis: `password`, `senha`, `token`, `authorization`, `cookie`, `refresh_token`, `access_token`, `secret`
- Bearer JWT (formato `eyJ...`)
- CPF (`123.456.789-00`)
- CNPJ
- Telefone
- Número de cartão
- Stack traces (`at Object.xxx (file:line)`)
- Queries SQL brutas

---

## 6. Testes executados

| Comando | Resultado |
|---|---|
| `npm run build` (backend) | ✅ exit 0 |
| `npm test` (suíte completa) | ✅ 63 suítes / 1055 testes — exit 0 |

### Testes por categoria (alerting.service.spec.ts — 24 testes)
- `ALERTING_ENABLED=false` → não envia (1)
- `severity info` → respeita flag `ALERTING_SEND_INFO` (2)
- `sendTelegram()` → 5 cenários (habilitado, sem config, envio, falha de rede, status não-ok)
- `sendEmail()` → 4 cenários (desabilitado, sem destino, envio, falha)
- `sendWebhook()` → 4 cenários (desabilitado, secret incluído, sem tenantId/metadata, falha)
- `sanitize()` → 6 casos (token, senha, CPF, stack trace, tamanho, formatação)
- `send()` integração → 1 caso (todos os canais falham sem exceção)

---

## 7. Critérios de aceite — checklist final

- [x] `AlertingService` existe com os 3 canais
- [x] Telegram suportado
- [x] E-mail suportado via `EmailService` existente
- [x] Webhook genérico suportado
- [x] Integração automática: `SuperAdminAlertService` → `AlertingService` para critical/warning
- [x] Falha no canal externo não quebra fluxo principal
- [x] Sanitização implementada (token, senha, CPF, stack trace, SQL)
- [x] Nenhum segredo é logado
- [x] Sem migration
- [x] Backend build passa
- [x] Backend testes passam (1055/1055)
- [x] Documentação criada

---

## 8. Risco residual

| Risco | Status |
|---|---|
| Se a própria API cair, não há processo externo para enviar alertas | ⚠️ Limitação conhecida — requer healthcheck externo (Uptime Robot, Grafana Cloud, etc.) |
| Canal configurado mas `ALERTING_ENABLED=false` → silencioso | Esperado — master switch intencional |
| Retry automático não implementado | Fora do escopo ZD4.3 |

---

## 9. Próxima fase recomendada

**ZD4.2 — Eventos operacionais no painel (deploy, rollback, kill switch → auditoria/incidente)**

Escopo:
- Deploy executado → cria auditoria + incidente
- Rollback executado → cria auditoria + incidente
- Kill switch alterado → cria auditoria + incidente
