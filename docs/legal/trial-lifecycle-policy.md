# Política de Ciclo de Vida do Trial — Pub System

**Data de vigência:** 17 de maio de 2026  
**Versão:** 1.0  
**Responsável:** Super Admin / Operações

---

## 1. Objetivo

Definir as regras de negócio, prazos e responsabilidades relacionados ao ciclo de vida de contas em período de teste (trial) e contas suspensas, garantindo alinhamento com a LGPD, os Termos de Uso públicos e a Política de Privacidade.

---

## 2. Glossário

| Termo | Definição |
|---|---|
| **Tenant** | Empresa/estabelecimento cadastrado no Pub System |
| **Trial** | Status inicial de 14 dias de acesso gratuito |
| **SUSPENSO** | Status de conta com acesso bloqueado mas dados preservados |
| **scheduledDeletionAt** | Campo que marca a data futura agendada para exclusão dos dados |
| **autoSuspendEnabled** | Flag booleana por tenant que autoriza a auto-suspensão pelo job |
| **DEMO_INTERNAL** | Tipo de lifecycle que protege a conta de suspensão/exclusão automática |
| **LifecycleType** | Enum: `NORMAL` (produção) ou `DEMO_INTERNAL` (demo protegido) |

---

## 3. Fluxo do Ciclo de Vida

```
Cadastro
  ↓
TRIAL (14 dias)
  ├─ D-3: e-mail de aviso antecipado
  ├─ D-0: e-mail de aviso no dia do vencimento
  ↓ (sem assinatura + autoSuspendEnabled=true)
SUSPENSO
  ├─ E-mail de suspensão enviado
  ├─ Dados preservados integralmente
  ↓ (após 30 dias suspenso)
scheduledDeletionAt = agora + 15 dias
  ├─ E-mail de aviso de exclusão futura
  ├─ Badge "DEL dd/mm/aaaa" no Super Admin UI
  ↓ (data não implementada ainda — Sprint 5+)
[Exclusão futura] — fora do escopo da Sprint 3
```

---

## 4. Regras de Negócio

### 4.1 Proteções invioláveis

- Contas `DEMO_INTERNAL` **nunca** são afetadas por nenhum job automático.
- O job de auto-suspensão só age se `autoSuspendEnabled = true` (opt-in, padrão `false` no banco).
- Nenhuma exclusão automática é realizada nesta fase — apenas agendamento via `scheduledDeletionAt`.

### 4.2 Prazos

| Evento | Prazo | Ação do sistema |
|---|---|---|
| Trial criado | D+0 | `trialEndsAt = agora + 14d` |
| Trial expirando | D-3 | E-mail `sendTrialExpiringEmail(daysLeft=3)` |
| Trial vencendo | D-0 | E-mail `sendTrialExpiringEmail(daysLeft=0)` |
| Trial vencido + `autoSuspendEnabled` | Próxima hora | Suspensão + e-mail `sendTrialSuspendedEmail` |
| Suspenso há 30 dias | D+30 | `scheduledDeletionAt = agora + 15d` + e-mail `sendScheduledDeletionWarningEmail` |
| Exclusão permanente | D+45 | **Fora do escopo — Sprint 5+** |

### 4.3 Dados preservados durante suspensão

Todos os dados operacionais são preservados integralmente enquanto `scheduledDeletionAt` não for atingido:

- Comandas, pedidos, itens
- Produtos, cardápio, ambientes, mesas
- Funcionários e clientes
- Configurações, pagamentos, assinaturas
- Eventos e páginas de evento

### 4.4 Retenção pós-exclusão (futura)

Mesmo após exclusão permanente dos dados operacionais (Sprint 5+), os seguintes registros **devem ser retidos por 12 meses** por obrigação legal:

- Logs de auditoria (`audit_log` table)
- Logs de acesso (IP, user-agent, ações críticas)
- Eventos de timeline relacionados a ações administrativas

---

## 5. Exportação de Dados

O administrador do tenant pode exportar todos os dados do estabelecimento em **Configurações → Backup** enquanto:

- A conta estiver `ATIVO`
- A conta estiver `SUSPENSO` (antes de `scheduledDeletionAt`)

Após a data de `scheduledDeletionAt`, a exportação **não estará disponível** (futuro).

---

## 6. Comunicação ao Titular

Em conformidade com a LGPD (Art. 48), o sistema notifica o administrador em todos os eventos críticos de lifecycle via e-mail automático. Os e-mails são enviados para o `email` do funcionário com `cargo = ADMIN` de cada tenant.

Se nenhum funcionário ADMIN for encontrado para o tenant, o e-mail não é enviado e o evento é registrado nos logs do servidor.

---

## 7. Implementação Técnica

### Jobs ativos (`backend/src/jobs/trial-lifecycle.job.ts`)

| Job | Cron | Função |
|---|---|---|
| `sendTrialExpirationWarnings` | `0 8 * * *` (08h diário) | Envia avisos 3d antes e no dia |
| `autoSuspendExpiredTrials` | `0 * * * *` (1h em 1h) | Suspende trials vencidos com `autoSuspendEnabled=true` |
| `scheduleDeletionForLongSuspended` | `0 9 * * *` (09h diário) | Agenda `scheduledDeletionAt` após 30d suspenso |

### E-mails (`backend/src/common/email/email.service.ts`)

| Método | Assunto |
|---|---|
| `sendTrialExpiringEmail` | "⏳ Seu trial vence em N dias" / "⚠️ Último dia de trial" |
| `sendTrialSuspendedEmail` | "🔒 Conta suspensa — {slug}" |
| `sendScheduledDeletionWarningEmail` | "⚠️ Dados programados para exclusão em {data}" |

### Variáveis de ambiente obrigatórias em produção

```
EMAIL_ENABLED=true
SMTP_HOST=smtp.exemplo.com
SMTP_PORT=587
SMTP_USER=noreply@pubsystem.com.br
SMTP_PASS=<secret>
SMTP_FROM=Pub System <noreply@pubsystem.com.br>
FRONTEND_URL=https://pubsystem.com.br
```

---

## 8. Fora do Escopo (Sprint 5+)

- Exclusão automática ao atingir `scheduledDeletionAt`
- Anonimização automática de dados
- Hard delete de dados de funcionários/clientes
- Notificação via WhatsApp/SMS
