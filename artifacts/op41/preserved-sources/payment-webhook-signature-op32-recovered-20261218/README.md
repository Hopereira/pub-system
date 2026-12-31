# OP41 payment webhook signature test preservation

Status: PRESERVED REMOTELY - CERTIFICATION PENDING. This is a recovered historical test snapshot, not an integration claim.

## Provenance

- Original local source: `C:\tmp\pubsystem-gate7-retomada-07\preservation\op32-billing-cancel-a58088350-recovered\backend\src\modulos\payment\tests\payment-webhook-signature.spec.ts`
- Original SHA-256: `E2D23B848DD96DDDEEB9265AC95A0CF9AB85986896B0A7C60559FF50917A86C6`
- Recovered source directory identifies OP32 billing cancellation context. No source Git commit was present in the recovered record; the source hash anchors this snapshot.
- Exact application path: `backend/src/modulos/payment/tests/payment-webhook-signature.spec.ts`; exact-path PR scan found no prior match at selection.

## Safety review

`WEBHOOK_SECRET` is explicitly a synthetic test-only HMAC key (`op25-synthetic-webhook-secret`), not a provider credential. Request and payment IDs are synthetic fixtures. The controller test stubs the PaymentService, and signature tests use the local HMAC implementation; no external provider request is performed. No personal data, email, dump, or machine-specific path appears in the source. Source was copied unchanged.

## Dependencies and limitations

The test depends on historical `PaymentController` and `MercadoPagoGateway` behavior plus Node crypto, Jest, and TypeScript. Those dependencies are not bundled. No tests, build, or runtime were run; this snapshot is not integrated with main and is not certification evidence.
