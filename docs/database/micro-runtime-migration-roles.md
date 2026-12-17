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
| Runtime (`DB_USER`) | Backend API | CONNECT, schema USAGE, explicit reviewed table/verb grants; no DDL, ownership, membership, or automatic sequence access |

`docker-compose.micro.yml` starts `migrate` as a one-shot service and starts `backend` only after that service exits successfully. Keep runtime, bootstrap, and migration env files separate. The migration env file must include `DB_RUNTIME_PRIVILEGES_APPLY=true` only for a newly initialized disposable/local volume or a specifically reviewed clone conversion. Without it, the split-role migration job exits before database connection. Start with `docker compose --env-file .env.runtime -f docker-compose.micro.yml up -d`. The API receives only `.env.runtime`; the migration job receives only `.env.migration`; PostgreSQL bootstrap receives `.env.bootstrap` and `.env.migration`, plus the runtime role values needed to create the app role. Keep the three roles distinct. Never put bootstrap or migration credentials in `.env.runtime`.

For a new local PostgreSQL volume, `scripts/db/initialize-micro-roles.sh` creates distinct non-superuser runtime and migration roles, makes the migration role owner of `public`, and creates `op41_runtime_privilege_state` as an initialization marker. It does not grant runtime access to future objects. Applying the explicit runtime allowlist is a separate operation: set `DB_RUNTIME_PRIVILEGES_APPLY=true` only in the isolated migration job after reviewing the target and backup. The job requires the marker before running migrations; an ordinary existing volume without it fails before any migration. Every authorized migration-job invocation reconciles direct table/sequence ACLs, migration-history ACLs, and migration-role default ACLs in one transaction, then stores the manifest hash. The marker is an additional guard and does not replace the separately reviewed existing-volume conversion procedure. New tables remain inaccessible until their caller verbs are reviewed and added to `backend/src/database/runtime-role-privileges.ts`. The initializer runs only through the official PostgreSQL image's empty-data-directory initialization hook.

TypeORM's `public.migrations` table and `public.migrations_id_seq` are migration metadata, not application data. When the explicit reconciliation flag is enabled, `run-migrations.ts` revokes runtime default privileges, revokes existing direct runtime grants across public tables/sequences, reapplies only the reviewed table/verb allowlist, and revokes migration-history access atomically. A failure rolls back the full ACL reconciliation. The migration role remains history owner and retains access. The API app mode never runs migrations or ACL reconciliation.

For an existing database or volume, the empty-volume hook does not run again and the initialization marker is absent. Do not set `DB_RUNTIME_PRIVILEGES_APPLY=true` for an existing installation: the runner refuses it before running migrations. Do not remove or recreate a volume to force initialization. A reviewed, forward-only role/ownership procedure, effective-privilege verification (including PUBLIC, memberships, column ACLs and other object creators), and disposable PostgreSQL restore proof are required before using a separately designed conversion path for an existing installation. Until then, deployment must fail closed.

### Existing-volume conversion gate

**This section is a disposable-clone design gate, not an execution procedure. Do not apply it to production or any existing service volume. Production conversion is prohibited unless a separate owner-reviewed and certified maintenance procedure is approved for that exact installation.** The empty-volume initializer is not an upgrade mechanism and must never be pointed at a non-empty database.

1. Preserve the source volume and take a full database archive plus a separate PostgreSQL globals/role artifact. Store both with restricted access; globals can contain credential verifiers. Record their SHA-256 values without printing contents or credentials. The database archive must preserve owners and ACLs for this conversion proof; a restore made with `--no-owner --no-privileges` is insufficient.
2. Restore the archive and required role metadata into a new disposable PostgreSQL 17 clone on an isolated network. Do not mount or reuse the source volume. Before any role change, verify the target identity and keep a before-inventory artifact:

   ```sql
   SELECT current_database() AS database_name,
          inet_server_addr() AS server_address,
          inet_server_port() AS server_port,
          version() AS server_version;

   SELECT rolname, rolcanlogin, rolsuper, rolinherit, rolcreaterole,
          rolcreatedb, rolreplication, rolbypassrls, rolconfig
     FROM pg_roles
    ORDER BY rolname;

   SELECT pg_get_userbyid(member) AS member_role,
          pg_get_userbyid(roleid) AS granted_role,
          pg_get_userbyid(grantor) AS grantor,
          admin_option, inherit_option, set_option
     FROM pg_auth_members
    ORDER BY member_role, granted_role;

   SELECT datname, pg_get_userbyid(datdba) AS owner, datacl::text AS acl
     FROM pg_database
    WHERE datname = current_database();

   SELECT nspname, pg_get_userbyid(nspowner) AS owner, nspacl::text AS acl
     FROM pg_namespace
    WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    ORDER BY nspname;

   SELECT n.nspname, c.relname, c.relkind,
          pg_get_userbyid(c.relowner) AS owner, c.relacl::text AS acl
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')
    ORDER BY n.nspname, c.relname;

   SELECT n.nspname, c.relname, a.attname, a.attacl::text AS column_acl
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
    ORDER BY n.nspname, c.relname, a.attnum;

   SELECT n.nspname, p.proname, p.prokind,
          pg_get_function_identity_arguments(p.oid) AS identity_arguments,
          pg_get_userbyid(p.proowner) AS owner, p.proacl::text AS acl
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    ORDER BY n.nspname, p.proname, identity_arguments;

   SELECT n.nspname, t.typname, t.typtype,
          pg_get_userbyid(t.typowner) AS owner, t.typacl::text AS acl
     FROM pg_type t
     JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    ORDER BY n.nspname, t.typname;

   SELECT e.extname, n.nspname AS schema_name,
          pg_get_userbyid(e.extowner) AS owner, e.extversion
     FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace
    ORDER BY e.extname;

   SELECT oid AS large_object_oid,
          lomowner::regrole AS owner,
          lomacl::text AS acl
     FROM pg_largeobject_metadata
    ORDER BY oid;

   SELECT pg_get_userbyid(defaclrole) AS creator_role,
          CASE WHEN defaclnamespace = 0 THEN '<all schemas>'
               ELSE defaclnamespace::regnamespace::text END AS schema_name,
          defaclobjtype, defaclacl::text AS default_acl
     FROM pg_default_acl
    ORDER BY creator_role, schema_name, defaclobjtype;
   ```

   This inventory is read-only. Preserve NULL ACLs as meaningful evidence; they mean no explicit ACL entry, not proof that the owner lacks privileges. Do not include role password hashes in reports or logs. Extension-owned objects are inventoried but must not be transferred as ordinary application objects.
