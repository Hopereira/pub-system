#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENTRYPOINT="${ROOT_DIR}/backend/container-entrypoint.sh"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf -- "${TMP_DIR}"' EXIT

cat > "${TMP_DIR}/node" <<'FAKE_NODE'
#!/bin/sh
set -eu
case "$1" in
  /app/dist/src/run-migrations.js)
    [ "${DB_USER:-}" = "migration_test" ]
    [ "${DB_PASSWORD:-}" = "migration-secret-test" ]
    printf 'migration-ok\n'
    ;;
  /app/dist/src/main.js)
    [ "${DB_USER:-}" = "runtime_test" ]
    [ "${DB_PASSWORD:-}" = "runtime-secret-test" ]
    [ -z "${DB_MIGRATION_USER:-}" ]
    [ -z "${DB_MIGRATION_PASSWORD:-}" ]
    printf 'app-ok\n'
    ;;
  *)
    exit 65
    ;;
esac
FAKE_NODE
chmod 0700 "${TMP_DIR}/node"

start_output="$(env PATH="${TMP_DIR}:${PATH}" \
  DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" start)"
[[ "${start_output}" == $'migration-ok\napp-ok' ]]

migrate_output="$(env PATH="${TMP_DIR}:${PATH}" \
  DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" migrate)"
[[ "${migrate_output}" == 'migration-ok' ]]

if env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" app >/dev/null 2>&1; then
  echo 'app mode accepted migration credentials' >&2
  exit 1
fi

if env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=runtime-secret-test \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=migration-secret-test \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode accepted runtime credentials' >&2
  exit 1
fi

if env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_RUNTIME_USER=runtime_test DB_MIGRATION_USER=migration_test \
  sh "${ENTRYPOINT}" migrate >/dev/null 2>&1; then
  echo 'migration mode accepted missing migration password' >&2
  exit 1
fi

if env PATH="${TMP_DIR}:${PATH}" DB_HOST=postgres DB_DATABASE=pubsystem \
  DB_USER=runtime_test DB_PASSWORD=same-test-password \
  DB_MIGRATION_USER=migration_test DB_MIGRATION_PASSWORD=same-test-password \
  sh "${ENTRYPOINT}" start >/dev/null 2>&1; then
  echo 'start mode accepted a shared database password' >&2
  exit 1
fi

printf 'entrypoint role isolation passed\n'
