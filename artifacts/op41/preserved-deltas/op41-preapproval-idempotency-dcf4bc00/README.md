# OP41 preserved delta — subscription preapproval idempotency

State: PRESERVED REMOTELY — CERTIFICATION PENDING
Source repository: Hopereira/pub-system
Source branch: op41/mp-checkout-ambiguous-transport-fix
Source commit: dcf4bc008c4915b0ff15aa80ff4899be72cc9fdb
Source parent: 6d5bdf8ef825c4259339f47f88892bb2a5de9141
Unsanitized source-delta SHA-256: 811BDD032A0C7365EF08B3F9EDFC79ED045C1AE0DF1B8729317C1C33891ACD3E
Sanitized artifact SHA-256: E7E20260F888DA5EB81194AB621D51982D4BF0BF0425BF95EE86D727A8075BAD

This is one history-free patch for the complete 13-path cross-layer candidate unit. It is retained under artifacts/ and was not applied to main. Exact changed-filename comparison against PRs #556–#640 found no matching source paths. Separate #629 preserves a prior PostgreSQL idempotency spec delta; this patch preserves the full dcf4bc00 implementation/test/UI commit as a distinct recovery unit.

Functional scope: require/validate an idempotency key; reserve subscription creation before the external provider request; hash and compare request identity; handle existing/uncertain reservations without blindly repeating provider POST; validate expected provider identity and subscription response; persist/reconcile outcomes. Includes backend DTO/controller/service/gateway/interface changes, focused tests, PostgreSQL integration coverage, and frontend request/UI changes as one indivisible unit.

Source paths and original Git blob IDs:
- backend/src/modulos/payment/dto/create-checkout.dto.ts — 2bcf8e03aed9a16ff9e5076438256f26225afd0e
- backend/src/modulos/payment/gateways/mercado-pago.gateway.ts — 827f0e6c3bcbaba7d906befbf17773d33e90bfc3
- backend/src/modulos/payment/interfaces/payment-gateway.interface.ts — 8bc54b1ac0a40055f008438488f44bf952daceb3
- backend/src/modulos/payment/payment.controller.ts — 558eb2c98a3acac9a1699f250e445f1d3b59eb26
- backend/src/modulos/payment/payment.service.ts — aade6e964a32b9e4949bce4489723687d1baaf33
- backend/src/modulos/payment/tests/payment-checkout-dto.validation.spec.ts — 14e399f08b27e24d90b32d3549c5497e5209b69f
- backend/src/modulos/payment/tests/payment-checkout-idempotency.spec.ts — ab968bd4904f58bf99fe61cb49829c3b564ce740
- backend/src/modulos/payment/tests/payment-preapproval-search.spec.ts — b3e5476510011e2f974c4250c940d9dc51aad6c7
- backend/src/modulos/payment/tests/payment-webhook.spec.ts — 3da94f402e32bdd8ae3b873b458e382968bbbf07
- backend/test/integration/preapproval-idempotency.postgres.spec.ts — 5490ad29407cfe6ee45d15e43be52f1108dd5794
- frontend/src/app/(protected)/dashboard/configuracoes/plano/page.test.tsx — 41a647aa0d3d259a9808bc0128c742766fe9eaa0
- frontend/src/app/(protected)/dashboard/configuracoes/plano/page.tsx — 44527289cd879c5e18d2efa2e8f7b65a940e65b3
- frontend/src/services/paymentService.ts — f0f360eed04a60d9a42c4475fa9f116cc9936945

Sanitization: the commit contains five distinct email literals in test fixtures, repeated seven times. All were replaced in the patch artifact with unique `op41-fixture-XX@example.test` placeholders; source files and original commit were left intact. Static scans found no private-key/provider-token patterns, credential assignment literals, phone numbers, or CPF/CNPJ-like IDs. The two 12-digit fixture matches are segments of UUID test IDs. Only the sanitized patch is included in this PR.

Compatibility: `git apply --check` against GitHub main `73433a65186826448fc8031218da5a6c1022ae4e` failed (exit 1): hunks conflict in `mercado-pago.gateway.ts`, `payment.controller.ts`, `payment.service.ts`, `payment-checkout-idempotency.spec.ts`, and `payment-webhook.spec.ts`; `payment-preapproval-search.spec.ts` is absent from main. Email sanitization also means this artifact is a recovery/reference patch rather than an exact apply-ready patch. No main source file was changed.

Packaging note: the source patch contains whitespace on added blank lines. `git diff --cached --check` identifies those inherited lines in the archival patch; they are preserved rather than silently editing the candidate. No tests, build, provider call, database migration, runtime, payment, merge, or deployment was run. Provider sandbox identity, DB/RLS/startup, cross-layer integration, and ambiguity recovery remain pending certification. Draft PR only; do not merge until independently certified.
