# OP41 auth preflight and reporter fixture tests

Three-file allowlist copied from the C: recovery delta `artifacts/op41/auth-playwright-output-sanitization-501-20261210/delta-18681bf2/`:

- `tests/preflight-and-critical-report.test.cjs` — SHA-256 `E108E6C69C573DA58496CFC98431034CCB08BDE8B37F7E7ACFC18C618A77E2B4`
- `tests/runner-preflight-filter.test.cjs` — SHA-256 `079054A66C378633E7B4AECEFB0081CBB15328AA36B7DB907C26D3CF99B7E5A9`
- `frontend/op41-auth-preflight.cjs` — SHA-256 `0859D69D50A8BD8EB3EAFDE202BC7FFB7167D13007162A6C1A16AAFD290FADD8`

These tests use fake environment values, cookie/session markers, and a stub Playwright CLI; no credential fixture or external data is included. The runner test creates and removes only its generated `os.tmpdir()` fixture. No tests or runtime were executed for this preservation.

This is a historical, non-certifying support unit. It depends on the sanitized wrapper/reporter already preserved in draft PR #601 and the associated Playwright package. The preflight helper accepts any HTTPS `localhost` or `127.0.0.1` origin and does not pin a specific port; callers must pair it with a stricter configuration before any future use. It does not establish the current auth contract or runtime readiness.
