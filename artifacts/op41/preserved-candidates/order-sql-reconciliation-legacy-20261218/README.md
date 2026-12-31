# OP41 order SQL reconciliation evidence

Sanitized copy of `artifacts/op41/order-sql-reconciliation-20261209.json` from the C: recovery package.

- Source SHA-256: `8B2D1CDBE1341FE119756575A205C153730237AFF882E12F194668B75378B9F3`
- Sanitized copy SHA-256: `4AD7033793F7144B8BCC84FBF45A47E85192BBA25409CA6CFBB87C148DC37BA8`

Tenant and product UUIDs were replaced with `tenant_a` and `product_a`; tenant/product slugs and names and the lab/container identifiers were replaced with stable redacted labels. Query counts, role/RLS metadata, timings, and the original `UNCERTAIN_RETAINED` result were retained. The C: source remains unchanged.

This is historical read-only reconciliation evidence. It records no raw logs, writes, replay, external requests, or financial requests. It explicitly says the request correlation is inconclusive and the original POST must not be replayed. It is not a UI, runtime, order-flow, or release certification, and the recorded release state is `NO_GO`. No tests or runtime were executed for this preservation.
