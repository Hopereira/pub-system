import { EnableRetiradaItensRowLevelSecurity1795160000000 } from '../../src/database/migrations/1795160000000-EnableRetiradaItensRowLevelSecurity';

describe('EnableRetiradaItensRowLevelSecurity1795160000000', () => {
  const originalRole = process.env.TENANT_RECOVERY_APP_ROLE;
  beforeEach(() => { process.env.TENANT_RECOVERY_APP_ROLE = 'pubsystem_test_app'; });
  afterAll(() => {
    if (originalRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = originalRole;
  });

  it('refuses a missing required table column before DDL', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('FROM pg_roles')
      ? [{ rolsuper: false, rolbypassrls: false }]
      : []);
    await expect(new EnableRetiradaItensRowLevelSecurity1795160000000().up({ query } as any))
      .rejects.toThrow('Required tenant recovery schema missing for retiradas_itens.');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('requires a non-bypass application role before inspecting or altering schema', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('FROM pg_roles')
      ? [{ rolsuper: true, rolbypassrls: false }]
      : []);
    await expect(new EnableRetiradaItensRowLevelSecurity1795160000000().up({ query } as any))
      .rejects.toThrow('TENANT_RECOVERY_APP_ROLE must exist and must not have SUPERUSER or BYPASSRLS.');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('refuses rollback of forward-only tenant constraints and RLS', async () => {
    await expect(new EnableRetiradaItensRowLevelSecurity1795160000000().down())
      .rejects.toThrow('Retirada-item RLS and tenant-scoped references are forward-only; deploy a reviewed forward migration.');
  });
});
