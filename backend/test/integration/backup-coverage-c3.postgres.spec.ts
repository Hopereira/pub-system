import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { BackupCoverageCoordinatorService } from '../../src/modulos/backup-monitor/backup-coverage-coordinator.service';
import { BackupCoverageBatch } from '../../src/modulos/backup-monitor/entities/backup-coverage-batch.entity';
import { BackupCoverageMembership } from '../../src/modulos/backup-monitor/entities/backup-coverage-membership.entity';
import { BackupRecord } from '../../src/modulos/backup-monitor/entities/backup-record.entity';
import { BackupValidationEvent } from '../../src/modulos/backup-monitor/entities/backup-validation-event.entity';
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
  let backupDir: string;
  const ids = {
    visible: randomUUID(),
    createdAfterSnapshot: randomUUID(),
    softDeletedBeforeSnapshot: randomUUID(),
    physicallyAbsentBeforeSnapshot: randomUUID(),
  };
  const slugSuffix = randomUUID().replace(/-/g, '').slice(0, 12);

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c3-production-path-'));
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
    if (backupDir) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  });

  it('creates verified C3 evidence through the production coordinator from one exported MVCC snapshot', async () => {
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

    const coordinator = new BackupCoverageCoordinatorService(
      context.dataSourceA.getRepository(BackupCoverageBatch),
      context.dataSourceA.getRepository(BackupCoverageMembership),
      context.dataSourceA.getRepository(BackupRecord),
      context.dataSourceA.getRepository(BackupValidationEvent),
      context.dataSourceA,
    );
    const originalRunPgDump = (coordinator as any).runPgDumpWithSnapshot.bind(coordinator);
    (coordinator as any).runPgDumpWithSnapshot = async (
      db: { host: string; port: string; user: string; password: string; database: string },
      snapshotId: string,
      tempPath: string,
    ) => {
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
      await originalRunPgDump(db, snapshotId, tempPath);
    };

    const result = await coordinator.createBackupWithCoverage({
      backupDir,
      minSizeBytes: 1,
      origin: 'automatic',
    });
    const artifactPath = path.join(backupDir, result.fileName);
    const checksumPath = `${artifactPath}.sha256`;
    const dumpSql = zlib.gunzipSync(fs.readFileSync(artifactPath)).toString('utf8');

    expect(result.fileName).toMatch(/^pub_system_auto_.*\.sql\.gz$/);
    expect(fs.existsSync(artifactPath)).toBe(true);
    expect(fs.existsSync(checksumPath)).toBe(true);
    expect(fs.readFileSync(checksumPath, 'utf8')).toContain(result.checksumSha256);
    expect(dumpSql).toContain(ids.visible);
    expect(dumpSql).toContain(ids.softDeletedBeforeSnapshot);
    expect(dumpSql).not.toContain(ids.createdAfterSnapshot);
    expect(dumpSql).not.toContain(ids.physicallyAbsentBeforeSnapshot);

    const record = await context.observer.getRepository(BackupRecord).findOneByOrFail({
      backupRunId: result.backupRunId,
    });
    expect(record.fileName).toBe(result.fileName);
    expect(record.origin).toBe('automatic');
    expect(record.status).toBe('ok');
    expect(record.existsPhysically).toBe(true);
    expect(record.checksumSha256).toBe(result.checksumSha256);

    const batch = await context.observer.getRepository(BackupCoverageBatch).findOneByOrFail({
      id: result.coverageBatchId,
    });
    expect(batch.status).toBe('verified');
    expect(batch.backupRecordId).toBe(record.id);
    expect(batch.backupRunId).toBe(result.backupRunId);
    expect(batch.artifactChecksumSha256).toBe(result.checksumSha256);
    expect(batch.persistedMembershipCount).toBe(batch.tenantCount);
    expect(batch.verifiedAt).toBeTruthy();

    const memberships = await context.observer.getRepository(BackupCoverageMembership).find({
      where: { coverageBatchId: batch.id },
      order: { tenantIdSnapshot: 'ASC' },
    });
    const memberIds = memberships.map((membership) => membership.tenantIdSnapshot);
    expect(memberIds.length).toBe(batch.tenantCount);
    expect(memberIds).toContain(ids.visible);
    expect(memberIds).toContain(ids.softDeletedBeforeSnapshot);
    expect(memberIds).not.toContain(ids.createdAfterSnapshot);
    expect(memberIds).not.toContain(ids.physicallyAbsentBeforeSnapshot);

    const coverage = await coordinator.getCoverageSnapshot(ids.visible, record.id);
    expect(coverage.status).toBe('PROVEN');
  });
});
