# Preserved Playwright output sanitization harness

Source C: `artifacts/op41/auth-playwright-output-sanitization-501-20261210`.

Allowlist and source SHA-256:
- `after/frontend/op41-sanitized-playwright.cjs` — `7C6D96008EFCEC8AA8E586C17CC7D1ED0BAF2D10E15C514999CC50F0487366CC`
- `after/frontend/op41-sanitized-reporter.cjs` — `886C42DEE5792AFEDA695BA3B8E34BD2225380908E1460E4C125618A63BEBCB3`
- `tests/runner-filter.test.cjs` — `A391934E407672C74E123CB0C78C02A151AFC8642867E3D7D4147A0D6383D946`
- `tests/reporter-sanitization.test.cjs` — `1B63D5885B20FAA73128B728C1FEE46F368BF07042B7F4560F7A54D2E54D0CE8`

Both tests use explicit `FAKE_*` markers and an `example.invalid` URL. The tests create only a scoped temporary directory and include their own temporary cleanup. No real credentials, personal data, bundles, patches, snapshots, browser traces, or `auth.spec.ts` were included. Tests were not executed as part of preservation.

The wrapper expects the repository's Playwright CLI and an external `.op41-auth-runtime.playwright.config.ts` at runtime; that config and authenticated browser fixture are intentionally excluded. Runner behavior and certification remain pending.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
