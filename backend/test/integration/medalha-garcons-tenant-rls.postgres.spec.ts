import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { withTenantRlsTransaction } from '../../src/common/tenant/tenant-rls-unit-of-work';
import { EnableMedalhaGarconsTenantRls1798500000001 } from '../../src/database/migrations/1798500000001-EnableMedalhaGarconsTenantRls';
import {
  createIsolatedPostgresRoleDataSource,
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

describe('medalhas_garcons tenant RLS (PostgreSQL)', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let runtimeRole = '';
  let runtimePassword = '';
  let runtimeRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op69_medalha_rls');
    setup = isolated.dataSource;
    runtimeRole = `pubsystem_app_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    runtimePassword = randomUUID().replace(/-/g, '');

    await setup.query(`CREATE TABLE public.medalhas_garcons (
      id uuid PRIMARY KEY,
      tenant_id uuid,
      funcionario_id uuid NOT NULL,
      medalha_id uuid NOT NULL,
      metadata jsonb
    )`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (setup?.isInitialized && isolated && runtimeRoleCreated) {
      await setup.query(`DROP OWNED BY "${runtimeRole}"`);
      await setup.query(`REVOKE CONNECT ON DATABASE "${isolated.databaseName}" FROM "${runtimeRole}"`);
      await setup.query(`DROP ROLE "${runtimeRole}"`);
    }
    await isolated?.cleanup();
  });

  it('rejects tenantless rows before enabling RLS, then applies the policy after reconciliation', async () => {
    if (!setup || !isolated) throw new Error('Isolated PostgreSQL fixture was not initialized.');
    await setup.query(
      `INSERT INTO public.medalhas_garcons (id, tenant_id, funcionario_id, medalha_id)
       VALUES ($1, NULL, $2, $3)`,
      [randomUUID(), randomUUID(), randomUUID()],
    );

    const rejectedMigration = setup.createQueryRunner();
    try {
      await rejectedMigration.connect();
      await rejectedMigration.startTransaction();
      await expect(
        new EnableMedalhaGarconsTenantRls1798500000001().up(rejectedMigration),
      ).rejects.toThrow(/contains rows without a tenant/i);
    } finally {
      if (rejectedMigration.isTransactionActive) await rejectedMigration.rollbackTransaction();
      await rejectedMigration.release();
    }

    const [unprotectedState] = await setup.query(`
      SELECT c.relrowsecurity AS enabled,
             EXISTS (
               SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
             ) AS has_policy
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'medalhas_garcons'
    `);
    expect(unprotectedState).toEqual({ enabled: false, has_policy: false });

    await setup.query('DELETE FROM public.medalhas_garcons WHERE tenant_id IS NULL');
    const acceptedMigration = setup.createQueryRunner();
    try {
      await acceptedMigration.connect();
      await acceptedMigration.startTransaction();
      await new EnableMedalhaGarconsTenantRls1798500000001().up(acceptedMigration);
      await acceptedMigration.commitTransaction();
    } finally {
      if (acceptedMigration.isTransactionActive) await acceptedMigration.rollbackTransaction();
      await acceptedMigration.release();
    }

    await setup.query(`CREATE ROLE "${runtimeRole}" LOGIN PASSWORD '${runtimePassword}'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
    runtimeRoleCreated = true;
    await setup.query(`GRANT CONNECT ON DATABASE "${isolated.databaseName}" TO "${runtimeRole}"`);
    await setup.query(`GRANT USAGE ON SCHEMA public TO "${runtimeRole}"`);
    await setup.query(`GRANT SELECT, INSERT, DELETE ON public.medalhas_garcons TO "${runtimeRole}"`);
    await setup.query(`ALTER TABLE public.medalhas_garcons OWNER TO "${runtimeRole}"`);

    runtime = createIsolatedPostgresRoleDataSource(isolated.databaseName, runtimeRole, runtimePassword);
    await runtime.initialize();
  });

  it('forces tenant policy for the non-bypass application table owner', async () => {
    if (!setup) throw new Error('Isolated PostgreSQL fixture was not initialized.');
    const [state] = await setup.query(`
      SELECT c.relrowsecurity AS enabled,
             c.relforcerowsecurity AS forced,
             r.rolsuper AS is_superuser,
             r.rolbypassrls AS bypasses_rls,
             pg_get_userbyid(c.relowner) = r.rolname AS owns_table,
             EXISTS (
               SELECT 1 FROM pg_policy p
                WHERE p.polrelid = c.oid
                  AND p.polname = 'medalhas_garcons_tenant_isolation'
             ) AS has_policy
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN pg_roles r
       WHERE n.nspname = 'public' AND c.relname = 'medalhas_garcons' AND r.rolname = $1
    `, [runtimeRole]);
    expect(state).toEqual({
      enabled: true,
      forced: true,
      is_superuser: false,
      bypasses_rls: false,
      owns_table: true,
      has_policy: true,
    });
  });

  it('isolates A/B rows and rejects cross-tenant or context-free writes', async () => {
    if (!setup || !runtime) throw new Error('Isolated PostgreSQL runtime role was not initialized.');
    await setup.query(
      `INSERT INTO public.medalhas_garcons (id, tenant_id, funcionario_id, medalha_id)
       VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
      [randomUUID(), tenantA, randomUUID(), randomUUID(), randomUUID(), tenantB, randomUUID(), randomUUID()],
    );

    const rowsA = await withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.query('SELECT tenant_id FROM public.medalhas_garcons ORDER BY tenant_id'));
    const rowsB = await withTenantRlsTransaction(runtime, tenantB, (manager) =>
      manager.query('SELECT tenant_id FROM public.medalhas_garcons ORDER BY tenant_id'));
    expect(rowsA).toEqual([{ tenant_id: tenantA }]);
    expect(rowsB).toEqual([{ tenant_id: tenantB }]);

    await expect(withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.query(
        `INSERT INTO public.medalhas_garcons (id, tenant_id, funcionario_id, medalha_id)
         VALUES ($1, $2, $3, $4)`,
        [randomUUID(), tenantB, randomUUID(), randomUUID()],
      ),
    )).rejects.toThrow(/row-level security/i);

    const noContext = runtime.createQueryRunner();
    await noContext.connect();
    try {
      await noContext.startTransaction();
      await expect(noContext.query('SELECT id FROM public.medalhas_garcons')).resolves.toEqual([]);
      await expect(noContext.query(
        `INSERT INTO public.medalhas_garcons (id, tenant_id, funcionario_id, medalha_id)
         VALUES ($1, $2, $3, $4)`,
        [randomUUID(), tenantA, randomUUID(), randomUUID()],
      )).rejects.toThrow(/row-level security/i);
      await noContext.rollbackTransaction();
    } finally {
      if (noContext.isTransactionActive) await noContext.rollbackTransaction();
      await noContext.release();
    }
  });
});

