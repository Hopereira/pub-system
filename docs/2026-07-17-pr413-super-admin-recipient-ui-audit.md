# PR #413 — Super Admin recipient UI audit

## Backend read-only prerequisite

The Super Admin UI must load recipient assignments from `GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=<uuid>`. It returns active assignment UUIDs, the current primary-owner assignment, sanitized display data, eligibility-filtered candidates, and resolver readiness for one tenant.

This endpoint is read-only and protected by JWT plus `SUPER_ADMIN`; it does not expose operation hashes, payloads, or recipient reference hashes. Lists are ordered by normalized name and then `funcionarioId`.
