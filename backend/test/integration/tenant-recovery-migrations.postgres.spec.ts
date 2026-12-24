import { randomUUID } from 'node:crypto';
import { CreateTenantRecoveryMaintenance1795130000000 } from '../../src/database/migrations/1795130000000-CreateTenantRecoveryMaintenance';
import { CreateTenantRecoveryPoints1795140000000 } from '../../src/database/migrations/1795140000000-CreateTenantRecoveryPoints';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

describe('tenant recovery migrations (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });

  afterAll(async () => {
    await context?.cleanup();
  });

  it('enforces tenant RLS and least-privilege app grants on both recovery tables', async () => {
    const runner = context.observer.createQueryRunner();
    const roleName = `tenant_recovery_test_${randomUUID().replace(/-/g, '')}`;
    const roleIdentifier = `"${roleName}"`;
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const operationId = randomUUID();
    const previousRole = process.env.TENANT_RECOVERY_APP_ROLE;
    let roleCreated = false;
    let transactionStarted = false;

    try {
      await runner.connect();
      const existingTables = await runner.query(`
        SELECT to_regclass('public.tenant_recovery_maintenance') IS NOT NULL AS maintenance_exists,
               to_regclass('public.tenant_recovery_points') IS NOT NULL AS points_exists
      `);
      if (existingTables[0]?.maintenance_exists || existingTables[0]?.points_exists) {
        throw new Error('tenant recovery migration integration requires an empty test schema');
      }

      await runner.query(`CREATE ROLE ${roleIdentifier} NOSUPERUSER NOBYPASSRLS NOLOGIN`);
      roleCreated = true;
      process.env.TENANT_RECOVERY_APP_ROLE = roleName;
      await runner.startTransaction();
      transactionStarted = true;
      await new CreateTenantRecoveryMaintenance1795130000000().up(runner);
      await new CreateTenantRecoveryPoints1795140000000().up(runner);

      const catalogs = await runner.query(`
        SELECT relname, relrowsecurity, relforcerowsecurity
        FROM pg_class
        WHERE relnamespace = 'public'::regnamespace
          AND relname = ANY($1::text[])
        ORDER BY relname
      `, [['tenant_recovery_maintenance', 'tenant_recovery_points']]);
      expect(catalogs).toEqual([
        { relname: 'tenant_recovery_maintenance', relrowsecurity: true, relforcerowsecurity: true },
        { relname: 'tenant_recovery_points', relrowsecurity: true, relforcerowsecurity: true },
      ]);

      const grants = await runner.query(`
        SELECT has_table_privilege($1, 'tenant_recovery_maintenance', 'SELECT') AS maintenance_select,
               has_table_privilege($1, 'tenant_recovery_maintenance', 'INSERT') AS maintenance_insert,
               has_table_privilege($1, 'tenant_recovery_maintenance', 'UPDATE') AS maintenance_update,
               has_table_privilege($1, 'tenant_recovery_maintenance', 'DELETE') AS maintenance_delete,
               has_table_privilege($1, 'tenant_recovery_points', 'DELETE') AS points_delete
      `, [roleName]);
      expect(grants).toEqual([{
        maintenance_select: true,
        maintenance_insert: true,
        maintenance_update: true,
        maintenance_delete: false,
        points_delete: true,
      }]);
      const publicAcl = await runner.query(`
        SELECT EXISTS (
          SELECT 1
          FROM pg_class AS relation,
               LATERAL aclexplode(relation.relacl) AS acl
          WHERE relation.relnamespace = 'public'::regnamespace
            AND relation.relname IN ('tenant_recovery_maintenance', 'tenant_recovery_points')
            AND acl.grantee = 0
        ) AS public_has_table_privilege
      `);
      expect(publicAcl).toEqual([{ public_has_table_privilege: false }]);

      await runner.query(`SET LOCAL ROLE ${roleIdentifier}`);
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      await runner.query(`
        INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
        VALUES ($1::uuid, $2::uuid, 1, 'MAINTENANCE')
      `, [tenantA, operationId]);
      await runner.query(`
        INSERT INTO tenant_recovery_points (
          id, tenant_id, operation_id, state, object_prefix, manifest_sha256,
          schema_version, registry_version
        ) VALUES ($1::uuid, $2::uuid, $3::uuid, 'READY', $4, $5, 'schema-v1', 'registry-v1')
      `, [randomUUID(), tenantA, operationId, `tenant/${tenantA}/recovery/${operationId}/`, 'a'.repeat(64)]);
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_maintenance'))
        .toEqual([{ tenant_id: tenantA }]);
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_points'))
        .toEqual([{ tenant_id: tenantA }]);

      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_maintenance')).toEqual([]);
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_points')).toEqual([]);

      await runner.query("SELECT set_config('app.current_tenant_id', '', true)");
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_maintenance')).toEqual([]);
      expect(await runner.query('SELECT tenant_id FROM tenant_recovery_points')).toEqual([]);
    } finally {
      try {
        if (transactionStarted && runner.isTransactionActive) await runner.rollbackTransaction();
      } finally {
        try {
          if (roleCreated) await runner.query(`DROP ROLE IF EXISTS ${roleIdentifier}`);
        } finally {
          if (previousRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
          else process.env.TENANT_RECOVERY_APP_ROLE = previousRole;
          if (!runner.isReleased) await runner.release();
        }
      }
    }
  });
});
