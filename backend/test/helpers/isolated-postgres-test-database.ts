import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { assertSafeTestDatabase } from './assert-safe-test-database';

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function optionsForDatabase(database: string): ConstructorParameters<typeof DataSource>[0] {
  assertSafeTestDatabase({
    nodeEnv: process.env.NODE_ENV,
    host: process.env.DB_HOST,
    database,
    databaseUrl: process.env.DATABASE_URL,
  });
  return {
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database,
    ssl: false,
    synchronize: false,
    logging: false,
    extra: { max: 2 },
  };
}

export interface IsolatedPostgresTestDatabase {
  databaseName: string;
  dataSource: DataSource;
  cleanup(): Promise<void>;
}

/** Creates a uniquely named disposable database only from the guarded CI test DB. */
export async function createIsolatedPostgresTestDatabase(
  namePrefix: string,
): Promise<IsolatedPostgresTestDatabase> {
  const sourceDatabase = process.env.DB_DATABASE?.trim();
  if (!sourceDatabase || !/_test$/i.test(sourceDatabase)) {
    throw new Error('Isolated PostgreSQL proof requires DB_DATABASE to end in _test.');
  }
  if (!/^[a-z][a-z0-9_]{1,17}$/i.test(namePrefix)) {
    throw new Error('Isolated PostgreSQL proof received an invalid database name prefix.');
  }

  const admin = new DataSource(optionsForDatabase(sourceDatabase));
  let isolated: DataSource | undefined;
  let databaseCreated = false;
  const databaseName = `${namePrefix}_${randomUUID().replace(/-/g, '')}_test`;
  try {
    await admin.initialize();
    const [identity] = await admin.query(`
      SELECT r.rolsuper AS is_superuser
        FROM pg_roles r
       WHERE r.rolname = current_user
    `);
    if (!identity?.is_superuser) {
      throw new Error('Isolated PostgreSQL proof requires a superuser CI setup role.');
    }

    await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    databaseCreated = true;
    isolated = new DataSource(optionsForDatabase(databaseName));
    await isolated.initialize();

    let cleaned = false;
    return {
      databaseName,
      dataSource: isolated,
      async cleanup(): Promise<void> {
        if (cleaned) return;
        cleaned = true;
        if (isolated?.isInitialized) await isolated.destroy();
        if (databaseCreated) {
          await admin.query(`DROP DATABASE ${quoteIdentifier(databaseName)}`);
          databaseCreated = false;
        }
        if (admin.isInitialized) await admin.destroy();
      },
    };
  } catch (error) {
    if (isolated?.isInitialized) await isolated.destroy();
    if (databaseCreated && admin.isInitialized) {
      await admin.query(`DROP DATABASE ${quoteIdentifier(databaseName)}`);
    }
    if (admin.isInitialized) await admin.destroy();
    throw error;
  }
}

export function createIsolatedPostgresRoleDataSource(
  databaseName: string,
  username: string,
  password: string,
): DataSource {
  return new DataSource({
    ...optionsForDatabase(databaseName),
    username,
    password,
    extra: { max: 1 },
  });
}
