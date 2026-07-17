# PR #413.0 — Recipient management read model

## Problema e decisão

The existing preview is aggregate and intentionally hash-based, so it cannot safely populate recipient mutations. This PR adds a separate, tenant-scoped, read-only management state without changing preview or mutation contracts.

## Endpoint and authorization

`GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=<uuid>` uses the controller's `JwtAuthGuard`, `SuperAdminGuard`, explicit `checkSuperAdmin`, and `SkipTenantGuard`. A missing tenant returns `TENANT_NOT_FOUND` (404); invalid UUID is rejected by DTO validation (400).

## Sanitized contract

The response contains `tenantId`; readiness for `PRIMARY_OWNER`, `BILLING_CONTACT`, `SECURITY_CONTACT`, and `ALL_ACTIVE_ADMINS`; active primary-owner/billing/security assignments; and eligible candidates per mutable role. Assignments include `assignmentId`, `funcionarioId`, role, assignment timestamp, active marker, name, masked email, cargo, and status. Candidates omit assignment/audit data. It never contains CPF, phone, passwords, tokens, idempotency hashes, operation payloads, or `recipientReferenceHashes`.

## Eligibility and queries

Candidate eligibility calls the same pure policy used by mutation validation: active status, valid email, `ADMIN` for owner/security, and `ADMIN` or `GERENTE` for billing. The resolver remains the readiness authority. The read model verifies the tenant, fetches active assignments through a tenant-scoped join selecting only display columns, and fetches tenant employees once; resolver queries are batched. No transaction, lock, mutation, or unsafe manager query is used. Lists sort by normalized name then `funcionarioId`.

## Tests, risks, rollback, scope

Focused service and HTTP tests cover empty/legacy state, owner assignment ID, active contacts, ordering, eligibility, sanitized fields, 200/401/403/400, and no mutation calls. Risk is intentional parity with the existing mutation requirement for a valid email; the endpoint only returns a masked address. Roll back by removing this endpoint, DTO, shared policy/read-model code, tests, and these docs. No migration, backfill, write mutation, outbox, worker, email, frontend, or preview change is included.
