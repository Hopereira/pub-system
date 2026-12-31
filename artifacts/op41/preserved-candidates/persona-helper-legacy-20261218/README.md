# OP41 historical E2E persona helper

Preserved from the C: recovery package at:

`artifacts/op41/auth-preservation-501-delta-20261208/restore/frontend/e2e/helpers/personas.ts`

Original SHA-256: `85BEF254EDAF5871A06EC39EA0D90110BEEACB17C0CE6DE12B3C76C3970267C5`.

This is a historical helper only. Its `sessionStorage` per-tab identity comment is superseded by the current identity-per-origin/profile contract. This preservation is not an integration recommendation or certification.

The helper reads passwords from environment variables and includes only synthetic `.e2e.local` email defaults; no credentials or fixtures are included. It does not validate the Playwright base origin. Before any future use, a caller must independently enforce an isolated loopback HTTPS origin; otherwise environment credentials could be sent to the configured remote origin. No tests or runtime were executed for this preservation.
