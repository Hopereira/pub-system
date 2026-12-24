import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { revokeRuntimeMigrationHistoryPrivileges } from '../../src/database/runtime-role-privileges';
import {
  createIsolatedPostgresRoleDataSource,
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

type RoleState = {
  is_superuser: boolean;
  bypasses_rls: boolean;
  can_read_history: boolean;
  can_use_history_sequence: boolean;
};

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('runtime migration-history privileges (PostgreSQL)', () => {
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let migrator: DataSource | undefined;
  let runtimeRole = '';
  let migrationRole = '';
  let runtimePassword = '';
  let migrationPassword = '';
  let runtimeRoleCreated = false;
  let migrationRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op49_runtime_acl');
    setup = isolated.dataSource;
    runtimeRole = `op49_rt_${randomUUID().replace(/-/g, '')}`;
    migrationRole = `op49_mt_${randomUUID().replace(/-/g, '')}`;
    runtimePassword = randomUUID().replace(/-/g, '');
    migrationPassword = randomUUID().replace(/-/g, '');

    await setup.query(`
      CREATE ROLE ${quoteIdentifier(migrationRole)} LOGIN PASSWORD '${migrationPassword}'
        NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT
    `);
    migrationRoleCreated = true;
    await setup.query(`
      CREATE ROLE ${quoteIdentifier(runtimeRole)} LOGIN PASSWORD '${runtimePassword}'
        NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT
    `);
    runtimeRoleCreated = true;
    await setup.query(
      `GRANT CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} TO ${quoteIdentifier(runtimeRole)}`,
    );
    await setup.query(
      `GRANT CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} TO ${quoteIdentifier(migrationRole)}`,
    );
    await setup.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(migrationRole)}`);
    await setup.query('CREATE SEQUENCE public.migrations_id_seq');
    await setup.query(`
      CREATE TABLE public.migrations (
        id integer NOT NULL DEFAULT nextval('public.migrations_id_seq'),
        timestamp bigint NOT NULL,
        name varchar NOT NULL
      )
    `);
    await setup.query('ALTER SEQUENCE public.migrations_id_seq OWNED BY public.migrations.id');
    await setup.query(
      'INSERT INTO public.migrations (timestamp, name) VALUES (1700000000000, $1)',
      ['SyntheticRecordedMigration1700000000000'],
    );
    await setup.query(`GRANT ALL ON TABLE public.migrations TO ${quoteIdentifier(migrationRole)}`);
    await setup.query(`GRANT ALL ON SEQUENCE public.migrations_id_seq TO ${quoteIdentifier(migrationRole)}`);
    await setup.query(`GRANT SELECT ON TABLE public.migrations TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`GRANT USAGE, SELECT ON SEQUENCE public.migrations_id_seq TO ${quoteIdentifier(runtimeRole)}`);
    const [initialRuntimeAccess] = await setup.query(`
      SELECT has_table_privilege($1, 'public.migrations', 'SELECT') AS can_read_history,
             has_sequence_privilege($1, 'public.migrations_id_seq', 'USAGE') AS can_use_history_sequence
    `, [runtimeRole]);
    expect(initialRuntimeAccess).toEqual({ can_read_history: true, can_use_history_sequence: true });

    await revokeRuntimeMigrationHistoryPrivileges(setup, runtimeRole, {
      required: true,
      migrationRole,
    });

    runtime = createIsolatedPostgresRoleDataSource(
      isolated.databaseName,
      runtimeRole,
      runtimePassword,
    );
    await runtime.initialize();
    migrator = createIsolatedPostgresRoleDataSource(
      isolated.databaseName,
      migrationRole,
      migrationPassword,
    );
    await migrator.initialize();
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (migrator?.isInitialized) await migrator.destroy();
    if (setup?.isInitialized && isolated) {
      for (const [role, created] of [
        [runtimeRole, runtimeRoleCreated],
        [migrationRole, migrationRoleCreated],
      ] as const) {
        if (!created) continue;
        await setup.query(`DROP OWNED BY ${quoteIdentifier(role)}`);
        await setup.query(
          `REVOKE CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} FROM ${quoteIdentifier(role)}`,
        );
        await setup.query(`DROP ROLE ${quoteIdentifier(role)}`);
      }
    }
    await isolated?.cleanup();
  });

  it('removes effective runtime access while preserving a distinct non-bypass migrator', async () => {
    if (!isolated || !setup || !runtime || !migrator) {
      throw new Error('Isolated PostgreSQL role fixture was not initialized.');
    }
    const [state] = await setup.query(`
      SELECT runtime.rolsuper AS is_superuser,
             runtime.rolbypassrls AS bypasses_rls,
             has_table_privilege($1, 'public.migrations', 'SELECT') AS can_read_history,
             has_sequence_privilege($1, 'public.migrations_id_seq', 'USAGE') AS can_use_history_sequence
        FROM pg_roles runtime
       WHERE runtime.rolname = $1
    `, [runtimeRole]) as RoleState[];
    const [migrationAccess] = await setup.query(`
      SELECT has_table_privilege($1, 'public.migrations', 'SELECT') AS can_read_history,
             has_sequence_privilege($1, 'public.migrations_id_seq', 'USAGE') AS can_use_history_sequence
    `, [migrationRole]);

    expect(state).toEqual({
      is_superuser: false,
      bypasses_rls: false,
      can_read_history: false,
      can_use_history_sequence: false,
    });
    expect(migrationAccess).toEqual({
      can_read_history: true,
      can_use_history_sequence: true,
    });
    await expect(migrator.query('SELECT * FROM public.migrations')).resolves.toHaveLength(1);
    await expect(migrator.query("SELECT nextval('public.migrations_id_seq')")).resolves.toHaveLength(1);
    await expect(runtime.query('SELECT * FROM public.migrations')).rejects.toThrow(/permission denied/i);
    await expect(runtime.query("SELECT nextval('public.migrations_id_seq')")).rejects.toThrow(/permission denied/i);
  });
});
