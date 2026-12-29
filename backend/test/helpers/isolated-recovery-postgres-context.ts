import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import {
  createPostgresIntegrationDataSourceOptions,
  PostgresIntegrationContext,
} from './postgres-integration-context';

type TestEnvironment = Partial<Pick<NodeJS.ProcessEnv,
  'NODE_ENV' | 'DB_HOST' | 'DB_PORT' | 'DB_USER' | 'DB_PASSWORD' | 'DB_DATABASE' | 'DATABASE_URL'>>;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const TEST_DATABASE_SUFFIX = '_test';

export function assertSafeRecoveryDatabaseEnvironment(environment: TestEnvironment): void {
  if (environment.NODE_ENV !== 'test'
    || !environment.DB_HOST
    || !LOOPBACK_HOSTS.has(environment.DB_HOST.trim().toLowerCase())
    || !environment.DB_DATABASE?.endsWith(TEST_DATABASE_SUFFIX)
    || !environment.DB_USER?.trim()
    || environment.DB_PASSWORD === undefined
    || Boolean(environment.DATABASE_URL)) {
    throw new Error('Refusing recovery PostgreSQL proof without a loopback *_test target and explicit DB_* settings.');
  }

  const port = Number.parseInt(environment.DB_PORT ?? '5432', 10);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('Refusing recovery PostgreSQL proof with an invalid test port.');
  }
}

export function makeRecoveryTestDatabaseName(uuid: string = randomUUID()): string {
  const token = uuid.replaceAll('-', '').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid synthetic recovery database token.');
  return `pubsystem_restore_${token}${TEST_DATABASE_SUFFIX}`;
}

export function makeRecoveryTestApplicationRole(uuid: string = randomUUID()): string {
  const token = uuid.replaceAll('-', '').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid synthetic recovery role token.');
  return `op44_restore_app_${token}`;
}

export function assertConfiguredMigrationHistory(
  configured: ReadonlyArray<{ name?: string; constructor?: { name: string } }>,
  applied: ReadonlyArray<{ id: number | string; timestamp: number | string; name: string }>,
): void {
  const expected = configured.map(({ name, constructor }) => {
    const migrationName = name || constructor?.name;
    const timestampText = migrationName?.match(/(\d{13})$/)?.[1];
    if (!timestampText) throw new Error('Configured recovery migration lacks a canonical timestamp.');
    return { name: migrationName!, timestamp: Number(timestampText) };
  }).sort((left, right) => left.timestamp - right.timestamp || left.name.localeCompare(right.name));
  if (expected.length === 0 || applied.length !== expected.length) {
    throw new Error('Synthetic recovery database migration history is incomplete.');
  }

  const ids = new Set<number>();
  for (let index = 0; index < applied.length; index++) {
    const actual = applied[index];
    const expectedMigration = expected[index];
    const id = Number(actual.id);
    const timestamp = Number(actual.timestamp);
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)
      || timestamp !== expectedMigration.timestamp || actual.name !== expectedMigration.name) {
      throw new Error('Synthetic recovery database migration history is not canonical.');
    }
    ids.add(id);
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function recoveryMigrationsGlobs(): string[] {
  return [
    join(__dirname, '../../src/database/migrations/1795130000000-CreateTenantRecoveryMaintenance.{ts,js}'),
    join(__dirname, '../../src/database/migrations/1795140000000-CreateTenantRecoveryPoints.{ts,js}'),
    join(__dirname, '../../src/database/migrations/1799000000000-AddTenantRecoveryWriteFence.{ts,js}'),
  ];
}

/**
 * Runs the recovery integration proof in a unique empty database. The base DB
 * is used only as a local control connection for CREATE/DROP DATABASE and role
 * administration; all schema writes happen in the generated *_test database.
 */
