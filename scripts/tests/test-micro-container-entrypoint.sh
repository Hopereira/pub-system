#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENTRYPOINT="${ROOT_DIR}/backend/container-entrypoint.sh"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf -- "${TMP_DIR}"' EXIT

# CI may export database credentials for its backend tests. Start each case
# without inherited DB_* values, then pass only the variables under test.
isolated_env() {
  env \
    -u DB_HOST -u DB_PORT -u DB_DATABASE -u DB_SSL \
    -u DB_USER -u DB_PASSWORD \
    -u DB_MIGRATION_USER -u DB_MIGRATION_PASSWORD -u DB_RUNTIME_USER \
    -u DB_RUNTIME_PRIVILEGES_APPLY -u TENANT_RECOVERY_APP_ROLE \
    "$@"
}

cat > "${TMP_DIR}/node" <<'FAKE_NODE'
#!/bin/sh
set -eu
case "$1" in
  /app/dist/src/run-migrations.js)
    [ "${DB_USER:-}" = "migration_test" ]
    [ "${DB_PASSWORD:-}" = "migration-secret-test" ]
    [ "${DB_RUNTIME_PRIVILEGES_APPLY:-}" = "true" ]
    [ "${DB_RUNTIME_USER:-}" = "runtime_test" ]
    [ "${TENANT_RECOVERY_APP_ROLE:-}" = "runtime_test" ]
    printf 'migration-ok\n'
    ;;
  /app/dist/src/main.js)
    [ "${DB_USER:-}" = "runtime_test" ]
    [ "${DB_PASSWORD:-}" = "runtime-secret-test" ]
    [ -z "${DB_MIGRATION_USER:-}" ]
    [ -z "${DB_MIGRATION_PASSWORD:-}" ]
    [ "${TENANT_RECOVERY_APP_ROLE:-}" = "runtime_test" ]
    printf 'app-ok\n'
    ;;
  *)
    exit 65
    ;;
esac
FAKE_NODE
chmod 0700 "${TMP_DIR}/node"

start_output="$(isolated_env PATH="${TMP_DIR}:${PATH}" \
  DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  DB_RUNTIME_PRIVILEGES_APPLY=true \
  sh "${ENTRYPOINT}" start)"
[[ "${start_output}" == $'migration-ok\napp-ok' ]]

migrate_output="$(isolated_env PATH="${TMP_DIR}:${PATH}" \
  DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  DB_RUNTIME_PRIVILEGES_APPLY=true \
  sh "${ENTRYPOINT}" migrate)"
[[ "${migrate_output}" == 'migration-ok' ]]

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" app >/dev/null 2>&1; then
  echo 'app mode accepted migration credentials' >&2
  exit 1
fi

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode accepted runtime credentials' >&2
  exit 1
fi

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test DB_MIGRATION_USER=migration_test \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode accepted missing migration password' >&2
  exit 1
fi

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test DB_MIGRATION_USER=migration_test \
  DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode applied runtime privileges without the explicit gate' >&2
  exit 1
fi

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test TENANT_RECOVERY_APP_ROLE=other_runtime \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  DB_RUNTIME_PRIVILEGES_APPLY=true \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode accepted a recovery role that differs from DB_RUNTIME_USER' >&2
  exit 1
fi

if isolated_env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=same-test-password \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=same-test-password \
  sh "${ENTRYPOINT}" start >/dev/null 2>&1; then
  echo 'start mode accepted a shared database password' >&2
  exit 1
fi

printf 'entrypoint role isolation passed\n'
