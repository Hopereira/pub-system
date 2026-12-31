# Op41 product form candidate — preservation and runtime evidence

- Base: `bc575e10f21b2d29d0f5dc21377d6909f9535a1b`
- Candidate: `56ce70679506259b313520ccce47b8aaa33e6102`
- Branch: `op41/product-form-integrated-20261208`
- Changed paths: `ProdutoFormDialog.tsx` and its focused test only.
- Bundle SHA-256: `256E7A7C31440BE79187D95C513D86FF54C6930FF55B35DF6B6BD122CBC9216E`
- Candidate/recovered patch SHA-256: `C5C40C9CEF9594CAE72C928B63AD5F23949AAC8CC96562FC739B683F1EF82281`
- Candidate and isolated recovery trees: `419daf1b830a3e30012ef5eddf38c544c851e460`
- Backend image: `pubsystem-backend:op41-product-form-56ce7067`, ID `sha256:524deb67192235701e0cbcbef9f37ec1571b1332909d949a805b6da8f1581f95`, OCI revision `56ce70679506259b313520ccce47b8aaa33e6102`, user `nestjs`.
- Focused unit test: 1/1; frontend typecheck, ESLint, and production build passed (evidence inherited from the source candidate; no source changes after those checks).
- Initial authenticated browser attempt: admin login 201 over normal TLS. It stopped before product/order mutation because BASIC already had three ATENDIMENTO environments and no PREPARO environment; the plan limit correctly disabled adding a fourth. Sanitized evidence: `browser-evidence-productform-plan-limit.json`, SHA-256 `D7A98F4B779869D8E6A4C448BECCFC9BC841517961DBB8DA4D6D848A7C316F9A`.
- This package records Git preservation and scoped verification; it does not by itself certify the full commercial release.

## Browser delta — 2026-12-08

- The BASIC synthetic tenant had exactly three ATENDIMENTO environments; the plan catalog reports `maxAmbientes=3`. The UI disabled a fourth environment. No product/order mutation occurred in that attempt.
- A second synthetic tenant was created through the official SuperAdmin flow with the active PRO plan (`maxAmbientes=-1`); the BASIC tenant was left untouched. External email delivery was disabled. The helper GARÇOM was created through the authenticated ADMIN UI (HTTP 201); credentials remained in the protected lab directory.
- The official E2E seed failed before any seed DML with a sanitized TypeORM `QueryFailedError`, message `column "tenantId" does not exist`. The target database was verified and no seed mutation committed. The seed was not retried.
- In the single guarded browser run, the ADMIN login returned 201 and one PREPARO environment was created through the UI (201). The four product fields remained intact after the environment list arrived and the PREPARO selection remained selected. A GET later confirmed one synthetic product persisted.
- The run did not confirm a client. After one click on “Enviar para Preparo”, Playwright timed out waiting for the response. Subsequent GETs returned zero pedidos and comandas; the order is recorded as `UNCERTAIN/unconfirmed`. No POST was repeated.
- Browser TLS verification stayed enabled. The GET-only reconciliation recorded zero external requests or non-login mutations. Page/console counters for the timed-out functional run were unavailable because its stdout was empty.
- The initial BASIC evidence is `browser-evidence-productform-plan-limit.json` (SHA-256 `D7A98F4B779869D8E6A4C448BECCFC9BC841517961DBB8DA4D6D848A7C316F9A`). The post-mutation GET reconciliation is `pro-tenant-product-order-diagnostic-reconciliation.json` (SHA-256 `A47A9A111C6492C265C1B0B2A82BC3DDE2381EC1FA0DD78FC8F529A64A7F5EA9`).
- The failed browser runner lost partial JSON when its response-wait promise rejected before being awaited. The original is preserved. A copied harness now attaches the rejection handler immediately and records partial mutation paths; syntax check passed. No browser rerun was made because the order result was ambiguous.
- At a 390 px viewport, the “Adicionar Novo” control on the employee page extended to 420 px (30 px clipped) although page scroll width remained 390 px. This is recorded as a responsive UI issue; no CSS change was made in this candidate.

The product form behavior is **PARTIALLY COMPROVED in the synthetic browser** (fields and environment selection retained); product persistence is confirmed by GET. Full product/order journey, client creation, and order submission remain unproved. Keep Gate Zero NOT_CERTIFIED, Gate 7 PARTIAL/OPEN, RELEASE NO_GO, and Op41 PARTIAL.
