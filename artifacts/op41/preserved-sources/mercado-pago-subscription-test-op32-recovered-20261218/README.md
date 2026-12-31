# OP41 Mercado Pago subscription test preservation

Status: PRESERVED REMOTELY - CERTIFICATION PENDING. This is a recovered test source snapshot, not an integration claim.

## Provenance

- Original local source: `C:\tmp\pubsystem-gate7-retomada-07\preservation\op32-billing-cancel-a58088350-recovered\backend\src\modulos\payment\tests\mercado-pago-subscription.spec.ts`
- Original SHA-256: `4F07BEDF42C78B3AA74CB755E5F1271E31C09322F38B8472C316417D6DAFE0DD`
- Recovered OP32 billing directory is the provenance record; no Git commit for this file was available. The original file hash anchors the snapshot.
- Exact source path: `backend/src/modulos/payment/tests/mercado-pago-subscription.spec.ts`. Exact-path PR search found no existing match at selection.

## Safety review

The test uses `synthetic-test-credential`, `buyer@example.test`, synthetic IDs and `.example.test` URLs. It stubs `global.fetch` before calling the gateway method, so the endpoint is only asserted and no provider request is sent. No real credential, personal data, dump, or machine path is present. Source was copied unchanged.

## Dependencies and limitations

The test depends on the historical MercadoPagoGateway implementation, Node `fetch`, Jest, and TypeScript, none of which are included. No test, build, or runtime was run. The artifact is not applied to main and is not certification evidence.