3. Compare the before-inventory with the declared application schema and the reviewed runtime/migration contract. Create new distinct roles only inside the disposable clone using protected secret handling. Preserve the old roles until restore, migration, runtime access, and application smoke tests pass. Record memberships and inherited privileges explicitly; role names and `NOSUPERUSER` alone do not prove effective privilege boundaries.
4. Generate a candidate SQL plan as a review artifact, one explicit statement per verified application object whose owner is the legacy application role. Include schema, object type, fully qualified name, current owner, target migration owner, relevant ACLs, and rationale. Review tables/partitions, views, materialized views, sequences, routines, custom types, and large objects separately. Exclude system and extension-owned objects, unrelated owners, and objects whose application ownership is ambiguous. Do not execute generated SQL automatically. Do not use generic `REASSIGN OWNED`, blanket schema ownership transfer, or a broad `ALTER ... OWNER` loop.
5. After independent review of the plan, apply it only to the disposable clone. Remove runtime default privileges and apply an explicit reviewed table/verb allowlist; do not grant future tables or sequences automatically. Keep `public.migrations` and `public.migrations_id_seq` owned by the migrator and without direct runtime privileges. Do not add runtime CREATE, schema CREATE, ownership, role membership, or RLS bypass to make a failed migration pass.
6. Capture the same read-only inventory after conversion and compare owners, memberships, database/schema/object ACLs, default ACLs, extensions, and large-object owners/ACLs against the approved plan. Verify effective privileges with separate migration and runtime logins, including runtime DDL denial, migration history access, application table access, and expected RLS behavior. Run the full migration chain and scoped application smoke against the clone; retain redacted logs and hashes.
7. Restore the original preserved archive and role metadata into a second new disposable clone and repeat the exact reviewed plan and verification. Both clones must match the expected owners/grants and application checks before the conversion design can be considered reproducible.

This runbook does not authorize a production change. Existing-volume conversion remains blocked until a separate installation-specific procedure is reviewed and certified, with the inventory, backup/restore, two-clone reproducibility, rollback/recovery, and application compatibility evidence attached. Do not delete, recreate, or modify an existing volume to trigger initialization.

## Blue-Green deploy contract

`scripts/deploy-blue-green.sh IMAGE_SHA RUNTIME_ENV MIGRATION_ENV` renders two mode-0600 Docker env projections from separate inputs. The migration projection contains only database target fields and the dedicated migration identity. It runs the immutable image's `migrate` mode before starting the candidate in `app` mode. A migration can change the live schema before the candidate is healthy; image/Nginx rollback does not restore the database. Therefore migrations still need verified expand/contract compatibility with the active and rollback application versions, plus a tested backup/restore plan, before release is eligible.

For each release, prove migration compatibility on a full disposable restore: old application works before migration; old application remains healthy immediately after migration; the candidate starts and passes health/readiness; then a forced candidate failure returns Nginx and the old application while the expanded schema remains usable. Destructive contract steps require a later release after the rollback window. A code-only rollback must never be recorded as database rollback or backup/restore evidence.

## Not yet certified

This change supplies role separation and a one-shot job interface; it does not prove role grants on an existing database, actual micro-image startup, `/health/ready`, Nginx traffic switch, or rollback after a schema change. Release remains blocked until those checks pass in a disposable environment with real PostgreSQL, app containers, and Nginx.
