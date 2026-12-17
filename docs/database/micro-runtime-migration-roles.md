# Micro image database role separation

The micro image supports three entrypoint modes:

- `migrate`: requires `DB_MIGRATION_USER` and `DB_MIGRATION_PASSWORD`, maps them to the existing TypeORM `DB_USER`/`DB_PASSWORD` inputs for `run-migrations.js`, and exits after the migration process.
- `app`: requires the runtime `DB_USER` and `DB_PASSWORD`, rejects migration credentials in the container environment, and starts Nest without applying migrations.
- `start` (default): preserves direct image startup behavior by requiring two distinct roles, running migrations with the migration role, removing those credentials from the child environment, then starting the app with the runtime role.

## Role contract

| Role | Use | Required access |
|---|---|---|
| PostgreSQL bootstrap (`POSTGRES_USER`) | Initial local database setup only | PostgreSQL bootstrap administrator; never passed to the API or migration job |
| Migration (`DB_MIGRATION_USER`) | One-shot migration job | Owns `public`, can create objects in the target database; must not be SUPERUSER/BYPASSRLS |
| Runtime (`DB_USER`) | Backend API | CONNECT, schema USAGE, DML on application tables, sequence USAGE/SELECT, no DDL |

`docker-compose.micro.yml` starts `migrate` as a one-shot service and starts `backend` only after that service exits successfully. Copy `.env.runtime.example` to `.env.runtime`, `.env.bootstrap.example` to `.env.bootstrap`, and `.env.migration.example` to `.env.migration`. Start with `docker compose --env-file .env.runtime -f docker-compose.micro.yml up -d`. The API receives only `.env.runtime`; the migration job receives only `.env.migration`; PostgreSQL bootstrap receives `.env.bootstrap` and `.env.migration`, plus the runtime role values needed to create the app role. Keep the three roles distinct. Never put bootstrap or migration credentials in `.env.runtime`.

For a new local PostgreSQL volume, `scripts/db/initialize-micro-roles.sh` creates distinct non-superuser runtime and migration roles, makes the migration role owner of `public`, and configures future DML grants. The script runs only through the official PostgreSQL image's empty-data-directory initialization hook.

TypeORM's `public.migrations` table and `public.migrations_id_seq` are migration metadata, not application data. After every migration run, `run-migrations.ts` revokes all direct runtime privileges on those objects; the migration role remains their owner and retains access. This post-migration step is required because PostgreSQL default table/sequence grants also match objects created by TypeORM. Runtime access to application tables remains governed by the grants above.

For an existing database or volume, that hook does not run again and this change does not rewrite existing ownership or grants. Do not remove or recreate a volume to force initialization. A reviewed, forward-only role/ownership procedure and disposable PostgreSQL restore proof are required before using this path for an existing installation. Until then, deployment must fail closed.

### Existing-volume conversion gate

Treat conversion of a non-empty database as a separate, reviewed maintenance operation. Do not point the empty-volume initializer at an existing database or run the role-changing SQL against production as part of app startup.

1. Restore a full data backup plus the PostgreSQL role/grant inventory to a disposable PostgreSQL 17 target. Confirm `current_database()` and the application schema before changing roles.
2. Inventory owners and attributes with read-only queries:

   ```sql
   SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
     FROM pg_roles
    WHERE rolname IN ('<old_app_role>', '<new_runtime_role>', '<new_migration_role>');

   SELECT n.nspname, c.relkind, pg_get_userbyid(c.relowner) AS owner, count(*)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
    GROUP BY n.nspname, c.relkind, c.relowner
    ORDER BY n.nspname, owner, c.relkind;
   ```

3. Create distinct runtime and migration roles using the reviewed role creation block from `scripts/db/initialize-micro-roles.sh`, substituting secrets through protected environment variables/psql `\getenv`, never through command arguments. Preserve the old role until the restored copy and full app smoke pass.
4. Generate an explicit ownership plan for each existing application object owned by the old role. Review tables/partitions, views, sequences, custom types, and functions separately; apply only statements for verified application objects. Do not use `REASSIGN OWNED` unless an object-owner inventory proves that every object it would affect belongs to this application and the change is approved.
5. Set migration-role ownership for approved application objects, set default privileges for new application objects, and grant the runtime role only schema USAGE, application-table DML, and any application-sequence privileges actually required. Exclude `public.migrations` and `public.migrations_id_seq` from runtime access. Verify runtime `rolsuper=false`, `rolbypassrls=false`, no DDL/TRUNCATE/CREATE rights, and successful expected RLS behavior using separate logins.
6. Re-run the complete restore, migration chain, and application journey on a second disposable target. Only a separately reviewed runbook may later apply the same explicit change plan to an existing service.

This procedure is deliberately not automated: a generic ownership transfer can move unrelated objects or leave application objects owned by the wrong principal. Existing-volume provisioning remains an explicit release blocker until an exact object plan and restore evidence exist.

## Blue-Green deploy contract

`scripts/deploy-blue-green.sh IMAGE_SHA RUNTIME_ENV MIGRATION_ENV` renders two mode-0600 Docker env projections from separate inputs. The migration projection contains only database target fields and the dedicated migration identity. It runs the immutable image's `migrate` mode before starting the candidate in `app` mode. A migration can change the live schema before the candidate is healthy; image/Nginx rollback does not restore the database. Therefore migrations still need verified expand/contract compatibility with the active and rollback application versions, plus a tested backup/restore plan, before release is eligible.

For each release, prove migration compatibility on a full disposable restore: old application works before migration; old application remains healthy immediately after migration; the candidate starts and passes health/readiness; then a forced candidate failure returns Nginx and the old application while the expanded schema remains usable. Destructive contract steps require a later release after the rollback window. A code-only rollback must never be recorded as database rollback or backup/restore evidence.

## Not yet certified

This change supplies role separation and a one-shot job interface; it does not prove role grants on an existing database, actual micro-image startup, `/health/ready`, Nginx traffic switch, or rollback after a schema change. Release remains blocked until those checks pass in a disposable environment with real PostgreSQL, app containers, and Nginx.
