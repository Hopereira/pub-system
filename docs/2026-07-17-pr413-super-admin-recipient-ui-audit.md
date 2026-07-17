# PR #413 — Super Admin recipient UI audit

## Backend read-only prerequisite

The Super Admin UI must load recipient assignments from `GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=<uuid>`. It returns all active assignment UUIDs, a current primary-owner ID only when exactly one exists, sanitized display data, eligibility-filtered candidates, and resolver readiness for one tenant. Conflicting owners are returned in full; orphan assignments remain visible as `MISSING_FUNCIONARIO` without fabricated display data.

This endpoint is read-only and protected by JWT plus `SUPER_ADMIN`; it does not expose operation hashes, payloads, or recipient reference hashes. It uses two tenant-scoped queries and in-memory mapping. Assignments sort by state, normalized name, `funcionarioId`, and `assignmentId`; candidates sort by normalized name and `funcionarioId`.
