# OP41 launcher skip-provisioning mode

Date: 2026-12-08

## Implementation

`Start-Op41Lab.ps1` now accepts an explicit `-SkipProvisioning` switch. The default startup path retains its existing migration bootstrap, E2E provisioner, role guard, and guarded BASIC monthly-price fixture.

Skip mode starts only already-existing PostgreSQL and Redis containers with `docker compose start`; it refuses missing containers/volumes, verifies the project volume mounts, waits for healthy state, checks the loopback Postgres binding, database identity, and NOBYPASSRLS roles. It parses the pinned backend TypeScript migration class inventory and compares both count and exact names against the database migration history. Any difference fails before candidate backend startup; skip mode never invokes migrations. It also checks only the count of enabled Mercado Pago configs with a non-empty access token, never reads or prints a token value, and refuses backend start if the automatic reconciliation scheduler could contact Mercado Pago. With checks satisfied, it starts only the pinned backend using `up --no-deps` and verifies its configured loopback port and readiness. It does not read seed.env, launch seed-e2e, or update plan prices.

## Synthetic validation

`Verify-Op41LabSkipProvisioning.ps1` passed:

- Current synthetic migration inventory: existing PG/Redis only, verified identity/roles/volumes/health/ports, backend readiness; no migration, seed, or plan update command.
- Migration count/name mismatch: fail closed before backend startup.
- Enabled provider credential count: fail closed before backend startup, with no credential value in output.
- Default startup still contains the original migration, seed, BASIC row-count guard, and plan update sequence.
- Both launcher and verifier parse successfully; scoped `git diff --check` is clean (Git reports only its existing LF-to-CRLF conversion notice).

No Docker command was executed by the verifier; all runtime commands and HTTP readiness were stubbed. No protected config, existing lab, volume, or secret was read or changed. Thus the branch logic is synthetically validated but real safe-start/readiness remains unproved.

Launcher SHA-256: `E7B38C9C011035DCBFD47BC8F3D025773A34F9C10B3A95298662C3100C5FCE2A`.
Verifier SHA-256: `40FD6A720966FDF04B0F9A79949E4F6E01EF7FC150D0D628AF321216982918DB`.

## Operational limit

This mode skips migrations only when the database migration history exactly matches the pinned source inventory. If it differs, the operator must stop and perform a separate migration compatibility review using the normal governed path. It never auto-runs a forward migration in skip mode.
