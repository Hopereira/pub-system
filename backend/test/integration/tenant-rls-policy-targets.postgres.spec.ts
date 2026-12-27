import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import {
  ENABLE_RLS_TENANT_TABLES,
  EnableRowLevelSecurity1745520000000,
} from '../../src/database/migrations/1745520000000-EnableRowLevelSecurity';
import {
  createIsolatedPostgresRoleDataSource,
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('EnableRowLevelSecurity policy targets (PostgreSQL)', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const rowIds = new Map<string, { a: string; b: string }>();
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let runtimeRole = '';
  let runtimePassword = '';
  let runtimeRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op49_tenant_rls');
    setup = isolated.dataSource;
    runtimeRole = `op49_rls_${randomUUID().replace(/-/g, '')}`;
    runtimePassword = randomUUID().replace(/-/g, '');

    for (const table of ENABLE_RLS_TENANT_TABLES) {
      await setup.query(`CREATE TABLE public.${quoteIdentifier(table)} (id uuid PRIMARY KEY, tenant_id uuid)`);
      const a = randomUUID();
      const b = randomUUID();
      rowIds.set(table, { a, b });
      await setup.query(
        `INSERT INTO public.${quoteIdentifier(table)} (id, tenant_id) VALUES ($1, $2), ($3, $4)`,
        [a, tenantA, b, tenantB],
      );
    }

    const migrationRunner = setup.createQueryRunner();
    await migrationRunner.connect();
    try {
      await migrationRunner.startTransaction();
      await new EnableRowLevelSecurity1745520000000().up(migrationRunner);
      await migrationRunner.commitTransaction();
    } finally {
      if (migrationRunner.isTransactionActive) await migrationRunner.rollbackTransaction();
      await migrationRunner.release();
    }

    await setup.query(`CREATE ROLE ${quoteIdentifier(runtimeRole)} LOGIN PASSWORD '${runtimePassword}'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
    runtimeRoleCreated = true;
    await setup.query(
      `GRANT CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} TO ${quoteIdentifier(runtimeRole)}`,
    );
    await setup.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(runtimeRole)}`);
    for (const table of ENABLE_RLS_TENANT_TABLES) {
      await setup.query(
        `GRANT SELECT, INSERT ON TABLE public.${quoteIdentifier(table)} TO ${quoteIdentifier(runtimeRole)}`,
      );
    }
    runtime = createIsolatedPostgresRoleDataSource(isolated.databaseName, runtimeRole, runtimePassword);
    await runtime.initialize();
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (setup?.isInitialized && isolated && runtimeRoleCreated) {
      await setup.query(`DROP OWNED BY ${quoteIdentifier(runtimeRole)}`);
      await setup.query(
        `REVOKE CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} FROM ${quoteIdentifier(runtimeRole)}`,
      );
      await setup.query(`DROP ROLE ${quoteIdentifier(runtimeRole)}`);
    }
    await isolated?.cleanup();
  });

  it('creates the real migration policy on every target without forcing owner RLS', async () => {
    if (!setup) throw new Error('Isolated PostgreSQL fixture was not initialized.');
    const states = await setup.query(`
      SELECT c.relname AS table_name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
                      AND p.polname = 'tenant_isolation_policy') AS has_policy
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
    `, [[...ENABLE_RLS_TENANT_TABLES]]);
    expect(states.map((row: { table_name: string }) => row.table_name).sort())
      .toEqual([...ENABLE_RLS_TENANT_TABLES].sort());
    expect(states.every((row: { enabled: boolean; forced: boolean; has_policy: boolean }) =>
      row.enabled && !row.forced && row.has_policy)).toBe(true);
    const [policy] = await setup.query(`
      SELECT pg_get_expr(p.polqual, p.polrelid) AS using_expression,
             pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
        FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relname = $1 AND p.polname = 'tenant_isolation_policy'
    `, [ENABLE_RLS_TENANT_TABLES[0]]);
    for (const expression of [policy.using_expression, policy.check_expression]) {
      expect(expression).toMatch(/current_setting/);
      expect(expression).toMatch(/app\.current_tenant_id/);
      expect(expression).toMatch(/IS NULL/i);
      expect(expression).toMatch(/= ''/);
      expect(expression).toMatch(/tenant_id IS NULL/i);
    }
  });

  it('filters A/B reads and rejects cross-tenant inserts on every target as NOBYPASSRLS non-owner', async () => {
    if (!setup || !runtime) throw new Error('Isolated PostgreSQL runtime role was not initialized.');
    const [role] = await setup.query(`
      SELECT r.rolsuper AS is_superuser, r.rolbypassrls AS bypasses_rls,
             pg_get_userbyid(c.relowner) = r.rolname AS owns_table
        FROM pg_roles r JOIN pg_class c ON c.relname = $2
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       WHERE r.rolname = $1 LIMIT 1
    `, [runtimeRole, ENABLE_RLS_TENANT_TABLES[0]]);
    expect(role).toEqual({ is_superuser: false, bypasses_rls: false, owns_table: false });

    const runner: QueryRunner = runtime.createQueryRunner();
    await runner.connect();
    try {
      for (const table of ENABLE_RLS_TENANT_TABLES) {
        const ids = rowIds.get(table);
        if (!ids) throw new Error(`Missing rows for RLS target ${table}.`);
        for (const [tenantId, expectedId, otherTenant] of [
          [tenantA, ids.a, tenantB],
          [tenantB, ids.b, tenantA],
        ] as const) {
          await runner.startTransaction();
          try {
            await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
            const visible = await runner.query(
              `SELECT id FROM public.${quoteIdentifier(table)} WHERE id = ANY($1::uuid[])`,
              [[ids.a, ids.b]],
            );
            expect(visible.map((row: { id: string }) => row.id)).toEqual([expectedId]);
            await expect(runner.query(
              `INSERT INTO public.${quoteIdentifier(table)} (id, tenant_id) VALUES ($1, $2)`,
              [randomUUID(), otherTenant],
            )).rejects.toThrow(/row-level security/i);
          } finally {
            if (runner.isTransactionActive) await runner.rollbackTransaction();
          }
        }
      }
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
