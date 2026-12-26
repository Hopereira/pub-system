# OP41 historical auth browser spec

Preserved from the C: recovery package at:

`artifacts/op41/auth-preservation-501-delta-20261208/restore-with-base-test/frontend/e2e/specs/auth-per-tab-browser-context.spec.ts`

Original SHA-256: `6E6A15D399FC5CE7460A4FDDAD8986CE3C991101F1F05EB955CD42FF0CA17ED0`.

This is a historical test artifact. Its per-tab `sessionStorage` identity contract is superseded by the current identity-per-origin/profile contract. It is not an integration recommendation or certification result.

The spec requires external synthetic E2E credentials and a synthetic tenant slug. No credential fixture, token, cookie value, screenshot, or test result is included. The source checks for loopback HTTPS port 3445 and synthetic email domains, with tracing, screenshots, and video disabled in Playwright settings. It exercises login, refresh, and logout state transitions. No runtime was executed for this preservation, and no WebSocket or release claim is made.
