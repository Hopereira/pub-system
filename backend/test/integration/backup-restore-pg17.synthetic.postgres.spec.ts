import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Client } from 'pg';
import { DataSource, In } from 'typeorm';
import {
  Tenant,
  TenantPlano,
  TenantStatus,
} from '../../src/common/tenant/entities/tenant.entity';
import { Cliente } from '../../src/modulos/cliente/entities/cliente.entity';
import { BackupRecord } from '../../src/modulos/backup-monitor/entities/backup-record.entity';
import { BackupValidationEvent } from '../../src/modulos/backup-monitor/entities/backup-validation-event.entity';
import {
  BackupRestoreTestService,
  BackupRestoreTestStatus,
} from '../../src/modulos/backup-monitor/backup-restore-test.service';
import { createPostgresIntegrationDataSourceOptions } from '../helpers/postgres-integration-context';
import {
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

function execFileAsync(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { env, timeout: 120_000, maxBuffer: 1024 * 1024 },
      (error) => {
        if (error) reject(error);
        else resolve();
      },
    );
  });
}

function urlForDatabase(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

describe('synthetic PostgreSQL 17 backup restore', () => {
  jest.setTimeout(180_000);

  let isolated: IsolatedPostgresTestDatabase | undefined;
  let source: DataSource | undefined;
  let backupDir: string;
  let record: BackupRecord | undefined;
  let service: BackupRestoreTestService;
  const tenantIds: string[] = [];
  const customerIds: string[] = [];
  const sourceTableCounts: Record<string, number> = {};
  const restoreDbUrl = process.env.BACKUP_RESTORE_TEST_DATABASE_URL ?? '';
  const originalEnvironment: Record<string, string | undefined> = {};

  beforeAll(async () => {
    if (!restoreDbUrl) return;

    for (const key of [
      'DB_DATABASE',
      'BACKUP_DIR',
      'BACKUP_RESTORE_TEST_ENABLED',
      'BACKUP_RESTORE_TEST_DATABASE_URL',
      'BACKUP_RESTORE_TEST_TIMEOUT_SECONDS',
      'BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB',
    ])
      originalEnvironment[key] = process.env[key];

    isolated = await createIsolatedPostgresTestDatabase('op60_restore');
    await isolated.dataSource.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await isolated.dataSource.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');
    process.env.DB_DATABASE = isolated.databaseName;
    const sourceOptions = createPostgresIntegrationDataSourceOptions(process.env);
    source = new DataSource({ ...sourceOptions, synchronize: true });
    await source.initialize();
    await source.query(
      'CREATE TABLE IF NOT EXISTS migrations (id SERIAL PRIMARY KEY, timestamp BIGINT NOT NULL, name VARCHAR NOT NULL)',
    );
    backupDir = mkdtempSync(
      path.join(process.env.RUNNER_TEMP ?? tmpdir(), 'pubsystem-pg17-restore-'),
    );

    const server = await source.query(
      'SELECT current_setting($1)::text AS version',
      ['server_version'],
    );
    expect(Number.parseInt(String(server[0].version).split('.')[0], 10)).toBe(
      17,
    );

    const unique = randomUUID().replaceAll('-', '').slice(0, 12);
    const tenants = await Promise.all(
      ['a', 'b'].map((suffix) =>
        source!.getRepository(Tenant).save({
          nome: `Synthetic restore tenant ${suffix} ${unique}`,
          slug: `synthetic-restore-${suffix}-${unique}`,
          status: TenantStatus.ATIVO,
          plano: TenantPlano.FREE,
        }),
      ),
    );
    tenantIds.push(...tenants.map((tenant) => tenant.id));

    const customers = await Promise.all(
      tenants.map((tenant, index) =>
        source!.getRepository(Cliente).save({
          tenantId: tenant.id,
          cpf: `${index + 1}${unique.slice(0, 10)}`,
          nome: `Synthetic customer ${index + 1} ${unique}`,
        } as Cliente),
      ),
    );
    customerIds.push(...customers.map((customer) => customer.id));

    for (const table of ['migrations', 'tenants', 'plans']) {
      const rows = await source.query(
        `SELECT COUNT(*)::int AS count FROM "${table}"`,
      );
      sourceTableCounts[table] = Number(rows[0].count);
    }

    const fileName = `synthetic-pg17-${randomUUID()}.dump`;
    const filePath = path.join(backupDir, fileName);
    await execFileAsync(
      'pg_dump',
      [
        '--format=custom',
        '--no-owner',
        '--no-privileges',
        '--host',
        process.env.DB_HOST ?? 'localhost',
        '--port',
        process.env.DB_PORT ?? '5432',
        '--username',
        process.env.DB_USER ?? 'postgres',
        '--dbname',
        process.env.DB_DATABASE ?? '',
        '--file',
        filePath,
      ],
      {
        ...process.env,
        PGPASSWORD: process.env.DB_PASSWORD ?? '',
      },
    );
    const checksum = createHash('sha256')
      .update(readFileSync(filePath))
      .digest('hex');

    record = await source.getRepository(BackupRecord).save({
      fileName,
      filePath,
      relativePath: fileName,
      fileSizeBytes: statSync(filePath).size,
      extension: '.dump',
      backupType: 'database',
      backupRunId: randomUUID(),
      origin: 'automatic',
      status: 'ok',
      detectedAt: new Date(),
      lastModifiedAt: new Date(),
      checksumSha256: checksum,
      isEmpty: false,
      isRecent: true,
      isReadable: true,
      existsPhysically: true,
      isProtected: false,
      integrityStatus: 'valid',
      restoreTestStatus: 'not_tested',
      metadata: { synthetic: true, pgMajor: 17 },
    });

    process.env.BACKUP_DIR = backupDir;
    process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
    process.env.BACKUP_RESTORE_TEST_DATABASE_URL = restoreDbUrl;
    process.env.BACKUP_RESTORE_TEST_TIMEOUT_SECONDS = '120';
    process.env.BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB = '512';
    service = new BackupRestoreTestService(
      source.getRepository(BackupRecord),
      source.getRepository(BackupValidationEvent),
    );
  });

  afterAll(async () => {
    try {
      if (record && source)
        await source
          .getRepository(BackupRecord)
          .delete({ id: record.id });
      if (tenantIds.length > 0 && source) {
        await source
          .getRepository(Cliente)
          .delete({ id: In(customerIds) });
        await source
          .getRepository(Tenant)
          .delete({ id: In(tenantIds) });
      }
    } finally {
      for (const [key, value] of Object.entries(originalEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      if (source?.isInitialized) await source.destroy();
      await isolated?.cleanup();
      if (backupDir) rmSync(backupDir, { recursive: true, force: true });
    }
  });

  const restoreTest = restoreDbUrl ? it : it.skip;
  const restoreTestName =
    'restores two synthetic tenants, checks essential table counts, records duration, and drops the temporary database';
  restoreTest(restoreTestName, async () => {
    expect(restoreDbUrl).toBeTruthy();
    if (!source) throw new Error('Synthetic restore source database was not initialized.');
    const before = await source.query(
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_test_%' ORDER BY datname",
    );

    const internals = service as unknown as {
      runSanityQueries(
        restoreUrl: string,
        database: string,
      ): Promise<Record<string, number>>;
    };
    const runSanityQueries = internals.runSanityQueries.bind(service);
    internals.runSanityQueries = async (url, database) => {
      const client = new Client({
        connectionString: urlForDatabase(url, database),
      });
      await client.connect();
      try {
        const restoredTenants = await client.query(
          'SELECT id, nome FROM tenants WHERE id = ANY($1::uuid[]) ORDER BY id',
          [tenantIds],
        );
        expect(restoredTenants.rows.map((row) => row.id)).toEqual(
          [...tenantIds].sort(),
        );

        const restoredCustomers = await client.query(
          'SELECT id, tenant_id, cpf, nome FROM clientes WHERE id = ANY($1::uuid[]) ORDER BY tenant_id',
          [customerIds],
        );
        expect(restoredCustomers.rows).toHaveLength(2);
        expect(
          new Set(restoredCustomers.rows.map((row) => row.tenant_id)),
        ).toEqual(new Set(tenantIds));
        expect(
          restoredCustomers.rows.every(
            (row) => row.cpf && row.nome.startsWith('Synthetic customer '),
          ),
        ).toBe(true);
      } finally {
        await client.end();
      }
      return runSanityQueries(url, database);
    };

    const result = await service.runRestoreTest('manual');
    expect(result).toMatchObject({
      status: BackupRestoreTestStatus.PASSED,
      backupFileName: record!.fileName,
      safeErrorMessage: null,
    });
    expect(result.durationMs).toEqual(expect.any(Number));
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.sanityCounts).toEqual(sourceTableCounts);

    const persisted = await source
      .getRepository(BackupRecord)
      .findOneByOrFail({ id: record!.id });
    expect(persisted.restoreTestStatus).toBe(BackupRestoreTestStatus.PASSED);
    expect(persisted.lastRestoreTestAt).toBeInstanceOf(Date);
    const events = await source
      .getRepository(BackupValidationEvent)
      .findBy({ backupRecordId: record!.id });
    expect(events.map((event) => event.eventType)).toContain(
      'restore_test_passed',
    );

    const after = await source.query(
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_test_%' ORDER BY datname",
    );
    expect(after).toEqual(before);
  });
});
