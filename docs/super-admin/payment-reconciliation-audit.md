# Auditoria — Pagamentos SaaS e Reconciliation

**Data:** 2026-05-14  
**Auditor:** Cascade  
**Etapa:** 8 — Pagamentos SaaS Reais, MRR e Inadimplência

---

## Entidades existentes

| Entidade | Tabela | Campos relevantes |
|----------|--------|-------------------|
| `PaymentConfig` | `payment_configs` | gateway, enabled, sandbox, publicKey, accessToken, secretKey, webhookSecret |
| `Subscription` | `subscriptions` | tenantId, plano, status (active/pending/cancelled/expired/trial), billingCycle (monthly/yearly), price, currentPeriodEnd, cancelledAt |
| `PaymentTransaction` | `payment_transactions` | tenantId, gateway, type, status (approved/pending/rejected/...), amount, createdAt, updatedAt — **SEM paidAt dedicado** |
| `Tenant` | `tenants` | plano, status (ATIVO/INATIVO/SUSPENSO/TRIAL), createdAt |
| `Plan` | `plans` | code, priceMonthly, priceYearly, isActive |

---

## Rotas existentes

| Método | Rota | Acesso | Observação |
|--------|------|--------|------------|
| POST | `/payments/webhooks/:gateway` | Público | Webhook sem validação obrigatória de assinatura |
| GET | `/payments/gateways` | JWT | Retorna apenas campos não-sensíveis |
| POST | `/payments/checkout` | ADMIN | Cria checkout de plano |
| POST | `/payments/subscription` | ADMIN | Cria assinatura recorrente |
| GET | `/payments/subscription` | ADMIN | Assinatura ativa do tenant |
| POST | `/payments/subscription/cancel` | ADMIN | Cancela assinatura |
| GET | `/payments/transactions` | ADMIN | Histórico de transações |
| GET | `/payments/admin/configs` | SUPER_ADMIN | **RISCO: expõe accessToken, secretKey, webhookSecret completos** |
| PUT | `/payments/admin/configs/:gateway` | SUPER_ADMIN | Atualiza config de gateway |

---

## Gateways existentes

| Gateway | Arquivo | validateWebhookSignature | Observação |
|---------|---------|--------------------------|------------|
| MercadoPago | `mercado-pago.gateway.ts` | `return true` (não implementado) | **RISCO CRÍTICO** |
| PagSeguro | `pagseguro.gateway.ts` | `return true` (não implementado) | **RISCO CRÍTICO** |
| PicPay | `picpay.gateway.ts` | verifica token no header | parcialmente implementado |

---

## Webhooks existentes

- Endpoint: `POST /payments/webhooks/:gateway` — marcado com `@Public()`
- Lógica atual: `if (signature && !gateway.validateWebhookSignature(...))` → **só valida se a assinatura for enviada; se não enviada, passa direto**
- `validateWebhookSignature` nos 3 gateways: todos retornam `true` incondicionalmente (exceto PicPay que verifica token parcialmente)
- Não há criação de incidente para webhook inválido
- Não há audit log de webhook recebido
- Não há timeline registrada no processamento

---

## Campos reais disponíveis

| Campo | Disponibilidade | Confiabilidade |
|-------|----------------|----------------|
| `subscriptions.price` | ✅ Existe | ✅ Real |
| `subscriptions.status` | ✅ Existe | ✅ Real |
| `subscriptions.billingCycle` | ✅ Existe | ✅ Real |
| `subscriptions.currentPeriodEnd` | ✅ Existe | ⚠️ Pode ser null se não atualizado pelo webhook |
| `payment_transactions.amount` | ✅ Existe | ✅ Real |
| `payment_transactions.status` | ✅ Existe | ✅ Real |
| `payment_transactions.createdAt` | ✅ Existe | ✅ Real (data de criação da transação) |
| `payment_transactions.updatedAt` | ✅ Existe | ⚠️ Partial (proxy de quando foi processado) |
| `tenants.plano` | ✅ Existe | ✅ Real |
| `tenants.status` | ✅ Existe | ✅ Real |
| `plans.priceMonthly` | ✅ Existe | ✅ Real |
| `plans.priceYearly` | ✅ Existe | ✅ Real |

---

## Campos simulados/hardcoded encontrados

| Local | Campo | Valor hardcoded | Linha |
|-------|-------|-----------------|-------|
| `super-admin.service.ts:214` | `faturamentoHoje` | `= 0` | 214 |
| `super-admin.service.ts:239` | `tenantsAtrasados` | `= 0` | 239 |
| `super-admin.service.ts:345` | `pagamentoEmDia` | `= true` | 345 |
| `super-admin.service.ts:217-226` | `mrr` | Calculado via `tenants.plano × plans.priceMonthly` — ignora subscriptions reais | 217-226 |
| `payment.service.ts:317` | webhook signature | `if (signature && ...)` — sem assinatura passa sem validar | 317 |
| Todos gateways | `validateWebhookSignature` | `return true` | — |

---

## Riscos

| Risco | Severidade | Descrição |
|-------|------------|-----------|
| Webhook sem assinatura aceito | **CRÍTICO** | Atacante pode simular pagamentos aprovados |
| `validateWebhookSignature` sempre true | **CRÍTICO** | Mesmo com assinatura errada, pagamento é processado |
| `GET /payments/admin/configs` expõe secrets | **ALTO** | `accessToken`, `secretKey`, `webhookSecret` retornados em texto claro |
| `pagamentoEmDia = true` hardcoded | **ALTO** | Todos tenants aparecem como pagantes no frontend |
| `faturamentoHoje = 0` hardcoded | **MÉDIO** | Métrica inútil para SaaS |
| MRR calculado por plano do tenant | **MÉDIO** | Ignora subscriptions.price reais; pode diferir de valores reais |
| Sem audit log de webhook | **MÉDIO** | Sem rastreabilidade de eventos de pagamento |
| Sem incidente para falha de pagamento | **MÉDIO** | Falhas críticas passam despercebidas |

---

## Estratégia segura para Etapa 8

1. **NÃO alterar migrations antigas** — todas as entidades já têm campos suficientes
2. **Criar `PaymentReconciliationService`** dentro de `src/modulos/payment/` com:
   - `getPaymentSummary()` — MRR/ARR reais via subscriptions, faturamento partial via transactions
   - `getTenantPaymentStatus(tenantId)` — status individual com regra clara
   - `listTenantPaymentStatuses(filters)` — listagem paginada
3. **Webhook hardening**: env `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true`, rejeitar sem assinatura quando configurado
4. **Mascarar secrets**: `GET /payments/admin/configs` retorna `************xxxx`
5. **Audit log**: criar `PAYMENT_GATEWAY_UPDATED` (já existe), adicionar `PAYMENT_WEBHOOK_INVALID`, `PAYMENT_WEBHOOK_PROCESSED`, `SUBSCRIPTION_ACTIVATED`, `SUBSCRIPTION_CANCELLED`
6. **Incidentes**: criar via `IncidentsService` para webhook inválido repetido e falha crítica
7. **Timeline**: registrar `payment_succeeded`, `payment_failed`, `subscription_activated`, `subscription_cancelled` quando tenantId disponível
8. **MRR calculado por subscriptions.status=ACTIVE** — mais preciso que `tenants.plano`
9. **faturamentoHoje**: usar `payment_transactions WHERE status=approved AND updatedAt >= hoje` com status `partial` e reason documentada
10. **tenantsAtrasados**: calcular via `subscriptions WHERE status IN (pending, expired) OR currentPeriodEnd < now`
