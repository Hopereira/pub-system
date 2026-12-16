# OP41 Auth R6 Actions bootstrap

This unit adds a manually dispatched, secret-free R6 path for the fixed Auth candidate `f0cd51f683c037d06f4c710c5e14b855376bce06`.

## Gate order

1. Merge this workflow bootstrap as a separate reviewed unit into `main`. `workflow_dispatch` is only available from the default branch.
2. Publish the exact Auth candidate at the new ref `op41/r6-candidate-f0cd51f` without force push. The workflow fetches that fixed ref and fails unless its HEAD is exactly the allowlisted SHA and its lockfile matches the frozen digest. PR #526 remains unchanged until R6 succeeds; then fast-forward it to the certified candidate.
3. A Gate 7 reviewer publishes `.github/op41-auth-r6/r6-container-gate7-review.json` on `main`, with `status=APPROVED`, the exact candidate and lock hashes, and SHA-256 for every frozen harness/workflow file. The R6 coordinator independently validates this manifest before build and again before run.
4. Dispatch from `main` with both explicit boolean gates enabled. Resource and engine checks fail closed before build if not met.

## Runtime boundary

- Permissions are `contents: read`; checkout credentials are not persisted. No repository secrets or production credentials are referenced.
- The ephemeral Ubuntu runner replaces its stock Docker packages with Docker CE/CLI `29.9.3` and `containerd.io` `2.4.3` from Docker's signed Noble apt repository, then checks the unprivileged runner user's Docker access and daemon health. Package availability, installation, restart, exact versions, context, and memory all fail closed.
- Pinned image pulls and the locked npm build happen before runtime network creation. Runtime services use a fresh IPv4-only Docker bridge with `internal=true`, `gateway_mode_ipv4=isolated`, and IPv6 disabled.
- PostgreSQL, Redis, migration/fixture, and AppModule/Jest containers have no published ports, bind mounts, Docker socket, or host gateway. PostgreSQL data uses tmpfs; Redis has no persistent volume. Runtime credentials and all fixtures are synthetic and short-lived.
- Preflight requires at least 2 CPUs, 6 GiB host-available and daemon memory, and 12 GiB free runner disk. Coordinator enforces its separate 4 GiB build and 6 GiB run memory floors. Timeout is 75 minutes.
- Upload includes only the build identity manifest, sanitized handoff JSON, and allowlisted Auth lookup evidence. Raw logs and credentials are not uploaded. GitHub-hosted runner disposal bounds CI resource lifetime.

## Current state

The bootstrap branch is based on main SHA `217e7fded81edfd6ba9bd985a479eff6a8b2f0dd`. No review manifest is present, so build and execution must currently fail closed. The bootstrap must be reviewed and merged before manual dispatch becomes available. The candidate source worktree and external R6 artifacts remain unchanged.

The copied PowerShell coordinator was adapted from Windows-only host inspection to also support the Ubuntu GitHub runner. `actions/checkout` and `upload-artifact` are pinned to official immutable release commits. It must receive an independent Gate 7 review before any R6 runtime can execute. No build, Docker resource, migration, or Jest run was performed for this bootstrap.
