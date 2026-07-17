# Tenant lifecycle notification recipient management — evidence

Date: 2026-07-17. Branch: `feat/lifecycle-notification-recipient-management`.

## PostgreSQL environment

`NODE_ENV=test`, `DB_HOST=localhost`, `DB_PORT=55432`, `DB_DATABASE=pub_system_test`.
`DATABASE_URL` was removed from the test process; no production URL was used. PostgreSQL 17 ran in the ephemeral local container `pub-system-recipient-test-pg`.

## Critical proofs

| Proof | Observed result |
| --- | --- |
| Concurrency | Two transfers with the same expected owner: one fulfilled, one rejected with `PRIMARY_OWNER_EXPECTATION_MISMATCH`; `active_count=1`; winner `event_count=1`. |
| Rollback | Test-only callback throws after revoking the previous owner and before activation. Transaction rollback left previous `revoked_at=null`, replacement inactive, `active_count=1`, and no committed event/COMPLETED operation. |
| Retry | Same actor/operation/key/payload returned the same response; `operation_count=1`, `event_count=1`, no new assignment. Same key with a changed role returned `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` with no mutation. |
| detectOpenHandles | Dedicated PostgreSQL spec passed with `--runInBand --detectOpenHandles`; no handle report. |
| Outbox | Direct PostgreSQL assertion returned `count=0` for the tested tenant. |

## HTTP

| Case | Expected | Obtained |
| --- | --- | --- |
| Missing token (all three POST routes) | 401 | 401 |
| ADMIN / GERENTE (all three routes) | 403 | 403 |
| SUPER_ADMIN assignment | 201 | 201 |
| Missing idempotency key / invalid UUID / invalid role | 400 | 400 |
| `PRIMARY_OWNER` in generic route | 400 | 400 |
| Incorrect transfer confirmation | 400 | 400 |
| `actor` in request body | 400 | 400 |
| Response PII | absent | absent |

## Commands and gates

| Command | Exit | Result |
| --- | ---: | --- |
| `npx jest --runInBand ...recipient-management.service.spec.ts ...super-admin-entitlement.controller.spec.ts` | 0 | 2 suites, 38 tests, 16.233s |
| `npx jest --config ./test/jest-integration.json --runInBand --detectOpenHandles --testPathPattern=tenant-lifecycle-notification-recipient-management.postgres.spec.ts` | 0 | 1 suite, 2 tests, 38.84s |
| `npm run test:integration:postgres` | 0 | 6 suites, 22 tests, 21.053s |
| `npx jest --config ./test/jest-e2e.json --passWithNoTests --runInBand --detectOpenHandles` | 0 | 11 suites, 209 tests, 59.014s |
| `npm test -- --runInBand --testPathPattern=super-admin-entitlement.controller.spec.ts` | 0 | Script consumed the filter and ran the complete unit suite: 109 suites, 2395 tests, 63.737s |
| `npx tsc --noEmit` | 0 | pass |
| `npm run lint` | 0 | pass; 167 pre-existing warnings, 0 errors |
| `npm run build` | 0 | pass |
| `npm run tenant:unsafe-check` | 0 | pass |
| `git diff --check` | 0 | pass |

## Security and scope

No email, queue, delivery, or outbox producer was invoked or changed. Responses contain no PII. Tests use new isolated tenants only; no active tenant data or legacy flow was altered. No endpoint was added for failure injection; the callback is private and test-only.

The parallel E2E attempt exposed a pre-existing concurrent default-plan seed conflict; the serial `--runInBand --detectOpenHandles` gate above is the successful definitive execution and reported no open handles.
