import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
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

type PublicTableSnapshot = Record<
  string,
  { rowCount: number; sha256: string }
>;
type PublicSequenceSnapshot = Array<{
  name: string;
  lastValue: string | null;
  startValue: string;
  minimum: string;
  maximum: string;
  increment: string;
  cycles: boolean;
}>;

async function snapshotPublicTables(databaseUrl: string): Promise<PublicTableSnapshot> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const tables = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    );
    const snapshots: PublicTableSnapshot = {};
    for (const { tablename } of tables.rows) {
      const quotedTable = `"${tablename.replaceAll('"', '""')}"`;
      const result = await client.query<{ row_count: number; sha256: string }>(
        `SELECT COUNT(*)::int AS row_count,
                encode(
                  digest(
                    COALESCE(
                      jsonb_agg(to_jsonb(row_data) ORDER BY to_jsonb(row_data)::text),
                      '[]'::jsonb
                    )::text,
                    'sha256'
                  ),
                  'hex'
                ) AS sha256
           FROM public.${quotedTable} AS row_data`,
      );
      snapshots[tablename] = {
        rowCount: Number(result.rows[0].row_count),
        sha256: result.rows[0].sha256,
      };
    }
    return snapshots;
  } finally {
    await client.end();
  }
}

async function snapshotPublicSequences(
  databaseUrl: string,
): Promise<PublicSequenceSnapshot> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query(
      `SELECT sequencename AS name,
              last_value::text AS "lastValue",
              start_value::text AS "startValue",
              min_value::text AS minimum,
              max_value::text AS maximum,
              increment_by::text AS increment,
              cycle AS cycles
         FROM pg_sequences
        WHERE schemaname = 'public'
        ORDER BY sequencename`,
    );
    return result.rows;
  } finally {
    await client.end();
  }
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
  let sourceTableSnapshot: PublicTableSnapshot = {};
  let sourceSequenceSnapshot: PublicSequenceSnapshot = [];
  let checkpointMarkerId = '';
  let postBackupMarkerId = '';
  let checkpointAt = new Date(0);
  let simulatedIncidentAt = new Date(0);
  const syntheticMetricsPath = path.join(
    process.env.RUNNER_TEMP ?? tmpdir(),
    'op63-pg17-restore-measurements.json',
  );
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

    await source.query(
      'CREATE TABLE op63_restore_checkpoint (id uuid PRIMARY KEY, occurred_at timestamptz NOT NULL, label text NOT NULL)',
    );
    checkpointMarkerId = randomUUID();
    checkpointAt = new Date();
    await source.query(
      'INSERT INTO op63_restore_checkpoint (id, occurred_at, label) VALUES ($1, $2, $3)',
      [checkpointMarkerId, checkpointAt, 'pre-backup-checkpoint'],
    );

    sourceTableSnapshot = await snapshotPublicTables(
      urlForDatabase(restoreDbUrl, isolated.databaseName),
    );
    sourceSequenceSnapshot = await snapshotPublicSequences(
      urlForDatabase(restoreDbUrl, isolated.databaseName),
    );

    for (const table of ['migrations', 'tenants', 'plans']) {
      sourceTableCounts[table] = sourceTableSnapshot[table]?.rowCount ?? 0;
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
    simulatedIncidentAt = new Date();
    postBackupMarkerId = randomUUID();
    await source.query(
      'INSERT INTO op63_restore_checkpoint (id, occurred_at, label) VALUES ($1, $2, $3)',
      [postBackupMarkerId, simulatedIncidentAt, 'after-backup-before-simulated-incident'],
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
    'compares every public table, replays the restore idempotently, measures synthetic RPO/RTO, and drops temporary databases';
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

        const restoredMarkerRows = await client.query(
          'SELECT id, occurred_at, label FROM op63_restore_checkpoint ORDER BY id',
        );
        expect(restoredMarkerRows.rows.map((row) => row.id)).toEqual([
          checkpointMarkerId,
        ]);
        expect(
          restoredMarkerRows.rows.some((row) => row.id === postBackupMarkerId),
        ).toBe(false);
        expect(restoredMarkerRows.rows[0].label).toBe('pre-backup-checkpoint');
        const restoredTableSnapshot = await snapshotPublicTables(
          urlForDatabase(url, database),
        );
        expect(Object.keys(restoredTableSnapshot).sort()).toEqual(
          Object.keys(sourceTableSnapshot).sort(),
        );
        expect(restoredTableSnapshot).toEqual(sourceTableSnapshot);
        expect(
          await snapshotPublicSequences(urlForDatabase(url, database)),
        ).toEqual(sourceSequenceSnapshot);
        const foreignKeys = await client.query(
          `SELECT COUNT(*) FILTER (WHERE contype = 'f')::int AS total,
                  COUNT(*) FILTER (WHERE contype = 'f' AND NOT convalidated)::int AS unvalidated
             FROM pg_constraint
            WHERE connamespace = 'public'::regnamespace`,
        );
        expect(Number(foreignKeys.rows[0].total)).toBeGreaterThan(0);
        expect(Number(foreignKeys.rows[0].unvalidated)).toBe(0);
      } finally {
        await client.end();
      }
      return runSanityQueries(url, database);
    };

    const results = [];
    for (const triggeredBy of ['manual', 'scheduled'] as const) {
      const result = await service.runRestoreTest(triggeredBy);
      expect(result).toMatchObject({
        status: BackupRestoreTestStatus.PASSED,
        backupFileName: record!.fileName,
        safeErrorMessage: null,
      });
      expect(result.durationMs).toEqual(expect.any(Number));
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
      expect(result.sanityCounts).toEqual(sourceTableCounts);
      results.push(result);
    }

    const replayDatabaseName = `restore_test_replay_${randomUUID().replaceAll('-', '')}`;
    const replayDatabaseUrl = urlForDatabase(restoreDbUrl, replayDatabaseName);
    const postgresClientEnv = {
      ...process.env,
      PGPASSWORD: process.env.DB_PASSWORD ?? '',
    };
    const idempotentReplayRtoMs: number[] = [];
    await execFileAsync(
      'psql',
        [
          '-d',
          restoreDbUrl,
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `CREATE DATABASE "${replayDatabaseName}"`,
          '--quiet',
        ],
      postgresClientEnv,
    );
    try {
      for (let replay = 0; replay < 2; replay += 1) {
        const replayStartedAt = Date.now();
        await execFileAsync(
          'pg_restore',
          [
            '--clean',
            '--if-exists',
            '--no-owner',
            '--no-privileges',
            '-d',
            replayDatabaseUrl,
            record!.filePath,
          ],
          postgresClientEnv,
        );
        idempotentReplayRtoMs.push(Date.now() - replayStartedAt);
        expect(await snapshotPublicTables(replayDatabaseUrl)).toEqual(sourceTableSnapshot);
        expect(await snapshotPublicSequences(replayDatabaseUrl)).toEqual(
          sourceSequenceSnapshot,
        );
      }
    } finally {
      await execFileAsync(
        'psql',
        [
          '-d',
          restoreDbUrl,
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `DROP DATABASE IF EXISTS "${replayDatabaseName}"`,
          '--quiet',
        ],
        postgresClientEnv,
      );
    }

    const persisted = await source
      .getRepository(BackupRecord)
      .findOneByOrFail({ id: record!.id });
    expect(persisted.restoreTestStatus).toBe(BackupRestoreTestStatus.PASSED);
    expect(persisted.lastRestoreTestAt).toBeInstanceOf(Date);
    const events = await source
      .getRepository(BackupValidationEvent)
      .findBy({ backupRecordId: record!.id });
    expect(
      events.filter((event) => event.eventType === 'restore_test_passed'),
    ).toHaveLength(2);

    const after = await source.query(
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_test_%' ORDER BY datname",
    );
    expect(after).toEqual(before);

    const syntheticRpoMs = simulatedIncidentAt.getTime() - checkpointAt.getTime();
    expect(syntheticRpoMs).toBeGreaterThanOrEqual(0);
    const rowCountCompared = Object.values(sourceTableSnapshot).reduce(
      (total, snapshot) => total + snapshot.rowCount,
      0,
    );
    const metrics = {
      evidenceKind: 'synthetic-only-not-operational-sla',
      backupArchiveFormat: 'pg_dump-custom-compressed',
      backupArchiveCompressedBytes: statSync(record!.filePath).size,
      backupArchiveSha256: record!.checksumSha256,
      tenantPlanQuotaComparison: {
        applicability: 'not-comparable-global-database-archive-is-not-a-tenant-package',
        basicStorageLimitBytes: 1_000_000_000,
        proStorageLimitBytes: 2_000_000_000,
        enterpriseStorageLimitBytes: 5_000_000_000,
      },
      publicTableCount: Object.keys(sourceTableSnapshot).length,
      publicSequenceCount: sourceSequenceSnapshot.length,
      rowCountCompared,
      syntheticRpoMs,
      restoreRtoMs: results[0].durationMs,
      replayRtoMs: results[1].durationMs,
      replayCount: results.length,
      sameTargetReplayRtoMs: idempotentReplayRtoMs[1],
      sameTargetReplayCount: idempotentReplayRtoMs.length,
      status: 'passed',
    };
    writeFileSync(syntheticMetricsPath, JSON.stringify(metrics, null, 2));
    console.info(
      JSON.stringify({ event: 'synthetic-pg17-restore-measurement', ...metrics }),
    );
  });

  restoreTest(
    'rejects corrupt and missing synthetic archives and confirms temporary database cleanup',
    async () => {
      if (!source || !record) {
        throw new Error('Synthetic restore source was not initialized.');
      }
      const before = await source.query(
        "SELECT datname FROM pg_database WHERE datname LIKE 'restore_test_%' ORDER BY datname",
      );
      const findBackup = jest.spyOn(service as any, 'findLatestEligibleBackup');
      const corruptPath = path.join(backupDir, `corrupt-${randomUUID()}.dump`);
      writeFileSync(corruptPath, Buffer.from('PGDMP-invalid-synthetic-archive'));
      const truncatedPath = path.join(backupDir, `truncated-${randomUUID()}.dump`);
      const validDump = readFileSync(record.filePath);
      writeFileSync(
        truncatedPath,
        validDump.subarray(0, Math.floor(validDump.length / 2)),
      );
      try {
        findBackup.mockResolvedValue({
          record,
          filePath: corruptPath,
        });
        const corruptResult = await service.runRestoreTest('manual');
        expect(corruptResult.status).toBe(BackupRestoreTestStatus.FAILED);
        expect(corruptResult.restoreStatus).toBe('failed');
        expect(corruptResult.cleanupStatus).toBe('passed');

        findBackup.mockResolvedValue({
          record,
          filePath: truncatedPath,
        });
        const truncatedResult = await service.runRestoreTest('manual');
        expect(truncatedResult.status).toBe(BackupRestoreTestStatus.FAILED);
        expect(truncatedResult.restoreStatus).toBe('failed');
        expect(truncatedResult.cleanupStatus).toBe('passed');

        const missingPath = path.join(backupDir, `missing-${randomUUID()}.dump`);
        findBackup.mockResolvedValue({
          record,
          filePath: missingPath,
        });
        const missingResult = await service.runRestoreTest('scheduled');
        expect(missingResult.status).toBe(BackupRestoreTestStatus.FAILED);
        expect(missingResult.restoreStatus).toBe('failed');
        expect(missingResult.cleanupStatus).toBe('passed');
      } finally {
        findBackup.mockRestore();
      }
      const after = await source.query(
        "SELECT datname FROM pg_database WHERE datname LIKE 'restore_test_%' ORDER BY datname",
      );
      expect(after).toEqual(before);
      const persisted = await source
        .getRepository(BackupRecord)
        .findOneByOrFail({ id: record.id });
      expect(persisted.restoreTestStatus).toBe(BackupRestoreTestStatus.FAILED);
    },
  );
});
