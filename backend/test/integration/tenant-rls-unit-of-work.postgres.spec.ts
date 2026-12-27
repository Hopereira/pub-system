import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import {
  createIsolatedPostgresRoleDataSource,
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';
import { withTenantRlsTransaction } from '../../src/common/tenant/tenant-rls-unit-of-work';

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('tenant RLS transaction unit (PostgreSQL)', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const tableName = `rls_context_${randomUUID().replace(/-/g, '')}`;
  const table = `public.${quoteIdentifier(tableName)}`;
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let runtimeRole = '';
  let runtimePassword = '';
  let runtimeRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op60_tenant_rls');
    setup = isolated.dataSource;
    runtimeRole = `op60_rls_${randomUUID().replace(/-/g, '')}`;
    runtimePassword = randomUUID().replace(/-/g, '');

    await setup.query(`CREATE TABLE ${table} (
      id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL,
      marker text NOT NULL
    )`);
    await setup.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await setup.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    await setup.query(`CREATE POLICY tenant_context_isolation ON ${table}
      USING (tenant_id::text = current_setting('app.current_tenant_id', true))
      WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))`);

    await setup.query(`CREATE ROLE ${quoteIdentifier(runtimeRole)} LOGIN PASSWORD '${runtimePassword}'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
    runtimeRoleCreated = true;
    await setup.query(
      `GRANT CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} TO ${quoteIdentifier(runtimeRole)}`,
    );
    await setup.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`GRANT SELECT, INSERT ON TABLE ${table} TO ${quoteIdentifier(runtimeRole)}`);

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

  it('isolates tenant A and B on the bound transaction manager', async () => {
    if (!runtime) throw new Error('Isolated PostgreSQL runtime role was not initialized.');

    await withTenantRlsTransaction(runtime, tenantA, async (manager) => {
      await manager.query(`INSERT INTO ${table} (id, tenant_id, marker) VALUES ($1, $2, $3)`, [randomUUID(), tenantA, 'A']);
    });
    await withTenantRlsTransaction(runtime, tenantB, async (manager) => {
      await manager.query(`INSERT INTO ${table} (id, tenant_id, marker) VALUES ($1, $2, $3)`, [randomUUID(), tenantB, 'B']);
    });

    const rowsA = await withTenantRlsTransaction(runtime, tenantA, async (manager) =>
      manager.query(`SELECT marker FROM ${table} ORDER BY marker`));
    const rowsB = await withTenantRlsTransaction(runtime, tenantB, async (manager) =>
      manager.query(`SELECT marker FROM ${table} ORDER BY marker`));
    expect(rowsA).toEqual([{ marker: 'A' }]);
    expect(rowsB).toEqual([{ marker: 'B' }]);
  });

  it('hides rows and rejects writes when transaction context is absent', async () => {
    if (!runtime) throw new Error('Isolated PostgreSQL runtime role was not initialized.');
    const queryRunner = runtime.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.startTransaction();
      await expect(queryRunner.query(`SELECT marker FROM ${table}`)).resolves.toEqual([]);
      await expect(queryRunner.query(
        `INSERT INTO ${table} (id, tenant_id, marker) VALUES ($1, $2, $3)`,
        [randomUUID(), tenantA, 'missing-context'],
      )).rejects.toThrow();
      await queryRunner.rollbackTransaction();
    } finally {
      await queryRunner.release();
    }
  });
});
