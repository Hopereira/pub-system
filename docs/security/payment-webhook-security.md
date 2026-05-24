# Payment Webhook Security

## Status: ✅ CORRIGIDO — 2026-05-24

---

## Bug Corrigido: Bypass de Validação de Assinatura

### Root Cause (antes da correção)

```ts
// CÓDIGO ANTIGO — FALHO:
if (requireSignature && hasWebhookSecret && !signature) { ... }
// → Se hasWebhookSecret=false (webhookSecret ausente no banco),
//   a condição NUNCA era verdadeira e o webhook era aceito sem validação.
```

**Impacto:** Qualquer agente externo podia enviar webhooks fraudulentos ao endpoint
`POST /payments/webhooks/:gateway` sem nenhuma assinatura, e o sistema os processava
como legítimos — ativando planos sem pagamento real confirmado.

### Correção Aplicada

Nova lógica em `payment.service.ts → processWebhook()`:

```
SE PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true (padrão):
  1. Gateway sem webhookSecret → BadRequestException (MISCONFIGURED)
  2. Sem header de assinatura  → BadRequestException
  3. Assinatura inválida       → BadRequestException
  4. Assinatura válida         → processado ✅

SE PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=false (dev/teste):
  - Webhook processado sem validação (útil em ambientes de desenvolvimento)
  - Se assinatura estiver presente, é validada best-effort (log de aviso se falhar)
```

---

## Variável de Ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | `true` | Exige assinatura em todos os webhooks de pagamento |

**Regra:** **Nunca definir como `false` em produção.** Usar apenas em ambientes de desenvolvimento
com gateways mockados ou em testes locais de integração.

---

## Implementação por Gateway

### Mercado Pago — HMAC-SHA256 ✅

Implementação real em `mercado-pago.gateway.ts`.

**Formato do header `x-signature`:**
```
ts=<timestamp>,v1=<hash>
```

**Manifest para assinatura:**
```
id:<dataId>;request-id:;ts:<timestamp>;
```

**Algoritmo:**
```ts
HMAC-SHA256(manifest, webhookSecret)
```

Onde `webhookSecret` = valor configurado no painel Mercado Pago em
**"Notificações de Webhooks → Chave secreta"**.

**Referência:** https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks

---

### PicPay — Token Comparison ✅

PicPay envia o `seller_token` no header `x-picpay-token`.

O `payment.controller.ts` deve capturar este header e passá-lo como `signature`.
O `webhookSecret` no banco deve ser o mesmo `seller_token` configurado no painel PicPay.

**Status:** Implementado. Requer homologação sandbox completa antes de produção.

---

### PagSeguro — Token Estático ⚠️

PagSeguro (PagBank) não usa HMAC — valida por:
1. IP allowlist da PagBank
2. Token estático configurado no painel

**Status atual:** `SANDBOX_ONLY` — validação por token simples implementada, porém
a allowlist de IPs não foi configurada. Não usar em produção sem concluir a homologação.

---

## Configuração do webhookSecret (Super Admin)

1. Acesse `/super-admin/pagamentos`
2. Clique em **"Configurar Credenciais"** do gateway desejado
3. Preencha o campo **"Webhook Secret"** com a chave fornecida pelo painel do gateway
4. Salvar — o campo fica mascarado após salvar

---

## Teste de Segurança

```bash
# Deve retornar 400 (assinatura ausente)
curl -X POST https://api.pubsystem.com.br/payments/webhooks/mercado_pago \
  -H "Content-Type: application/json" \
  -d '{"type":"payment","data":{"id":"12345"}}'

# Deve retornar 400 (assinatura inválida)
curl -X POST https://api.pubsystem.com.br/payments/webhooks/mercado_pago \
  -H "Content-Type: application/json" \
  -H "x-signature: ts=123456789,v1=invalidsignature" \
  -d '{"type":"payment","data":{"id":"12345"}}'
```

---

## Arquivos Modificados

| Arquivo | Mudança |
|---|---|
| `payment.service.ts` | Corrigida lógica de validação + passagem de `webhookSecret` a todos os `initialize()` |
| `mercado-pago.gateway.ts` | HMAC-SHA256 real com `timingSafeEqual` |
| `picpay.gateway.ts` | Comparação de seller token |
| `pagseguro.gateway.ts` | Comparação de token estático (parcial) |
| `payment-gateway.interface.ts` | Adicionado `webhookSecret` ao tipo de `initialize()` |

---

## Testes Automatizados

Arquivo: `backend/src/modulos/payment/tests/payment-webhook.spec.ts`

Cenários cobertos:
- Gateway sem `webhookSecret` → rejeitado com MISCONFIGURED
- Sem assinatura + `requireSignature=true` → rejeitado
- Assinatura inválida → rejeitado
- Assinatura válida → aceito
- `requireSignature=false` → aceito sem assinatura
- Logs não expõem payload completo (sensitive data não vaza)
