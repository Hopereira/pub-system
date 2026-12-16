# OP41 Auth r6 isolated-container harness handoff

State: static draft snapshot pending independent Gate 7 review. Candidate is finalized, but no Docker build, network, container, database, role, migration, or Jest run was created/executed. The approval manifest is intentionally absent; do not use `-Mode build` or `-Mode run` until the reviewer supplies a matching `r6-container-gate7-review.json` and the coordinator’s explicit gates are satisfied.

## Scope and topology

- Candidate HEAD is `f0cd51f683c037d06f4c710c5e14b855376bce06`, branch `codex/op41/auth-logout-race-2c0f`, clean; package-lock SHA-256 is `84C7C3E4D0B516639F85E5F7629CBF3A1012FA9D7D051B1C76B5F1AD4E5ECD8E`.
- Images are pinned by local digest: Node 20 Alpine, PostgreSQL 17.9, and Redis 7.4.9. Docker build is a separate gated phase (`--pull=never`, linux/amd64, 2 CPUs/3 GiB); locked npm dependency installation occurs only in the build stage. No host `node_modules` is copied.
- Build context contains all `backend/src` and only the focused Jest config, Auth spec, and safe-test-database helper; the other 32 test specs are excluded.
- The intended run creates a fresh IPv4-only internal bridge with isolated IPv4 gateway mode and four expected containers: PG, dedicated Redis, one-shot migration/seed, and AppModule/Jest. Containers have no published ports, bind mounts, or Docker socket; PG data is tmpfs and Redis has no persistent volume. Existing Billing/PG/Redis resources are not attached or modified.
- PostgreSQL uses SCRAM host auth and explicit peer local auth. A unique bootstrap password exists only in the PG container config and the short-lived Docker client environment used to create it; coordinator suppresses process output and drops its variable after create. Peer `psql` inside PG provisions the synthetic database and roles. The migrator receives only migration credentials; Jest receives only the restricted runtime role, fixture metadata, and synthetic credentials. Coordinator inspects that PostgreSQL bootstrap/auth settings are absent from migrator/App containers.
- Before AppModule/Jest, the runner proves its runtime login and role flags (`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`) and attempts `postgres` login using the runtime credential; only PostgreSQL invalid-password `28P01` passes. This probe is implemented but not runtime-executed.
- App connects through the runner’s loopback relay to the pinned Redis private IP on the new network. Redis uses its default DB on a dedicated ephemeral instance; shared Redis DB0/DB15 is untouched. Runtime network has no host gateway or egress route by design; build-time npm access is separate.
- The harness covers Auth/session/socket only. The eight-tab Playwright proof remains front-only, and billing checkout remains the separate Billing r3 proof.

## Local validation and current blocker

The policy selftest passed; the Linux-adapted coordinator parses and its selftest passes in the isolated bootstrap clone; Node syntax checks pass for the runner and Redis relay; candidate and lockfile are clean/unchanged at the stated SHAs. The old r6 guard/runner/launcher artifacts retain the exact hashes recorded in `r6-container-freeze-manifest.json`.

Latest host preflight reported 3.25 GiB free RAM. The coordinator requires at least 4 GiB for build and 6 GiB for runtime while capping PG/Redis/App and migration containers. This is below both gates, so build and integrated execution remain fail-closed. Recheck resources after independent review; do not lower limits without measured evidence.

## Next executable step

Gate 7 reviewer checks the hashes in `r6-container-freeze-manifest.json`, coordinator security/network/runtime assumptions, SCRAM credential handling, and omitted optional package behavior. If approved, create a separate review manifest with exact candidate/lock/file hashes. Recheck free RAM and daemon context/version; build only if the 4 GiB threshold passes. Run only after a distinct review/execute gate and 6 GiB threshold pass. Preserve all created r6 evidence/resources; no automatic cleanup.
