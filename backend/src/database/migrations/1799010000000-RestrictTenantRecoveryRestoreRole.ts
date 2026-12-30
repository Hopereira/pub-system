import { MigrationInterface, QueryRunner } from 'typeorm';
import { RUNTIME_TABLE_PRIVILEGES } from '../runtime-role-privileges';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../../modulos/tenant-recovery/tenant-recovery-entity.registry';
import { TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES } from '../../modulos/tenant-recovery/tenant-recovery-restore-coverage';
import { AddTenantRecoveryWriteFence1799000000000 } from './1799000000000-AddTenantRecoveryWriteFence';

const RESTORE_REFERENCE_READ_TABLES = ['comandas', 'itens_pedido'] as const;

async function resolveRoles(queryRunner: QueryRunner): Promise<{ applicationRole: string; restoreRole?: string }> {
  const applicationRole = process.env.TENANT_RECOVERY_APP_ROLE?.trim();
  if (!applicationRole) throw new Error('TENANT_RECOVERY_APP_ROLE must explicitly name the application database role.');
  const appRows = await queryRunner.query(
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1', [applicationRole],
  ) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>;
  if (appRows.length !== 1 || appRows[0].rolsuper || appRows[0].rolbypassrls) {
    throw new Error('TENANT_RECOVERY_APP_ROLE must exist and must not have SUPERUSER or BYPASSRLS.');
  }

  const restoreRole = process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim();
  const restoreUsername = process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME?.trim();
  const restorePassword = process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;
  if (!restoreRole && !restoreUsername && !restorePassword) return { applicationRole };
  if (!restoreRole || !restoreUsername || !restorePassword || restoreRole !== restoreUsername || restoreRole === applicationRole) {
    throw new Error('Tenant recovery restore role requires a distinct direct login and all restore DB credentials.');
  }
  const restoreRows = await queryRunner.query(
    `SELECT r.rolsuper, r.rolbypassrls, r.rolcanlogin, r.rolcreaterole, r.rolcreatedb, r.rolreplication,
            pg_has_role($1, $2, 'MEMBER') AS app_can_assume_restore_role,
            EXISTS (SELECT 1 FROM pg_auth_members am WHERE am.member = r.oid) AS restore_has_role_memberships
       FROM pg_roles r WHERE r.rolname = $2`,
    [applicationRole, restoreRole],
  ) as Array<{ rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolreplication: boolean; app_can_assume_restore_role: boolean; restore_has_role_memberships: boolean }>;
  const role = restoreRows[0];
  if (!role || role.rolsuper || role.rolbypassrls || !role.rolcanlogin || role.rolcreaterole || role.rolcreatedb
    || role.rolreplication || role.app_can_assume_restore_role || role.restore_has_role_memberships) {
    throw new Error('Tenant recovery restore DB role must be a separate non-privileged login unavailable to the app role.');
  }
  return { applicationRole, restoreRole };
}

