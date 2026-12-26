import { AddTenantScopedMedalhaGarcomReference1795150000000 } from '../../src/database/migrations/1795150000000-AddTenantScopedMedalhaGarcomReference';

describe('AddTenantScopedMedalhaGarcomReference1795150000000', () => {
  const originalRole = process.env.TENANT_RECOVERY_APP_ROLE;
  beforeEach(() => { process.env.TENANT_RECOVERY_APP_ROLE = 'pubsystem_test_app'; });
  afterAll(() => {
    if (originalRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = originalRole;
  });

  it('fails closed when an existing tenant index has the wrong shape', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM pg_roles')) return [{ rolsuper: false, rolbypassrls: false }];
      if (sql.includes("to_regclass('public.medalhas')")) return [{ medals: 'medalhas', awards: 'medalhas_garcons' }];
      if (sql.includes('FROM information_schema.columns')) return [
        { table_name: 'medalhas', column_name: 'tenant_id', is_nullable: 'NO' },
        { table_name: 'medalhas', column_name: 'id', is_nullable: 'NO' },
        { table_name: 'medalhas_garcons', column_name: 'tenant_id', is_nullable: 'NO' },
        { table_name: 'medalhas_garcons', column_name: 'medalha_id', is_nullable: 'NO' },
      ];
      if (sql.includes('FROM pg_index')) return [];
      return [];
    });

    await expect(new AddTenantScopedMedalhaGarcomReference1795150000000().up({ query } as any))
      .rejects.toThrow('Required unique tenant reference index has an unexpected definition: public.ux_medalhas_tenant_id_id.');
    expect(query.mock.calls.some(([sql]) => String(sql).includes('ALTER TABLE public.medalhas_garcons'))).toBe(false);
  });

  it('requires a non-bypass application role and applies FORCE RLS with minimal grants', async () => {
    const statements: string[] = [];
    const query = jest.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes('FROM pg_roles')) return [{ rolsuper: false, rolbypassrls: false }];
      if (sql.includes("to_regclass('public.medalhas')")) return [{ medals: 'medalhas', awards: 'medalhas_garcons' }];
      if (sql.includes('FROM information_schema.columns')) return [
        { table_name: 'medalhas', column_name: 'tenant_id', is_nullable: 'NO' },
        { table_name: 'medalhas', column_name: 'id', is_nullable: 'NO' },
        { table_name: 'medalhas_garcons', column_name: 'tenant_id', is_nullable: 'NO' },
        { table_name: 'medalhas_garcons', column_name: 'medalha_id', is_nullable: 'NO' },
      ];
      if (sql.includes('FROM pg_index')) return [{ unique_index: true, valid_index: true, ready_index: true, exact_shape: true, columns: 'tenant_id,id' }];
      if (sql.includes('SELECT c.convalidated')) return [{ validated: true, delete_cascade: true, child_columns: 'tenant_id,medalha_id', parent_columns: 'tenant_id,id' }];
      return [];
    });

    await new AddTenantScopedMedalhaGarcomReference1795150000000().up({ query } as any);

    for (const table of ['medalhas', 'medalhas_garcons']) {
      expect(statements).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`);
      expect(statements.some((sql) => sql.includes(`REVOKE ALL ON TABLE public.${table} FROM PUBLIC`))).toBe(true);
      expect(statements.some((sql) => sql.includes(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO "pubsystem_test_app"`))).toBe(true);
      expect(statements.some((sql) => sql.includes(`GRANT ALL`) || sql.includes(`TRUNCATE`))).toBe(false);
    }
  });

  it('refuses rollback that would reintroduce the unscoped cascade', async () => {
    await expect(new AddTenantScopedMedalhaGarcomReference1795150000000().down())
      .rejects.toThrow('Rollback would restore an unscoped cross-tenant cascade; forward repair is required');
  });
});
