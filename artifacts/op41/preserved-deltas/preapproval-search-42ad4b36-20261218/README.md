# OP41 preserved delta — Mercado Pago preapproval search

State: PRESERVED REMOTELY — CERTIFICATION PENDING
Source repository: Hopereira/pub-system
Source branch: op41/mp-checkout-ambiguous-transport-fix
Source commit: 42ad4b365aa8eaed938f1091a756cb47af8a29dc
Source parent: 719e1e5184ffb660decc117419f74f01cdf72542
Exact original delta SHA-256: 676DAE814CF49BC75907CD1B6FC0C4AE072A6CC29D497FFB9ABCCF1B96FA9FCF
Sanitized exact delta SHA-256: F8FDAADD5288E03AE9E63B95F7E8488D8F3DACB5ECD72B4018951C7924AC43F3

The patch was generated with `git diff <parent> <commit>` and contains exactly the three paths changed by source commit 42ad4b36. It is stored under artifacts/ only. Exact changed-filename comparison against #556–#644 found no prior PR covering these source paths.

Source paths and original Git blob IDs:
- backend/src/modulos/payment/gateways/mercado-pago.gateway.ts — 81de62c30720f9867504c095079a7b4ff7352119
- backend/src/modulos/payment/payment.service.ts — 9a2fd9d5e0ba2ad4e36f1695e8a54a4b0dd334f3
- backend/src/modulos/payment/tests/payment-preapproval-search.spec.ts — b806acfca55d3ac192ec36bc1cb8177d50a626af

Functional scope: bounded/paginated Mercado Pago preapproval search by payer email, strict validation of paging/provider records, return of an allowlisted result object, and a service wrapper that only uses a stored credential when the gateway is disabled in sandbox mode. The tests stub `global.fetch`; no provider requests are executed by this artifact.

Sanitization: the original payer email was replaced with `op41-search-payer@example.test`; the explicit fake test access token was replaced with `synthetic-op41-search-token-not-a-credential`; seller/collector test IDs use short synthetic `1111`, application IDs use `2222`, and an all-ones UUID fixture uses a reserved all-`f` UUID. No non-synthetic email, 10+ digit numeric literal, private-key pattern, provider-token pattern, or hardcoded credential was found in the sanitized patch. The source branch and source files remain unchanged.

Compatibility: `git apply --check` against GitHub main `73433a65186826448fc8031218da5a6c1022ae4e` failed with exit 1 because the gateway and service hunks differ from the source base. The new spec path can be added, but implementation remains patch-only; no code was applied to main.

No tests, builds, provider calls, database migrations, runtime, merge, or deployment were run. Provider sandbox identity and production credentials remain outside this archived test-only evidence; runtime certification is pending. Draft PR only; do not merge before independent certification.

Packaging note: git diff --cached --check reports four trailing-whitespace blank lines inherited from the source patch; they are preserved and not changed during archival. No main source paths were edited.
