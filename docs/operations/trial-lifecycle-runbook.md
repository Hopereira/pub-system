# Runbook: Trial Lifecycle — Operação e Checklist

**Atualizado em:** 17 de maio de 2026  
**Sprint:** 3  
**Owner:** Super Admin / DevOps

---

## Checklist de Validação Pós-Deploy (Sprint 3)

### 1. Super Admin UI — `/super-admin/tenants`

- [ ] Badge 🗑 `DEL dd/mm/aaaa` aparece para tenants com `scheduledDeletionAt` preenchido
- [ ] Badge `DEMO` (roxo) continua aparecendo para tenants `DEMO_INTERNAL`
- [ ] Filtro de lifecycle funciona: DEMO / Trial Ativo / Trial Vencido / Suspenso
- [ ] Botões inline (Extend, End Trial, Suspend-by-Trial) funcionam sem erros
- [ ] Tenants `DEMO_INTERNAL` não têm botões de suspend/delete ativos

### 2. Super Admin UI — `/super-admin/pagamentos`

- [ ] Cards de Trial Ativos / Vencidos / Suspensos por trial / Demos Internos aparecem
- [ ] Números são coerentes com o banco

### 3. Proteções Demo

- [ ] `pub-demo` (ou qualquer `DEMO_INTERNAL`) **não** é afetado pelos jobs
- [ ] Chamar `suspendByTrial` manualmente em DEMO_INTERNAL retorna 403
- [ ] `pub-demo` não recebe e-mail de trial
- [ ] `pub-demo` não aparece no job de suspensão

### 4. E-mails (requer `EMAIL_ENABLED=true` + SMTP configurado)

- [ ] E-mail de aviso 3 dias antes chega formatado corretamente
- [ ] E-mail de aviso no dia do vencimento chega com urgência
- [ ] E-mail de suspensão chega com link de reativação
- [ ] E-mail de exclusão futura chega com data exata formatada em pt-BR
- [ ] `EMAIL_ENABLED=false` → nenhum erro é lançado, sistema continua funcionando

### 5. Jobs (verificar logs do servidor)

```bash
# Verificar se TrialLifecycleJob está registrado
grep -i "TrialLifecycle" /var/log/pubsystem/backend.log

# Forçar execução manual (dev/staging)
# Chame os métodos diretamente via NestJS REPL ou adicione endpoint admin temporário
```

### 6. Audit Log e Timeline

- [ ] Suspensão automática gera entrada em `audit_log` com `source = TrialLifecycleJob`
- [ ] Suspensão automática gera evento de timeline `type = tenant_suspended`
- [ ] `scheduledDeletionAt` gerado registra `audit_log` + timeline `severity = critical`

---

## Procedimentos Operacionais

### Estender trial manualmente

```
POST /api/super-admin/tenants/{id}/extend-trial
Body: { "reason": "Solicitação justificada — cliente aguarda integração", "days": 7 }
```

### Suspender manualmente por trial vencido

```
POST /api/super-admin/tenants/{id}/suspend-by-trial
Body: { "reason": "Trial expirado há X dias sem resposta" }
# Só funciona se trialEndsAt <= agora e status = TRIAL
```

### Reativar conta suspensa (cancela exclusão programada)

```
POST /api/super-admin/tenants/{id}/reactivate
Body: { "reason": "Assinatura confirmada" }
# Limpa automaticamente: suspendedAt, suspensionReason, scheduledDeletionAt
```

### Marcar como Demo Interno (proteger de lifecycle)

```
POST /api/super-admin/tenants/{id}/mark-as-demo
Body: { "reason": "Conta de demonstração interna" }
```

---

## Configuração de Produção

### Variáveis de ambiente necessárias para e-mails

```env
EMAIL_ENABLED=true
SMTP_HOST=smtp.sendgrid.net          # ou outro SMTP
SMTP_PORT=587
SMTP_USER=apikey
SMTP_PASS=SG.xxxxxxxxxxxxxxxxxxxx
SMTP_FROM=Pub System <noreply@pubsystem.com.br>
FRONTEND_URL=https://pubsystem.com.br
```

### Ativar auto-suspensão para um tenant

```sql
UPDATE tenant SET auto_suspend_enabled = true WHERE slug = 'nome-do-tenant';
```

> **Padrão:** `auto_suspend_enabled = false` — o job **não** suspende tenants sem esse flag.

---

## Troubleshooting

### Job não executa

1. Verificar se `ScheduleModule.forRoot()` está no `AppModule`
2. Verificar se `JobsModule` importa `AuditModule`, `TenantTimelineModule`, `EmailModule`
3. Verificar se `TrialLifecycleJob` está em `providers` e `exports` do `JobsModule`

### E-mail não chega

1. Checar `EMAIL_ENABLED=true` no `.env`
2. Checar credenciais SMTP
3. Verificar se o tenant tem funcionário com `cargo = ADMIN` e `email` preenchido
4. Checar logs: `grep "TrialLifecycle" backend.log | grep "enviado\|error"`

### Tenant DEMO sendo suspenso indevidamente

1. Verificar `lifecycle_type` no banco:
   ```sql
   SELECT id, slug, lifecycle_type FROM tenant WHERE slug = 'pub-demo';
   -- deve ser 'DEMO_INTERNAL'
   ```
2. Se incorreto: `POST /api/super-admin/tenants/{id}/mark-as-demo`

### scheduledDeletionAt não foi gerado após 30 dias

1. Verificar se `auto_suspend_enabled = true` estava ativo quando foi suspenso
2. Verificar se `suspended_at` está preenchido:
   ```sql
   SELECT slug, status, suspended_at, scheduled_deletion_at FROM tenant WHERE status = 'SUSPENSO';
   ```
3. O job roda às 09h — verificar se o servidor está rodando neste horário

---

## Fora do Escopo — Não Implementado

| Feature | Status | Sprint previsto |
|---|---|---|
| Exclusão automática ao atingir `scheduledDeletionAt` | ❌ Não implementado | Sprint 5+ |
| Anonimização automática de dados | ❌ Não implementado | Sprint 5+ |
| Notificação via WhatsApp/SMS | ❌ Não implementado | Indefinido |
| Portal de self-service para cancelamento | ❌ Não implementado | Indefinido |
