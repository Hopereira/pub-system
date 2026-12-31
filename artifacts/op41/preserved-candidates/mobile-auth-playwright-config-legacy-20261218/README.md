# Historical mobile authenticated Playwright configuration

This file is preserved from the local OP41 candidate worktree `op41/integrated-candidate-20261209` at HEAD `bace194ac58d9f01a0d46fb27c5239ebf06ec1d0`.

- Source path: `frontend/playwright.mobile-auth.config.ts`
- Source SHA-256: `E59155BC12FA9737796603289E080A0526787E67563DCD46A9B12E22296F2B9D`
- Copy is byte-for-byte; no runtime or test was run for this preservation.

## Safety and limits

The helper checks HTTPS and a loopback hostname only. It accepts any port and does not reject URL userinfo, path, query, or fragment, so it is **not a sufficient origin guard** and must not be used alone. Do not use it with credentials or browser tests until a separate strict origin policy is enforced and reviewed.

The config names `mobile-funcionario-authenticated.spec.ts` and expects the Playwright package and suite from an external candidate. Those dependencies are not included here, so this is not a standalone runnable package and does not certify authentication, rendering, or runtime behavior. No credentials, test results, browser output, or personal data are included.

Related preservation issue: #554.
