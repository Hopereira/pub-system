# Payment Reconciliation — Etapa 8

**Data:** 2026-05-14  
**Status:** ✅ Implementado e validado  
**Testes:** 21 novos | 603 total passando

---

## Visão Geral

O sistema de reconciliação de pagamentos calcula métricas financeiras em tempo real
a partir de dados reais de `subscriptions` e `payment_transactions`, expondo endpoints
exclusivos para o Super Admin com confiabilidade declarada por campo.

---

## Arquivos criados/modificados

| Arquivo | Tipo | Descrição |
|---------|------|-----------|
| `src/modulos/payment/payment-reconciliation.service.ts` | NOVO | Serviço principal: MRR, ARR, faturamento, status por tenant |
| `src/modulos/payment/tests/payment-reconciliation.spec.ts` | NOVO | 21 testes unitários |
| `src/services/superAdminPaymentService.ts` (frontend) | NOVO | Service frontend para os novos endpoints |
| `src/modulos/payment/payment.controller.ts` | MODIFICADO | +3 endpoints Super Admin |
| `src/modulos/payment/payment.module.ts` | MODIFICADO | Registra PaymentReconciliationService + Plan |
| `src/modulos/payment/payment.service.ts` | MODIFICADO | maskConfigSecrets + webhook hardening |
| `src/modulos/audit/entities/audit-log.entity.ts` | MODIFICADO | +4 AuditActions de pagamento |
| `src/app/(protected)/super-admin/pagamentos/page.tsx` (frontend) | MODIFICADO | Painel financeiro no topo |
| `env.micro.example` | MODIFICADO | Flag PAYMENT_WEBHOOK_REQUIRE_SIGNATURE |

---

## Endpoints adicionados

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `GET` | `/payments/admin/summary` | SUPER_ADMIN | MRR, ARR, faturamento, inadimplência |
| `GET` | `/payments/admin/tenants` | SUPER_ADMIN | Lista paginada com filtro paymentStatus/tenantStatus |
| `GET` | `/payments/admin/tenants/:tenantId` | SUPER_ADMIN | Status individual de um tenant |

---

## Métricas com confiabilidade declarada

Cada métrica retorna um objeto `ReliableMetric<T>`:

```ts
interface ReliableMetric<T> {
  value: T;
  status: 'real' | 'partial' | 'not_available';
  reason?: string;
}
```

| Métrica | Status possível | Razão |
|---------|----------------|-------|
| `mrr` | `real` se há assinaturas ativas; `not_available` se não | — |
| `arr` | igual ao MRR | — |
| `faturamentoHoje` | `partial` | usa `updatedAt` como proxy de `paidAt` |
| `faturamento30dias` | `partial` | idem |
| `tenantsAdimplentes` | `real` | contado diretamente |
| `tenantsInadimplentes` | `real` | overdue + pending |

---

## Status de pagamento por tenant

```
active          — assinatura ACTIVE e currentPeriodEnd no futuro
overdue         — assinatura ACTIVE mas currentPeriodEnd no passado
trial           — tenant TRIAL sem assinatura ativa
pending_payment — assinatura PENDING
cancelled       — assinatura CANCELLED ou EXPIRED
no_subscription — nenhuma assinatura encontrada
```

## Renovações por cobrança autorizada Mercado Pago

O webhook `subscription_authorized_payment` é consultado em
`GET /authorized_payments/{id}`. Uma cobrança só estende o período local quando
`summarized = done` e `payment.status = approved`. Os estados da cobrança e do
pagamento não são usados como estado da assinatura. O valor deve corresponder,
centavo a centavo, a `unitAmountSnapshot` (ou `Subscription.price` quando não há
snapshot), e a moeda deve corresponder a `currencySnapshot` (ou `BRL` quando
ausente). Uma divergência não renova o período.

- Tentativas pendentes ou recusadas não estendem o período nem alteram o status
  local. O acesso permanece sujeito ao `currentPeriodEnd` já gravado.
- Com `currentPeriodEnd` futuro, o novo período começa no fim atual e usa o
  `billingCycle` local para calcular o próximo fim.
- Com período ausente ou vencido, a data inicial vem de `date_approved` em
  `GET /v1/payments/{payment_id}`. O ID e o status aprovado da resposta são
  validados. `debit_date` não é usado porque representa a tentativa de cobrança.
- Cada renovação registra uma transação `RENEWAL`, vinculada à assinatura e à
  cobrança autorizada. Um índice único por gateway e ID da cobrança garante
  idempotência. A migration verifica chaves duplicadas existentes e aborta
  antes de criar o índice se for necessário reconciliá-las. Reembolsos e
  chargebacks pertencem a um fluxo separado.
- A renovação não altera `Subscription.status`. Eventos
  `subscription_preapproval` continuam controlando o ciclo de vida da assinatura.

---

## Segurança implementada

### Mascaramento de secrets
`GET /payments/admin/configs` retorna `accessToken`, `secretKey`, `webhookSecret` mascarados:
```
••••••••XXXX  (últimos 4 chars visíveis)
```
`publicKey` **não é mascarada** (chave pública por definição).

`PUT /payments/admin/configs/:gateway` também mascara a resposta após salvar.

### Webhook hardening
```
PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true  (padrão)
```
- Se `webhookSecret` configurado + flag true → rejeita webhooks sem assinatura com 400
- Assinatura inválida → 400 (comportamento anterior, mantido)

---

## Audit Actions adicionados

```ts
PAYMENT_WEBHOOK_INVALID     // webhook rejeitado por assinatura inválida/ausente
PAYMENT_WEBHOOK_PROCESSED   // webhook processado com sucesso
SUBSCRIPTION_ACTIVATED      // assinatura ativada
SUBSCRIPTION_CANCELLED      // assinatura cancelada
```

---

## Limitações conhecidas

1. **`faturamentoHoje/30dias`** usa `updatedAt` como proxy de `paidAt` — status `partial`.
   - **Solução futura:** adicionar coluna `paidAt` em `payment_transactions` via migration.

2. **`validateWebhookSignature`** nos gateways PagSeguro e PicPay retorna `true` incondicionalmente.
   - **Solução futura:** implementar verificação real com HMAC-SHA256.

3. **MRR** usa o campo `price` da subscription, não o plano ativo do tenant.
   - Garante precisão histórica mesmo após mudanças de plano.
