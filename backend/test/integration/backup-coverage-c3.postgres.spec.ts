import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

function execFileAsync(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { env, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

describe('Backup Coverage C3 PostgreSQL snapshot semantics', () => {
  let context: PostgresIntegrationContext;
  const ids = {
    visible: randomUUID(),
    createdAfterSnapshot: randomUUID(),
    softDeletedBeforeSnapshot: randomUUID(),
    physicallyAbsentBeforeSnapshot: randomUUID(),
  };
  const slugSuffix = randomUUID().replace(/-/g, '').slice(0, 12);

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    await execFileAsync('pg_dump', ['--version'], process.env);
  });

  afterAll(async () => {
    if (context) {
      await context.observer.query(
        'DELETE FROM tenants WHERE id = ANY($1::uuid[])',
        [[ids.visible, ids.createdAfterSnapshot, ids.softDeletedBeforeSnapshot, ids.physicallyAbsentBeforeSnapshot]],
      );
      await context.cleanup();
    }
  });

  it('binds tenant membership and pg_dump to the same exported MVCC snapshot', async () => {
    await context.observer.query(
      'DELETE FROM tenants WHERE id = ANY($1::uuid[])',
      [[ids.visible, ids.createdAfterSnapshot, ids.softDeletedBeforeSnapshot, ids.physicallyAbsentBeforeSnapshot]],
    );
    await context.observer.query(
      `
        INSERT INTO tenants (id, nome, slug, status, plano, lifecycle_type, deleted_at, billing_enabled, auto_suspend_enabled, auto_delete_enabled, created_at, updated_at)
        VALUES
          ($1, 'Visible in S', $2, 'ATIVO', 'FREE', 'NORMAL', NULL, true, true, false, now(), now()),
          ($3, 'Soft deleted before S', $4, 'INATIVO', 'FREE', 'NORMAL', now(), true, true, false, now(), now())
      `,
      [
        ids.visible,
        `c3-visible-${slugSuffix}`,
        ids.softDeletedBeforeSnapshot,
        `c3-soft-before-${slugSuffix}`,
      ],
    );

    const exporter = context.dataSourceA.createQueryRunner();
    await exporter.connect();
    await exporter.startTransaction('REPEATABLE READ');
    await exporter.query('SET TRANSACTION READ ONLY');

    try {
      const [{ snapshot_id: snapshotId }] = await exporter.query('SELECT pg_export_snapshot() AS snapshot_id');
      const membershipRows = await exporter.query(
        'SELECT id::text AS id FROM tenants WHERE id = ANY($1::uuid[]) ORDER BY id::text ASC',
        [[ids.visible, ids.createdAfterSnapshot, ids.softDeletedBeforeSnapshot, ids.physicallyAbsentBeforeSnapshot]],
      );
      const manifestMembership = membershipRows.map((row: { id: string }) => row.id);

      await context.dataSourceB.query(
        `
          INSERT INTO tenants (id, nome, slug, status, plano, lifecycle_type, deleted_at, billing_enabled, auto_suspend_enabled, auto_delete_enabled, created_at, updated_at)
          VALUES ($1, 'Created after S', $2, 'ATIVO', 'FREE', 'NORMAL', NULL, true, true, false, now(), now())
        `,
        [ids.createdAfterSnapshot, `c3-created-after-${slugSuffix}`],
      );
      await context.dataSourceB.query(
        'UPDATE tenants SET deleted_at = now(), updated_at = now() WHERE id = $1',
        [ids.visible],
      );

      const dump = await execFileAsync('pg_dump', [
        '-h', process.env.DB_HOST ?? 'localhost',
        '-p', process.env.DB_PORT ?? '5432',
        '-U', process.env.DB_USER ?? 'pubuser',
        '-d', process.env.DB_DATABASE ?? 'pubsystem',
        '--no-password',
        '--data-only',
        '--table=public.tenants',
        `--snapshot=${snapshotId}`,
      ], { ...process.env, PGPASSWORD: process.env.DB_PASSWORD ?? '' });

      expect(manifestMembership).toContain(ids.visible);
      expect(manifestMembership).toContain(ids.softDeletedBeforeSnapshot);
      expect(manifestMembership).not.toContain(ids.createdAfterSnapshot);
      expect(manifestMembership).not.toContain(ids.physicallyAbsentBeforeSnapshot);

      expect(dump.stdout).toContain(ids.visible);
      expect(dump.stdout).toContain(ids.softDeletedBeforeSnapshot);
      expect(dump.stdout).not.toContain(ids.createdAfterSnapshot);
      expect(dump.stdout).not.toContain(ids.physicallyAbsentBeforeSnapshot);
    } finally {
      if (exporter.isTransactionActive) {
        await exporter.rollbackTransaction();
      }
      await exporter.release();
    }
  });
});
