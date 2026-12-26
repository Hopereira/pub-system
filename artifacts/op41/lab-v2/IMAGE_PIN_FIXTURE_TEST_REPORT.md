# OP41 protected image pin updater — synthetic fixture validation

Date: 2026-12-08

## Result

The original script parsed successfully (1,629 tokens, zero parser errors), SHA-256 `48546B9CDAAEE58B4FB2739DF0457989BCDA3FB1377221BE4D5529FC489734AA`.

Behavior was exercised only on a temporary synthetic directory under the current user's temp path. A test-only copy replaced the hard-coded clone-path constant with the fixture directory; the repository script and protected clone were not modified or invoked. Docker identity was supplied by an in-process stub, and no Docker command or container was started. The fixture used synthetic pin values and a dummy token marker that was checked for absence from output.

Assertions passed:

- Valid update changed exactly `OP41_BACKEND_IMAGE`, `OP41_BACKEND_IMAGE_ID`, and `OP41_BACKEND_REVISION` to the requested synthetic values.
- Removing those three pin lines from before/after content yielded identical remaining config content.
- Config ACL and directory ACL remained identical; backup retained original content and ACL.
- Wrong expected destination, mismatched image ID, and image tag/revision mismatch were rejected.
- No synthetic token marker appeared in output.

The temporary fixture, test copy, fake provider stub, and backups were removed after the checks. This validates updater logic on synthetic fixtures, not access or mutation of the protected clone, nor real Docker image identity.

## Protected activation action

No ACL change or permission bypass is appropriate. Activation still requires the sandbox/OS to grant this process the narrowly scoped access necessary to read the protected clone config, inspect the already-built image locally, and atomically replace only that clone's `compose.env` while retaining its owner/SYSTEM ACL and backup. If the current permission boundary denies that operation, the owner must approve that specific protected-file action through the platform/OS approval path; no whole-session elevation is needed or requested.
