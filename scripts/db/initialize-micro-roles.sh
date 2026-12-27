#!/bin/sh
set -eu

: "${POSTGRES_USER:?POSTGRES_USER bootstrap administrator is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${DB_USER:?DB_USER runtime role is required}"
: "${DB_PASSWORD:?DB_PASSWORD runtime password is required}"
: "${DB_MIGRATION_USER:?DB_MIGRATION_USER is required}"
: "${DB_MIGRATION_PASSWORD:?DB_MIGRATION_PASSWORD is required}"
: "${DB_DATABASE:?DB_DATABASE is required}"

if [ "$DB_DATABASE" != "$POSTGRES_DB" ]; then
  echo "Runtime target database must match the initialized PostgreSQL database" >&2
  exit 64
fi

if [ "$DB_USER" = "$POSTGRES_USER" ] || [ "$DB_MIGRATION_USER" = "$POSTGRES_USER" ] || [ "$DB_USER" = "$DB_MIGRATION_USER" ]; then
  echo "Bootstrap, migration, and runtime roles must be distinct" >&2
  exit 64
fi
if [ "$DB_PASSWORD" = "$DB_MIGRATION_PASSWORD" ]; then
  echo "Migration and runtime passwords must be distinct" >&2
  exit 64
fi

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_role DB_USER
\getenv app_password DB_PASSWORD
\getenv migration_role DB_MIGRATION_USER
\getenv migration_password DB_MIGRATION_PASSWORD
\getenv database_name POSTGRES_DB

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT',
  :'app_role', :'app_password'
) \gexec
SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT',
  :'migration_role', :'migration_password'
) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'database_name', :'app_role') \gexec
SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', :'database_name', :'migration_role') \gexec
ALTER SCHEMA public OWNER TO :"migration_role";
GRANT USAGE ON SCHEMA public TO :"app_role";
CREATE TABLE public.op41_runtime_privilege_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  schema_version integer NOT NULL,
  manifest_sha256 text,
  applied_at timestamptz
);
INSERT INTO public.op41_runtime_privilege_state (singleton, schema_version)
VALUES (true, 1);
ALTER TABLE public.op41_runtime_privilege_state OWNER TO :"migration_role";
SQL