export async function createIsolatedRecoveryPostgresContext(): Promise<PostgresIntegrationContext & { databaseName: string }> {
  const environment = process.env as TestEnvironment;
  assertSafeRecoveryDatabaseEnvironment(environment);
  const baseDatabase = environment.DB_DATABASE!;
  const databaseName = makeRecoveryTestDatabaseName();
  const applicationRole = makeRecoveryTestApplicationRole();
  const applicationPassword = randomUUID().replaceAll('-', '');
  const baseOptions = createPostgresIntegrationDataSourceOptions(environment);
  const admin = new DataSource({ ...baseOptions, migrations: [] });
  let roleCreated = false;
  let databaseCreated = false;
  let databaseOwnershipVerified = false;
  let migrationSource: DataSource | undefined;
  let dataSourceA: DataSource | undefined;
  let dataSourceB: DataSource | undefined;
  const priorApplicationRole = process.env.TENANT_RECOVERY_APP_ROLE;
  let applicationRoleEnvironmentSet = false;

  const dropCreatedResources = async (): Promise<void> => {
    if (admin.isInitialized && databaseCreated && databaseOwnershipVerified) {
      const databases = await admin.query(
        'SELECT datname, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1',
        [databaseName],
      ) as Array<{ datname: string; owner: string }>;
      if (databases.length === 1 && databases[0].datname === databaseName && databases[0].owner === environment.DB_USER) {
        await admin.query(`DROP DATABASE ${quoteIdentifier(databaseName)} WITH (FORCE)`);
      }
    }
    if (admin.isInitialized && roleCreated) {
      const roles = await admin.query(
        'SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
        [applicationRole],
      ) as Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>;
      if (roles.length === 1 && roles[0].rolname === applicationRole && !roles[0].rolsuper && !roles[0].rolbypassrls) {
        await admin.query(`DROP ROLE ${quoteIdentifier(applicationRole)}`);
      }
    }
  };

  try {
    await admin.initialize();
    const baseIdentity = await admin.query(
      'SELECT current_database() AS database, current_user AS role, current_setting(\'server_version_num\') AS version',
    ) as Array<{ database: string; role: string; version: string }>;
    if (baseIdentity.length !== 1 || baseIdentity[0].database !== baseDatabase || baseIdentity[0].role !== environment.DB_USER) {
      throw new Error('Recovery PostgreSQL base identity did not match the guarded synthetic test target.');
    }

    await admin.query(`CREATE ROLE ${quoteIdentifier(applicationRole)} LOGIN PASSWORD '${applicationPassword}' NOSUPERUSER NOBYPASSRLS`);
    roleCreated = true;
    await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)} OWNER ${quoteIdentifier(environment.DB_USER!)}`);
    databaseCreated = true;
    const ownerRows = await admin.query(
      'SELECT datname, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1',
      [databaseName],
    ) as Array<{ datname: string; owner: string }>;
    if (ownerRows.length !== 1 || ownerRows[0].datname !== databaseName || ownerRows[0].owner !== environment.DB_USER) {
      throw new Error('Synthetic recovery database ownership did not match the guarded test role.');
    }
    databaseOwnershipVerified = true;

    const targetOptions = {
      ...createPostgresIntegrationDataSourceOptions({ ...environment, DB_DATABASE: databaseName }),
      // Reuse the integration harness's concrete entity list. The path glob
      // resolved differently in CI's Jest runtime and omitted Tenant, so the
      // first real recovery migration saw no `tenants` baseline table.
      entities: baseOptions.entities,
      migrations: recoveryMigrationsGlobs(),
      extra: { max: 4 },
    };
    const schemaSource = new DataSource({ ...targetOptions, migrations: [], synchronize: true });
    await schemaSource.initialize();
    const schemaIdentity = await schemaSource.query(
      'SELECT current_database() AS database, current_user AS role, current_setting(\'server_version_num\') AS version',
    ) as Array<{ database: string; role: string; version: string }>;
    if (schemaIdentity.length !== 1 || schemaIdentity[0].database !== databaseName || schemaIdentity[0].role !== environment.DB_USER) {
      throw new Error('Recovery schema-sync identity did not match the generated disposable database.');
    }
    const recoveryTablesBeforeMigration = await schemaSource.query(
      `SELECT to_regclass('public.tenant_recovery_maintenance') AS maintenance,
              to_regclass('public.tenant_recovery_points') AS points`,
    ) as Array<{ maintenance: string | null; points: string | null }>;
    if (recoveryTablesBeforeMigration[0]?.maintenance || recoveryTablesBeforeMigration[0]?.points) {
      throw new Error('Recovery tables must be created by their real migrations, not schema synchronization.');
    }
    await schemaSource.destroy();

    migrationSource = new DataSource(targetOptions);
    await migrationSource.initialize();
    const targetIdentity = await migrationSource.query(
      'SELECT current_database() AS database, current_user AS role, current_setting(\'server_version_num\') AS version',
    ) as Array<{ database: string; role: string; version: string }>;
    if (targetIdentity.length !== 1 || targetIdentity[0].database !== databaseName || targetIdentity[0].role !== environment.DB_USER) {
      throw new Error('Recovery PostgreSQL target identity did not match the generated disposable database.');
    }
    const version = Number(targetIdentity[0].version);
    if (!Number.isSafeInteger(version) || Math.floor(version / 10000) !== 17) {
      throw new Error('Recovery PostgreSQL proof requires the synthetic PostgreSQL 17 service.');
    }
    await migrationSource.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await migrationSource.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

    process.env.TENANT_RECOVERY_APP_ROLE = applicationRole;
    applicationRoleEnvironmentSet = true;
    try {
      await migrationSource.runMigrations({ transaction: 'all' });
    } finally {
      // Keep the synthetic role selected while runtime admission pools are alive.
    }

    const history = await migrationSource.query(
      'SELECT id, timestamp, name FROM public."migrations" ORDER BY id',
    ) as Array<{ id: number | string; timestamp: number | string; name: string }>;
    assertConfiguredMigrationHistory(migrationSource.migrations, history);
    await admin.query(`GRANT CONNECT ON DATABASE ${quoteIdentifier(databaseName)} TO ${quoteIdentifier(applicationRole)}`);
    await migrationSource.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(applicationRole)}`);
    await migrationSource.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO ${quoteIdentifier(applicationRole)}`);
    await migrationSource.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO ${quoteIdentifier(applicationRole)}`);

    const runtimeOptions = { ...targetOptions, username: applicationRole, password: applicationPassword };
    dataSourceA = new DataSource(runtimeOptions);
    dataSourceB = new DataSource(runtimeOptions);
    await Promise.all([dataSourceA.initialize(), dataSourceB.initialize()]);
    const runtimeIdentity = await dataSourceA.query(
      'SELECT current_database() AS database, current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    ) as Array<{ database: string; role: string; rolsuper: boolean; rolbypassrls: boolean }>;
    if (runtimeIdentity.length !== 1 || runtimeIdentity[0].database !== databaseName
      || runtimeIdentity[0].role !== applicationRole || runtimeIdentity[0].rolsuper || runtimeIdentity[0].rolbypassrls) {
      throw new Error('Recovery runtime identity was not a restricted role in the generated disposable database.');
    }
    const observer = migrationSource;

    return {
      databaseName,
      dataSourceA,
      dataSourceB,
      observer,
      async cleanup(): Promise<void> {
        await Promise.all([dataSourceA!.destroy(), dataSourceB!.destroy(), observer.destroy()]);
        await dropCreatedResources();
        await admin.destroy();
        if (applicationRoleEnvironmentSet) {
          if (priorApplicationRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
          else process.env.TENANT_RECOVERY_APP_ROLE = priorApplicationRole;
          applicationRoleEnvironmentSet = false;
        }
      },
    };
  } catch (error) {
    for (const dataSource of [dataSourceA, dataSourceB, migrationSource]) {
      if (dataSource?.isInitialized) await dataSource.destroy().catch(() => undefined);
    }
    if (admin.isInitialized) {
      await dropCreatedResources().catch(() => undefined);
      await admin.destroy().catch(() => undefined);
    }
    if (applicationRoleEnvironmentSet) {
      if (priorApplicationRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
      else process.env.TENANT_RECOVERY_APP_ROLE = priorApplicationRole;
    }
    throw error;
  }
}
