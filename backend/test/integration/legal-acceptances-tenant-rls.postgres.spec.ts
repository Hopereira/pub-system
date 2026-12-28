import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { withTenantRlsTransaction } from '../../src/common/tenant/tenant-rls-unit-of-work';
import { EnableLegalAcceptancesTenantRls1798500000000 } from '../../src/database/migrations/1798500000000-EnableLegalAcceptancesTenantRls';
import {
  createIsolatedPostgresRoleDataSource,
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

describe('legal_acceptances tenant RLS (PostgreSQL)', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let runtimeRole = '';
  let runtimePassword = '';
  let runtimeRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op68_legal_rls');
    setup = isolated.dataSource;
    runtimeRole = `op68_legal_rls_${randomUUID().replace(/-/g, '')}`;
    runtimePassword = randomUUID().replace(/-/g, '');

    await setup.query(`CREATE TABLE public.legal_acceptances (
      id uuid PRIMARY KEY,
      tenant_id uuid,
      user_id uuid NOT NULL,
      document_type text NOT NULL,
      document_version text NOT NULL
    )`);

    const migration = setup.createQueryRunner();
    await migration.connect();
    try {
      await migration.startTransaction();
      await new EnableLegalAcceptancesTenantRls1798500000000().up(migration);
      await migration.commitTransaction();
    } finally {
      if (migration.isTransactionActive) await migration.rollbackTransaction();
      await migration.release();
    }

    await setup.query(`CREATE ROLE "${runtimeRole}" LOGIN PASSWORD '${runtimePassword}'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
    runtimeRoleCreated = true;
    await setup.query(`GRANT CONNECT ON DATABASE "${isolated.databaseName}" TO "${runtimeRole}"`);
    await setup.query(`GRANT USAGE ON SCHEMA public TO "${runtimeRole}"`);
    await setup.query(`GRANT SELECT, INSERT ON public.legal_acceptances TO "${runtimeRole}"`);

    runtime = createIsolatedPostgresRoleDataSource(isolated.databaseName, runtimeRole, runtimePassword);
    await runtime.initialize();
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

  it('enables a non-forced tenant policy on the legal_acceptances table', async () => {
    if (!setup) throw new Error('Isolated PostgreSQL fixture was not initialized.');
    const [state] = await setup.query(`
      SELECT c.relrowsecurity AS enabled,
             c.relforcerowsecurity AS forced,
             EXISTS (
               SELECT 1 FROM pg_policy p
                WHERE p.polrelid = c.oid
                  AND p.polname = 'legal_acceptances_tenant_isolation'
             ) AS has_policy
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'legal_acceptances'
    `);
    expect(state).toEqual({ enabled: true, forced: false, has_policy: true });
  });

  it('isolates A/B reads and denies cross-tenant or context-free writes as NOBYPASSRLS', async () => {
    if (!setup || !runtime) throw new Error('Isolated PostgreSQL runtime role was not initialized.');
    await setup.query(
      `INSERT INTO public.legal_acceptances (id, tenant_id, user_id, document_type, document_version)
       VALUES ($1, $2, $3, 'TERMS_OF_USE', '1.0'), ($4, $5, $6, 'TERMS_OF_USE', '1.0')`,
      [randomUUID(), tenantA, randomUUID(), randomUUID(), tenantB, randomUUID()],
    );

    const rowsA = await withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.query('SELECT tenant_id FROM public.legal_acceptances ORDER BY tenant_id'));
    const rowsB = await withTenantRlsTransaction(runtime, tenantB, (manager) =>
      manager.query('SELECT tenant_id FROM public.legal_acceptances ORDER BY tenant_id'));
    expect(rowsA).toEqual([{ tenant_id: tenantA }]);
    expect(rowsB).toEqual([{ tenant_id: tenantB }]);

    await expect(withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.query(
        `INSERT INTO public.legal_acceptances (id, tenant_id, user_id, document_type, document_version)
         VALUES ($1, $2, $3, 'TERMS_OF_USE', '1.0')`,
        [randomUUID(), tenantB, randomUUID()],
      ),
    )).rejects.toThrow(/row-level security/i);

    const noContext = runtime.createQueryRunner();
    await noContext.connect();
    try {
      await noContext.startTransaction();
      await expect(noContext.query('SELECT id FROM public.legal_acceptances')).resolves.toEqual([]);
      await expect(noContext.query(
        `INSERT INTO public.legal_acceptances (id, tenant_id, user_id, document_type, document_version)
         VALUES ($1, $2, $3, 'TERMS_OF_USE', '1.0')`,
        [randomUUID(), tenantA, randomUUID()],
      )).rejects.toThrow(/row-level security/i);
      await noContext.rollbackTransaction();
    } finally {
      if (noContext.isTransactionActive) await noContext.rollbackTransaction();
      await noContext.release();
    }
  });
});
