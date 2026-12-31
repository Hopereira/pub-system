#!/bin/sh
set -eu

mode="${1:-start}"
if [ "$#" -gt 0 ]; then
  shift
fi

runtime_user="${DB_USER:-}"
runtime_password="${DB_PASSWORD:-}"
migration_user="${DB_MIGRATION_USER:-}"
migration_password="${DB_MIGRATION_PASSWORD:-}"

require_database_target() {
  : "${DB_HOST:?DB_HOST is required}"
  : "${DB_DATABASE:?DB_DATABASE is required}"
}

run_migrations() {
  require_database_target
  [ -n "$migration_user" ] || { echo "DB_MIGRATION_USER is required" >&2; exit 64; }
  [ -n "$migration_password" ] || { echo "DB_MIGRATION_PASSWORD is required" >&2; exit 64; }
  runtime_role_reference="${DB_RUNTIME_USER:-$runtime_user}"
  [ -n "$runtime_role_reference" ] || { echo "DB_RUNTIME_USER is required for migration role separation" >&2; exit 64; }
  tenant_recovery_role="${TENANT_RECOVERY_APP_ROLE:-$runtime_role_reference}"
  [ "$tenant_recovery_role" = "$runtime_role_reference" ] || { echo "TENANT_RECOVERY_APP_ROLE must match DB_RUNTIME_USER" >&2; exit 64; }
  [ "$migration_user" != "$runtime_role_reference" ] || { echo "Migration and runtime roles must be distinct" >&2; exit 64; }
  [ -z "$runtime_password" ] || [ "$migration_password" != "$runtime_password" ] || { echo "Migration and runtime passwords must be distinct" >&2; exit 64; }
  [ "${DB_RUNTIME_PRIVILEGES_APPLY:-}" = "true" ] || { echo "DB_RUNTIME_PRIVILEGES_APPLY=true is required for split-role migrations" >&2; exit 64; }
  DB_USER="$migration_user" DB_PASSWORD="$migration_password" \
    DB_RUNTIME_USER="$runtime_role_reference" TENANT_RECOVERY_APP_ROLE="$runtime_role_reference" \
    node /app/dist/src/run-migrations.js
}

case "$mode" in
  migrate)
    [ -z "$runtime_user$runtime_password" ] || { echo "Runtime database credentials must not be present in migrate mode" >&2; exit 64; }
    run_migrations
    ;;
  app)
    require_database_target
    [ -n "$runtime_user" ] || { echo "DB_USER is required" >&2; exit 64; }
    [ -n "$runtime_password" ] || { echo "DB_PASSWORD is required" >&2; exit 64; }
    [ -z "$migration_user$migration_password" ] || { echo "Migration credentials must not be present in app mode" >&2; exit 64; }
    [ -z "${DB_RUNTIME_USER:-}" ] || { echo "Migration role metadata must not be present in app mode" >&2; exit 64; }
    [ -z "${TENANT_RECOVERY_APP_ROLE:-}" ] || [ "$TENANT_RECOVERY_APP_ROLE" = "$runtime_user" ] || { echo "TENANT_RECOVERY_APP_ROLE must match DB_USER" >&2; exit 64; }
    export TENANT_RECOVERY_APP_ROLE="$runtime_user"
    exec node /app/dist/src/main.js "$@"
    ;;
  backup-c3)
    require_database_target
    [ -n "$runtime_user" ] || { echo "DB_USER is required" >&2; exit 64; }
    [ -n "$runtime_password" ] || { echo "DB_PASSWORD is required" >&2; exit 64; }
    [ -z "$migration_user$migration_password" ] || { echo "Migration credentials must not be present in backup-c3 mode" >&2; exit 64; }
    [ -z "${DB_RUNTIME_USER:-}" ] || { echo "Migration role metadata must not be present in backup-c3 mode" >&2; exit 64; }
    [ -z "${TENANT_RECOVERY_APP_ROLE:-}" ] || [ "$TENANT_RECOVERY_APP_ROLE" = "$runtime_user" ] || { echo "TENANT_RECOVERY_APP_ROLE must match DB_USER" >&2; exit 64; }
    export TENANT_RECOVERY_APP_ROLE="$runtime_user"
    export BACKUP_REQUIRE_GLOBAL_ARCHIVE=true
    exec node /app/dist/src/scripts/backup-coverage-c3.js "$@"
    ;;
  start)
    [ -n "$runtime_user" ] || { echo "DB_USER is required" >&2; exit 64; }
    [ -n "$runtime_password" ] || { echo "DB_PASSWORD is required" >&2; exit 64; }
    [ -n "$migration_user" ] || { echo "DB_MIGRATION_USER is required" >&2; exit 64; }
    [ -n "$migration_password" ] || { echo "DB_MIGRATION_PASSWORD is required" >&2; exit 64; }
    [ "$migration_user" != "$runtime_user" ] || { echo "Migration and runtime roles must be distinct" >&2; exit 64; }
    [ "$migration_password" != "$runtime_password" ] || { echo "Migration and runtime passwords must be distinct" >&2; exit 64; }
    DB_RUNTIME_USER="$runtime_user" run_migrations
    unset DB_MIGRATION_USER DB_MIGRATION_PASSWORD
    unset DB_RUNTIME_USER DB_RUNTIME_PRIVILEGES_APPLY runtime_role_reference
    export TENANT_RECOVERY_APP_ROLE="$runtime_user"
    exec node /app/dist/src/main.js "$@"
    ;;
  *)
    echo "Usage: pubsystem-container-entrypoint [start|migrate|app|backup-c3]" >&2
    exit 64
    ;;
esac
