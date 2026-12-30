import { CreateTenantRecoveryMaintenance1795130000000 } from '../migrations/1795130000000-CreateTenantRecoveryMaintenance';
import { CreateTenantRecoveryPoints1795140000000 } from '../migrations/1795140000000-CreateTenantRecoveryPoints';

const migrations = [
  {
    table: 'tenant_recovery_maintenance',
    create: () => new CreateTenantRecoveryMaintenance1795130000000(),
    grant: 'GRANT SELECT ON TABLE tenant_recovery_maintenance TO "pubsys_app"',
  },
  {
    table: 'tenant_recovery_points',
    create: () => new CreateTenantRecoveryPoints1795140000000(),
    grant: 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenant_recovery_points TO "pubsys_app"',
  },
] as const;

describe('tenant recovery migration role and RLS guards', () => {
  const originalRole = process.env.TENANT_RECOVERY_APP_ROLE;

  afterEach(() => {
    if (originalRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = originalRole;
  });

  for (const migration of migrations) {
    describe(migration.table, () => {
      it('requires an explicit app role before any DDL', async () => {
        delete process.env.TENANT_RECOVERY_APP_ROLE;
        const query = jest.fn();

        await expect(migration.create().up({ query } as any))
          .rejects.toThrow('TENANT_RECOVERY_APP_ROLE must explicitly name the application database role.');
        expect(query).not.toHaveBeenCalled();
      });

      it.each([
        ['missing role', []],
        ['SUPERUSER role', [{ rolsuper: true, rolbypassrls: false }]],
        ['BYPASSRLS role', [{ rolsuper: false, rolbypassrls: true }]],
      ])('rejects %s before DDL', async (_label, roleRows) => {
        process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
        const query = jest.fn().mockResolvedValue(roleRows);

        await expect(migration.create().up({ query } as any))
          .rejects.toThrow('TENANT_RECOVERY_APP_ROLE must exist and must not have SUPERUSER or BYPASSRLS.');
        expect(query).toHaveBeenCalledTimes(1);
        expect(String(query.mock.calls[0][0])).toContain('FROM pg_roles');
      });

      it('creates a tenant fail-closed RLS policy and least-privilege grants', async () => {
        process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
        const query = jest.fn(async (sql: string) => (
          sql.includes('FROM pg_roles') ? [{ rolsuper: false, rolbypassrls: false }] : undefined
        ));

        await migration.create().up({ query } as any);

        const sql = query.mock.calls.map(([statement]) => String(statement)).join('\n');
        expect(sql).toContain(`ALTER TABLE ${migration.table} ENABLE ROW LEVEL SECURITY`);
        expect(sql).toContain(`ALTER TABLE ${migration.table} FORCE ROW LEVEL SECURITY`);
        expect(sql).toContain(`tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')`);
        expect(sql).toContain('GRANT USAGE ON SCHEMA public TO "pubsys_app"');
        expect(sql).toContain(`REVOKE ALL ON TABLE ${migration.table} FROM PUBLIC`);
        expect(sql).toContain(migration.grant);
        if (migration.table === 'tenant_recovery_maintenance') {
          expect(sql).not.toMatch(/GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON TABLE tenant_recovery_maintenance TO "pubsys_app"/i);
        }
        expect(sql).not.toMatch(/GRANT\s+ALL|GRANT\s+.*TRUNCATE/i);
      });

      it('drops only its table on rollback', async () => {
        const query = jest.fn();
        await migration.create().down({ query } as any);
        expect(query).toHaveBeenCalledTimes(1);
        expect(query.mock.calls[0][0]).toBe(`DROP TABLE IF EXISTS ${migration.table}`);
      });
    });
  }
});
