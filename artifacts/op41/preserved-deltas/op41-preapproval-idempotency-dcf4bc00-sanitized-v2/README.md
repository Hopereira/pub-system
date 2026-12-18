# OP41 preserved delta — subscription preapproval idempotency

State: PRESERVED REMOTELY — CERTIFICATION PENDING
Source repository: Hopereira/pub-system
Source branch: op41/mp-checkout-ambiguous-transport-fix
Source commit: dcf4bc008c4915b0ff15aa80ff4899be72cc9fdb
Source parent: 6d5bdf8ef825c4259339f47f88892bb2a5de9141
Exact original delta SHA-256: C975343220E9257502303BB8DC0A0F0A5B68F29EB6C0EE2707747AD5D7D6A660
Sanitized exact delta SHA-256: FA26DCD686B0B11CDD9283DAF55B7918BB51CB8F7542327CE3E9B3ECABB38977

This patch was regenerated with `git diff <parent> <commit>` and contains exactly the 13 paths changed by source commit dcf4bc00. The previous version of this artifact in commit 4062aeb used a two-commit `git show` invocation and included adjacent changes; this exact-delta file supersedes that version for recovery. That earlier artifact remains in PR #644 unchanged. Numeric test fixture identifiers were replaced with explicit synthetic placeholders in this corrected artifact; no source history was rewritten.

The exact delta is retained under artifacts/ and was not applied to main. Exact changed-filename comparison against PRs #556–#640 found no matching source paths. Separate #629 preserves a prior PostgreSQL idempotency spec delta; this patch preserves the complete dcf4bc00 commit unit.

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

Sanitization: five distinct email fixture literals (seven occurrences) were replaced with `op41-fixture-XX@example.test`; two CPF-shaped test fixture values were replaced with all-zero placeholders; three seller/collector identifiers were replaced with `5151`; and three application identifiers were replaced with `6262`. The artifact contains no remaining 10+ digit numeric identifiers, non-synthetic emails, private-key/provider-token patterns, or production credentials. Four token-shaped assignments are confined to tests: one rejected `unexpected` input and three explicit fake-token placeholders. Source files and source commit remain unchanged.

Compatibility: `git apply --check` against GitHub main `73433a65186826448fc8031218da5a6c1022ae4e` failed (exit 1) due source drift; the candidate stays as a history-free artifact and no source file is integrated. Packaging `git diff --check` reports trailing whitespace on blank lines inherited in the patch text, preserved for provenance.

No tests, builds, provider calls, database migrations, runtime, payments, merge, or deployment were run. Provider sandbox identity, DB/RLS/startup, cross-layer integration, and ambiguity recovery remain pending certification. Draft PR only; do not merge before independent certification.


## Publication relationship

This corrected, exact-delta sanitized artifact is published in a separate follow-up PR linked to #644 and #554. PR #644 and its existing branch history are left unchanged; this version does not rewrite or replace that history. Review this exact artifact for preservation.