export class RestrictTenantRecoveryRestoreRole1799010000000 implements MigrationInterface {
  name = 'RestrictTenantRecoveryRestoreRole1799010000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const { applicationRole, restoreRole } = await resolveRoles(queryRunner);
    const app = `"${applicationRole.replace(/"/g, '""')}"`;
    const ownerRows = await queryRunner.query(`
      SELECT DISTINCT pg_get_userbyid(p.proowner) AS role_name
        FROM pg_proc p
       WHERE p.oid IN (
         'public.tenant_recovery_write_fence_is_maintenance(uuid)'::regprocedure,
         'public.tenant_recovery_write_fence_before_write()'::regprocedure
       )
    `) as Array<{ role_name: string }>;
    const functionOwner = ownerRows.length === 1 ? ownerRows[0].role_name : undefined;
    if (!functionOwner || functionOwner === applicationRole) {
      throw new Error('Tenant recovery fence functions require a database role distinct from the application role.');
    }
    const ownerMembership = await queryRunner.query(
      `SELECT pg_has_role($1, $2, 'MEMBER') AS app_can_assume_function_owner`,
      [applicationRole, functionOwner],
    ) as Array<{ app_can_assume_function_owner: boolean }>;
    if (ownerMembership[0]?.app_can_assume_function_owner) {
      throw new Error('Application database role must not be able to assume the tenant recovery fence function owner.');
    }
    await queryRunner.query('REVOKE ALL ON TABLE tenant_recovery_maintenance FROM PUBLIC');
    const roleRows = await queryRunner.query(
      `SELECT rolname FROM pg_roles
        WHERE rolname !~ '^pg_' AND rolname <> $1 AND ($2::text IS NULL OR rolname <> $2)`,
      [applicationRole, restoreRole ?? null],
    ) as Array<{ rolname: string }>;
    for (const { rolname } of roleRows) {
      await queryRunner.query(`REVOKE ALL ON TABLE tenant_recovery_maintenance FROM "${rolname.replace(/"/g, '""')}"`);
    }
    await queryRunner.query(`REVOKE ALL ON TABLE tenant_recovery_maintenance FROM ${app}`);
    await queryRunner.query(`GRANT SELECT ON TABLE tenant_recovery_maintenance TO ${app}`);
    if (restoreRole) {
      const restore = `"${restoreRole.replace(/"/g, '""')}"`;
      await queryRunner.query(`GRANT USAGE ON SCHEMA public TO ${restore}`);
      await queryRunner.query(`GRANT SELECT, INSERT, UPDATE ON TABLE tenant_recovery_maintenance TO ${restore}`);
      const restorableNames = new Set<string>(TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES);
      const restoreTables = new Set(TENANT_RECOVERY_ENTITY_REGISTRY
        .filter((entry) => restorableNames.has(entry.entityName))
        .map((entry) => entry.tableName));
      for (const { table, privileges } of RUNTIME_TABLE_PRIVILEGES) {
        if (!restoreTables.has(table)) continue;
        let narrowPrivileges = [...privileges];
        if (table === 'tenants' || table === 'funcionarios') narrowPrivileges = ['SELECT', 'UPDATE'];
        if (table === 'turnos_funcionario') narrowPrivileges = ['SELECT', 'INSERT', 'UPDATE'];
        await queryRunner.query(
          `GRANT ${narrowPrivileges.join(', ')} ON TABLE public."${table.replace(/"/g, '""')}" TO ${restore}`,
        );
      }
      for (const table of RESTORE_REFERENCE_READ_TABLES) {
        const policy = RUNTIME_TABLE_PRIVILEGES.find((entry) => entry.table === table);
        if (!policy?.privileges.includes('SELECT')) {
          throw new Error(`Tenant recovery restore reference table lacks an explicit SELECT runtime policy: ${table}`);
        }
        await queryRunner.query(`GRANT SELECT ON TABLE public."${table}" TO ${restore}`);
      }
      await queryRunner.query('GRANT SELECT, INSERT ON TABLE public.audit_logs TO ' + restore);
      await queryRunner.query('GRANT SELECT ON TABLE public.tenant_recovery_points TO ' + restore);
      const sequenceRows = await queryRunner.query(
        `SELECT sequence_ns.nspname AS schema_name, sequence.relname AS sequence_name
           FROM pg_class sequence
           JOIN pg_namespace sequence_ns ON sequence_ns.oid = sequence.relnamespace
           JOIN pg_depend dependency ON dependency.objid = sequence.oid
             AND dependency.classid = 'pg_class'::regclass AND dependency.refclassid = 'pg_class'::regclass
             AND dependency.deptype IN ('a', 'i')
           JOIN pg_class table_ref ON table_ref.oid = dependency.refobjid
           JOIN pg_namespace table_ns ON table_ns.oid = table_ref.relnamespace
          WHERE sequence.relkind = 'S' AND table_ns.nspname = 'public'
            AND table_ref.relname = ANY($1::text[])
          ORDER BY sequence_ns.nspname, sequence.relname`,
        [[...restoreTables, 'audit_logs']],
      ) as Array<{ schema_name: string; sequence_name: string }>;
      for (const { schema_name, sequence_name } of sequenceRows) {
        const qualified = `"${schema_name.replace(/"/g, '""')}"."${sequence_name.replace(/"/g, '""')}"`;
        await queryRunner.query(`GRANT USAGE, SELECT ON SEQUENCE ${qualified} TO ${restore}`);
      }
    }
    const appWriteRows = await queryRunner.query(
      `SELECT has_table_privilege($1, 'tenant_recovery_maintenance', 'INSERT') AS can_insert,
              has_table_privilege($1, 'tenant_recovery_maintenance', 'UPDATE') AS can_update`,
      [applicationRole],
    ) as Array<{ can_insert: boolean; can_update: boolean }>;
    if (appWriteRows[0]?.can_insert || appWriteRows[0]?.can_update) {
      throw new Error('Application database role still inherits tenant recovery maintenance write privileges.');
    }
    const ownerIdentifier = `"${functionOwner.replace(/"/g, '""')}"`;
    await queryRunner.query(`GRANT SELECT ON TABLE tenant_recovery_maintenance TO ${ownerIdentifier}`);
    await queryRunner.query('DROP POLICY IF EXISTS tenant_recovery_write_fence_internal_read ON tenant_recovery_maintenance');
    await queryRunner.query(`CREATE POLICY tenant_recovery_write_fence_internal_read
      ON tenant_recovery_maintenance FOR SELECT TO ${ownerIdentifier} USING (true)`);

    // Reinstall trigger arguments with the authenticated restore login. If
    // restore credentials are absent, the generated trigger has no bypass.
    await new AddTenantRecoveryWriteFence1799000000000().up(queryRunner);
  }

  async down(): Promise<void> {
    // Keep write fencing and least-privilege grants in place on rollback.
  }
}
