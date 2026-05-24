# Payment Gateway Homologation Status

## Visão Geral

Cada gateway de pagamento tem um `homologationStatus` que controla onde e como ele pode ser usado.
**Gateways não homologados são bloqueados no backend** — não é possível criar checkouts ou assinaturas
com eles, independentemente de estarem "enabled" no banco.

---

## Estados de Homologação

| Status | Checkout/Sub | UI (tenant) | Super Admin | Descrição |
|---|---|---|---|---|
| `HOMOLOGATED` | ✅ | ✅ | ✅ | Testado e aprovado em sandbox + produção |
| `SANDBOX_ONLY` | ✅ (sandbox) | ✅ com badge ⚠️ | ✅ com badge | Testado em sandbox. Produção bloqueada |
| `UI_DISABLED` | ❌ | ❌ não listado | ✅ | Oculto do tenant. Super Admin pode configurar |
| `BACKEND_DISABLED` | ❌ | ❌ | ✅ com badge | Integração incompleta. Bloqueado no backend |
| `NOT_IMPLEMENTED` | ❌ | ❌ | ✅ com badge | Esqueleto de código. Endpoint não funcional |

---

## Status Atual dos Gateways (2026-05-24)

| Gateway | Status | Notas |
|---|---|---|
| **Mercado Pago** | `HOMOLOGATED` | HMAC-SHA256 implementado. Webhooks seguros |
| **PicPay** | `SANDBOX_ONLY` | Pagamentos one-time funcionais em sandbox. Sem suporte a subscriptions nativas |
| **PagSeguro** | `BACKEND_DISABLED` | Token de validação implementado. IP allowlist não configurada. Não homologado |

---

## Como Atualizar o Status

O `homologationStatus` é atualizado via SQL de migração ou via painel Super Admin
(se o campo for exposto no form de edição).

```sql
-- Após homologar MercadoPago:
UPDATE payment_configs
SET "homologationStatus" = 'HOMOLOGATED'
WHERE gateway = 'mercado_pago';

-- Durante homologação de PicPay em sandbox:
UPDATE payment_configs
SET "homologationStatus" = 'SANDBOX_ONLY'
WHERE gateway = 'picpay';
```

---

## Checklist de Homologação

Para promover um gateway de `SANDBOX_ONLY` → `HOMOLOGATED`:

- [ ] Criar checkout de teste em sandbox → confirmar URL de redirect
- [ ] Simular pagamento aprovado no sandbox → verificar webhook recebido
- [ ] Verificar que plano foi ativado após webhook (`tenant.plano` atualizado)
- [ ] Simular pagamento recusado → verificar que plano não foi ativado
- [ ] Testar cancelamento de assinatura → verificar `subscription.status = CANCELLED`
- [ ] Validar que `validateWebhookSignature` funciona com HMAC real da produção
- [ ] Configurar `webhookSecret` de produção no painel Super Admin
- [ ] Criar pelo menos 1 cobrança real de baixo valor (R$ 1,00) e confirmar ciclo completo
- [ ] Atualizar `homologationStatus` para `HOMOLOGATED` via SQL/migration

---

## Bloqueio no Backend

Em `payment.service.ts`, `createPlanCheckout()` e `createSubscription()` verificam:

```ts
const blocked = [
  GatewayHomologationStatus.BACKEND_DISABLED,
  GatewayHomologationStatus.NOT_IMPLEMENTED,
];
if (config.homologationStatus && blocked.includes(config.homologationStatus)) {
  throw new BadRequestException(`Gateway ${gateway} não disponível (${config.homologationStatus})`);
}
```

`SANDBOX_ONLY` **não é bloqueado** — permite uso em sandbox. Se o gateway estiver em modo
produção (`sandbox=false`) com `SANDBOX_ONLY`, o admin deve promovê-lo para `HOMOLOGATED`
antes de ativar produção.

---

## Referências

- `backend/src/modulos/payment/entities/payment-config.entity.ts` — enum `GatewayHomologationStatus`
- `backend/src/modulos/payment/payment.service.ts` — bloqueio em `createPlanCheckout` e `createSubscription`
- `backend/src/modulos/payment/payment.service.ts` — filtro em `getAvailableGateways`
- `frontend/src/services/paymentService.ts` — enum espelhado no frontend
- `docs/security/payment-webhook-security.md` — segurança de webhooks
