# Certificacao — Billing Sandbox

## Objetivo

Provar o fluxo de billing sem cobrar dinheiro real. Enquanto nao certificado:

```text
REAL_MONEY_AUTOMATIC_BILLING = NAO COMPROVADO
```

## Escopo

Checkout, pagamento sandbox, webhook, assinatura, plano, features, limites, historico, webhook duplicado, idempotencia e cancelamento.

## Pre-requisitos

- Gateway em sandbox.
- Credenciais sandbox configuradas por canal seguro.
- Tenant de teste.
- Proibido cobrar cartao real.

## Fontes obrigatorias

- `.agents/core/CHECKLIST_BACKEND.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `docs/current/CAPABILITIES.md`
- `docs/plans/tenant-plan-feature-access.md`
- Codigo de `payment` e `plan`.

## Ferramentas recomendadas

- Serena para PaymentService/Controller.
- Integration tests.
- Playwright para jornada UI quando aplicavel.
- Context7 se comportamento do gateway/biblioteca depender de versao.

## Comandos permitidos

- Chamadas sandbox autorizadas.
- Testes locais/integration.

## Comandos proibidos

- Cobrar dinheiro real.
- Usar credenciais de producao em teste.
- Imprimir segredo ou token.
- Alterar plano de cliente real.

## Fluxo futuro

```text
checkout
→ pagamento sandbox
→ webhook
→ assinatura
→ plano
→ features
→ limites
→ histórico
→ webhook duplicado
→ idempotência
→ cancelamento
```

## Evidencias necessarias

- IDs sandbox sanitizados.
- Estados de assinatura.
- Mudanca de plano/feature.
- Idempotencia comprovada.
- Cancelamento comprovado.

## Criterios PASS

- Fluxo sandbox completo sem divergencia contábil.
- Idempotencia e duplicidade de webhook comprovadas.

## Criterios FAIL

- Pagamento ativa plano errado.
- Webhook duplicado gera duplicidade.
- Falha abre acesso indevido.

## Criterios NAO COMPROVADO

- Sandbox indisponivel.
- Gateway nao homologado.

## Riscos

Cobranca incorreta, perda comercial, acesso indevido por plano.

## Rollback quando aplicavel

Reverter somente dados sandbox/teste. Producao exige autorizacao separada.

## Relatorio esperado

Fluxo, gateway, ambiente, evidencias, divergencias e status.
