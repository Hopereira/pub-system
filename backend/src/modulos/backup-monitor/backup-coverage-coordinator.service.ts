import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID, createHash } from 'crypto';
import { execFile, spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { Writable } from 'stream';
import { pipeline } from 'stream/promises';
import { DataSource, Repository } from 'typeorm';
import { BACKUP_COVERAGE_SAFE_ERROR_CODES, BackupCoverageBatch, BackupCoverageBatchStatus, BackupCoverageSafeErrorCode } from './entities/backup-coverage-batch.entity';
import { BackupCoverageMembership } from './entities/backup-coverage-membership.entity';
import { BackupOrigin, BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { GlobalBackupArchiveResult, GlobalBackupArchiveStore, GlobalBackupArchiveVerification } from './global-backup-archive.store';

export const BACKUP_COVERAGE_MANIFEST_HASH_VERSION = 1;
const BACKUP_COVERAGE_MANIFEST_PREFIX = 'pubsystem.backupCoverageManifest.v1';
const DEFAULT_MEMBERSHIP_LIMIT = 250_000;
const DEFAULT_MEMBERSHIP_CHUNK_SIZE = 1_000;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BACKUP_COVERAGE_FILE_ORIGIN_SEGMENT: Record<BackupOrigin, string> = {
  automatic: 'auto',
  manual: 'manual',
  imported: 'imported',
};

export type CoverageSnapshotStatus = 'PROVEN' | 'NOT_COVERED' | 'UNKNOWN' | 'UNAVAILABLE' | 'INCONSISTENT';

export interface CoverageEvidenceSnapshot {
  status: CoverageSnapshotStatus;
  batchId: string | null;
  backupRunId: string | null;
  backupRecordId: string;
  source: string | null;
  capturedAt: Date | null;
  verifiedAt: Date | null;
  manifestFingerprint: string | null;
  blockingReasons: string[];
}

export interface BackupCoverageCreateResult {
  fileName: string;
  fileSizeBytes: number;
  durationMs: number;
  checksumSha256: string;
  backupRunId: string;
  coverageBatchId: string;
  globalArchive?: GlobalBackupArchiveResult;
  globalArchiveVerification?: GlobalBackupArchiveVerification;
}

export interface BackupCoverageCreateOptions {
  backupDir: string;
  minSizeBytes: number;
  origin?: BackupOrigin;
  requireGlobalArchiveVerification?: boolean;
}

type BackupCoverageFailureStage =
  | 'SNAPSHOT_EXPORT'
  | 'TENANT_MEMBERSHIP_CAPTURE'
  | 'PG_DUMP_EXECUTION'
  | 'ARTIFACT_VALIDATION'
  | 'ARTIFACT_CHECKSUM'
  | 'ARTIFACT_PUBLICATION'
  | 'BACKUP_RECORD_PERSISTENCE'
  | 'MEMBERSHIP_PERSISTENCE'
  | 'GCS_PUBLICATION'
  | 'GCS_READBACK'
  | 'FINAL_VERIFICATION';

export function normalizeTenantIdSnapshot(tenantId: string): string {
  const normalized = tenantId.trim().toLowerCase();
  if (!UUID.test(normalized)) {
    throw new Error('Invalid tenant UUID in coverage manifest');
  }
  return normalized;
}

export function canonicalizeTenantManifest(tenantIds: string[]): string {
  const normalized = tenantIds.map(normalizeTenantIdSnapshot).sort();
  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i] === normalized[i - 1]) {
      throw new Error('Duplicate tenant UUID in coverage manifest');
    }
  }
  return `${BACKUP_COVERAGE_MANIFEST_PREFIX}\n${normalized.join('\n')}\n`;
}

export function computeTenantManifestSha256(tenantIds: string[]): string {
  return createHash('sha256')
    .update(canonicalizeTenantManifest(tenantIds), 'utf8')
    .digest('hex');
}

export function resolvePositiveIntegerSetting(value: string | undefined, defaultValue: number): number {
  if (!Number.isSafeInteger(defaultValue) || defaultValue <= 0) {
    throw new Error('Default setting must be a positive integer');
  }
  const candidate = value?.trim();
  if (!candidate) return defaultValue;
  if (!/^[1-9]\d*$/.test(candidate)) return defaultValue;
  const parsed = Number(candidate);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultValue;
}

export function buildBackupCoverageFileName(origin: BackupOrigin, timestamp: string, backupRunId: string): string {
  return `pub_system_${BACKUP_COVERAGE_FILE_ORIGIN_SEGMENT[origin]}_${timestamp}_${backupRunId}.sql.gz`;
}

@Injectable()
export class BackupCoverageCoordinatorService {
  private readonly logger = new Logger(BackupCoverageCoordinatorService.name);
  private readonly membershipLimit = resolvePositiveIntegerSetting(
    process.env.BACKUP_COVERAGE_MEMBERSHIP_LIMIT,
    DEFAULT_MEMBERSHIP_LIMIT,
  );
  private readonly membershipChunkSize = resolvePositiveIntegerSetting(
    process.env.BACKUP_COVERAGE_MEMBERSHIP_CHUNK_SIZE,
    DEFAULT_MEMBERSHIP_CHUNK_SIZE,
  );

  constructor(
    @InjectRepository(BackupCoverageBatch)
    private readonly batchRepo: Repository<BackupCoverageBatch>,
    @InjectRepository(BackupCoverageMembership)
    private readonly membershipRepo: Repository<BackupCoverageMembership>,
    @InjectRepository(BackupRecord)
    private readonly recordRepo: Repository<BackupRecord>,
    @InjectRepository(BackupValidationEvent)
    private readonly eventRepo: Repository<BackupValidationEvent>,
    private readonly dataSource: DataSource,
    @Optional() private readonly globalArchiveStore?: GlobalBackupArchiveStore,
  ) {}

  async createBackupWithCoverage(options: BackupCoverageCreateOptions): Promise<BackupCoverageCreateResult> {
    this.assertBackupDirectory(options.backupDir);
    const db = this.getDbConfig();
    await this.assertPgDumpVersionCompatible();

    const backupRunId = randomUUID();
    let batch: BackupCoverageBatch;
    try {
      batch = await this.batchRepo.save(this.batchRepo.create({
        backupRunId,
        status: 'capturing',
        source: 'backup_snapshot',
        manifestHashVersion: BACKUP_COVERAGE_MANIFEST_HASH_VERSION,
      }));
    } catch {
      throw new BadRequestException({ message: 'Coverage batch creation failed', code: 'COVERAGE_BATCH_CREATE_FAILED' });
    }
    const startMs = Date.now();
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const origin = options.origin ?? 'manual';
    const fileName = buildBackupCoverageFileName(origin, ts, backupRunId);
    const filePath = path.join(options.backupDir, fileName);
    const checksumPath = `${filePath}.sha256`;
    const tempPath = `${filePath}.tmp`;
    let exporterReleased = false;
    let verificationCompleted = false;
    let publishedRecordId: string | null = null;
    let publishedArchive: GlobalBackupArchiveResult | null = null;
    let failureStage: BackupCoverageFailureStage = 'SNAPSHOT_EXPORT';

    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction('REPEATABLE READ');
      await runner.query('SET TRANSACTION READ ONLY');

      const snapshotRows = await runner.query('SELECT pg_export_snapshot() AS snapshot_id');
      const postgresSnapshotId = snapshotRows?.[0]?.snapshot_id ?? snapshotRows?.[0]?.pg_export_snapshot;
      if (!postgresSnapshotId || typeof postgresSnapshotId !== 'string') {
        throw new CoverageCoordinatorError('SNAPSHOT_EXPORT_FAILED', 'PostgreSQL snapshot export did not return an identifier');
      }

      await this.updateMutableBatch(batch.id, {
        postgresSnapshotId,
        snapshotExportedAt: new Date(),
      });

      failureStage = 'TENANT_MEMBERSHIP_CAPTURE';
      const capturedAt = new Date();
      const tenantIds = await this.captureTenantMembership(runner);
      if (tenantIds.length > this.membershipLimit) {
        throw new CoverageCoordinatorError('MEMBERSHIP_LIMIT_EXCEEDED', 'Tenant membership capture exceeded the configured technical limit');
      }
      const manifestHashSha256 = computeTenantManifestSha256(tenantIds);
      await this.updateMutableBatch(batch.id, {
        status: 'captured',
        manifestHashSha256,
        tenantCount: tenantIds.length,
        membershipCapturedAt: capturedAt,
      });

      failureStage = 'PG_DUMP_EXECUTION';
      await this.updateMutableBatch(batch.id, { dumpStartedAt: new Date() });
      await this.runPgDumpWithSnapshot(db, postgresSnapshotId, tempPath);
      const dumpFinishedAt = new Date();
      await runner.rollbackTransaction();
      await runner.release();
      exporterReleased = true;

      failureStage = 'ARTIFACT_VALIDATION';
      const fileSizeBytes = await this.validateArtifact(tempPath, options.minSizeBytes);
      failureStage = 'ARTIFACT_CHECKSUM';
      const checksumSha256 = await this.computeSha256(tempPath);
      if (!SHA256_HEX.test(checksumSha256)) {
        throw new CoverageCoordinatorError('ARTIFACT_CHECKSUM_FAILED', 'Artifact SHA-256 is malformed');
      }

      failureStage = 'ARTIFACT_PUBLICATION';
      fs.renameSync(tempPath, filePath);
      fs.writeFileSync(`${checksumPath}.tmp`, `${checksumSha256}  ${fileName}\n`, { flag: 'wx' });
      fs.renameSync(`${checksumPath}.tmp`, checksumPath);
      const artifactCompletedAt = new Date();
      await this.updateMutableBatch(batch.id, {
        status: 'artifact_ready',
        artifactFileName: fileName,
        artifactSizeBytes: fileSizeBytes,
        artifactChecksumSha256: checksumSha256,
        dumpFinishedAt,
        artifactCompletedAt,
      });

      failureStage = 'BACKUP_RECORD_PERSISTENCE';
      const record = await this.upsertBackupRecord({
        backupRunId,
        fileName,
        filePath,
        fileSizeBytes,
        checksumSha256,
        origin,
      });
      publishedRecordId = record.id;
      await this.updateMutableBatch(batch.id, {
        status: 'awaiting_backup_record',
        backupRecordId: record.id,
        boundAt: new Date(),
      });

      failureStage = 'MEMBERSHIP_PERSISTENCE';
      await this.persistMemberships(batch.id, tenantIds, capturedAt);
      const persistedTenantIds = await this.loadPersistedTenantIds(batch.id);
      const persistedManifestHash = computeTenantManifestSha256(persistedTenantIds);

      if (persistedTenantIds.length !== tenantIds.length) {
        throw new CoverageCoordinatorError('MANIFEST_COUNT_MISMATCH', 'Persisted membership count differs from captured count');
      }
      if (persistedManifestHash !== manifestHashSha256) {
        throw new CoverageCoordinatorError('MANIFEST_HASH_MISMATCH', 'Persisted manifest hash differs from captured hash');
      }
      if (record.backupRunId !== backupRunId) {
        throw new CoverageCoordinatorError('BACKUP_RECORD_BIND_FAILED', 'BackupRecord backupRunId does not match coverage batch');
      }
      if (record.checksumSha256 !== checksumSha256) {
        throw new CoverageCoordinatorError('ARTIFACT_CHECKSUM_MISMATCH', 'BackupRecord checksum does not match coverage artifact');
      }

      if (this.globalArchiveStore) {
        failureStage = 'GCS_PUBLICATION';
        publishedArchive = await this.globalArchiveStore.publish({
          backupRunId,
          fileName,
          databasePath: filePath,
          databaseSizeBytes: fileSizeBytes,
          databaseSha256: checksumSha256,
          tenantCount: persistedTenantIds.length,
          tenantManifestSha256: persistedManifestHash,
        });
        if (publishedArchive.status === 'PUBLISHED') {
          failureStage = 'BACKUP_RECORD_PERSISTENCE';
          await this.recordRepo.save(this.recordRepo.create({
            ...record,
            metadata: {
              ...(record.metadata ?? {}),
              globalBackupArchive: publishedArchive,
            },
          }));
        }
      }
      let globalArchiveVerification: GlobalBackupArchiveVerification | undefined;
      if (options.requireGlobalArchiveVerification) {
        failureStage = 'GCS_READBACK';
        if (!publishedArchive || publishedArchive.status !== 'PUBLISHED' || !publishedArchive.manifestSha256) {
          throw new CoverageCoordinatorError('GCS_PUBLICATION_FAILED', 'Required global backup archive was not published');
        }
        globalArchiveVerification = await this.globalArchiveStore!.verifyPublishedArchive(backupRunId, publishedArchive.manifestSha256);
      }

      failureStage = 'FINAL_VERIFICATION';
      const durationMs = Date.now() - startMs;
      await this.recordValidationEvent({
        backupRecordId: record.id,
        eventType: 'backup_created',
        status: 'ok',
        message: `Backup criado com cobertura C3: ${fileName} (${fileSizeBytes} bytes em ${durationMs}ms)`,
        details: {
          fileName,
          fileSizeBytes,
          durationMs,
          backupRunId,
          coverageBatchId: batch.id,
          checksumFingerprint: checksumSha256.slice(0, 16),
          manifestFingerprint: manifestHashSha256.slice(0, 16),
          tenantCount: tenantIds.length,
            ...(publishedArchive ? {
              globalArchiveStatus: publishedArchive.status,
              globalArchiveManifestSha256: publishedArchive.manifestSha256,
              globalArchiveMediaObjectCount: publishedArchive.mediaObjectCount,
            } : {}),
        },
      });

      await this.updateMutableBatch(batch.id, {
        status: 'verified',
        persistedMembershipCount: persistedTenantIds.length,
        verifiedAt: new Date(),
        safeErrorCode: null,
      });
      verificationCompleted = true;

      return {
        fileName,
        fileSizeBytes,
        durationMs,
        checksumSha256,
        backupRunId,
        coverageBatchId: batch.id,
          ...(publishedArchive ? { globalArchive: publishedArchive } : {}),
          ...(globalArchiveVerification ? { globalArchiveVerification } : {}),
      };
    } catch (error) {
      this.safeUnlink(tempPath);
      this.safeUnlink(`${checksumPath}.tmp`);
      if (!verificationCompleted) {
        await this.cleanupUnverifiedPublication(filePath, checksumPath, publishedRecordId);
          if (publishedArchive?.status === 'PUBLISHED') {
            try {
              await this.globalArchiveStore?.discardUnverifiedBackup(backupRunId);
            } catch {
              this.logger.error('Unverified global backup archive cleanup failed; primary C3 diagnostic retained');
            }
          }
      }
      if (!exporterReleased) {
        await this.releaseExporter(runner);
      }
      const safeErrorCode = error instanceof CoverageCoordinatorError
        ? error.code
        : this.classifyError(error, failureStage);
      try {
        await this.markBatchTerminal(batch.id, safeErrorCode === 'ARTIFACT_CHECKSUM_MISMATCH' || safeErrorCode === 'MANIFEST_HASH_MISMATCH'
          ? 'inconsistent'
          : 'failed', safeErrorCode);
      } catch {
        this.logger.error(`Backup C3 primary failure retained after terminal batch update failed; code=${safeErrorCode}`);
      }
      try {
        await this.recordValidationEvent({
          eventType: 'backup_failed',
          status: 'critical',
          message: `Backup C3 falhou: ${safeErrorCode}`,
          details: { backupRunId, coverageBatchId: batch.id, safeErrorCode, failureStage },
        });
      } catch {
        this.logger.error(`Backup C3 primary failure retained after validation event persistence failed; code=${safeErrorCode}`);
      }
      const failure = new BadRequestException({
        message: `Backup falhou: ${safeErrorCode}`,
        code: safeErrorCode,
        failureStage,
      });
      Object.defineProperty(failure, 'cause', { value: error, enumerable: false, configurable: true });
      throw failure;
    }
  }

  async getCoverageSnapshot(tenantId: string, backupRecordId: string): Promise<CoverageEvidenceSnapshot> {
    try {
      const normalizedTenantId = normalizeTenantIdSnapshot(tenantId);
      const batch = await this.batchRepo.findOne({
        where: { backupRecordId },
        order: { verifiedAt: 'DESC', createdAt: 'DESC' },
      });
      if (!batch) {
        return this.snapshot('UNKNOWN', backupRecordId, null, ['NO_C3_BATCH']);
      }
      if (batch.status === 'inconsistent') {
        return this.snapshot('INCONSISTENT', backupRecordId, batch, [batch.safeErrorCode ?? 'BATCH_INCONSISTENT']);
      }
      if (batch.status !== 'verified') {
        return this.snapshot('UNKNOWN', backupRecordId, batch, ['BATCH_NOT_VERIFIED']);
      }
      if (!this.isBatchComplete(batch)) {
        return this.snapshot('INCONSISTENT', backupRecordId, batch, ['BATCH_COMPLETENESS_INVALID']);
      }
      const membership = await this.membershipRepo.findOne({
        where: { coverageBatchId: batch.id, tenantIdSnapshot: normalizedTenantId },
      });
      return this.snapshot(membership ? 'PROVEN' : 'NOT_COVERED', backupRecordId, batch, []);
    } catch {
      return this.snapshot('UNAVAILABLE', backupRecordId, null, ['COVERAGE_SOURCE_UNAVAILABLE']);
    }
  }

  async assertCanMutateVerifiedBatch(batchId: string): Promise<void> {
    const batch = await this.batchRepo.findOne({ where: { id: batchId } });
    if (batch?.status === 'verified') {
      throw new CoverageCoordinatorError('BATCH_IMMUTABLE', 'Verified coverage batch is immutable');
    }
  }

  private async captureTenantMembership(runner: { query(sql: string): Promise<Array<{ id: string }>> }): Promise<string[]> {
    try {
      const rows = await runner.query('SELECT id::text AS id FROM tenants ORDER BY id::text ASC');
      return rows.map((row) => normalizeTenantIdSnapshot(row.id));
    } catch {
      throw new CoverageCoordinatorError('TENANT_MEMBERSHIP_CAPTURE_FAILED', 'Tenant membership capture failed');
    }
  }

  private async persistMemberships(batchId: string, tenantIds: string[], capturedAt: Date): Promise<void> {
    try {
      for (let i = 0; i < tenantIds.length; i += this.membershipChunkSize) {
        const chunk = tenantIds.slice(i, i + this.membershipChunkSize);
        if (chunk.length === 0) continue;
        await this.membershipRepo
          .createQueryBuilder()
          .insert()
          .into(BackupCoverageMembership)
          .values(chunk.map((tenantIdSnapshot) => ({
            coverageBatchId: batchId,
            tenantIdSnapshot,
            capturedAt,
          })))
          .execute();
      }
    } catch {
      throw new CoverageCoordinatorError('MEMBERSHIP_PERSISTENCE_FAILED', 'Tenant membership persistence failed');
    }
  }

  private async loadPersistedTenantIds(batchId: string): Promise<string[]> {
    const rows = await this.membershipRepo.find({
      where: { coverageBatchId: batchId },
      select: ['tenantIdSnapshot'],
      order: { tenantIdSnapshot: 'ASC' },
    });
    return rows.map((row) => normalizeTenantIdSnapshot(row.tenantIdSnapshot));
  }

  private async updateMutableBatch(batchId: string, patch: Partial<BackupCoverageBatch>): Promise<void> {
    await this.assertCanMutateVerifiedBatch(batchId);
    const result = await this.batchRepo.update({ id: batchId }, patch);
    if (result.affected !== 1) {
      throw new CoverageCoordinatorError('BACKUP_RECORD_BIND_FAILED', 'Coverage batch update did not affect exactly one row');
    }
  }

  private async markBatchTerminal(
    batchId: string,
    status: Extract<BackupCoverageBatchStatus, 'failed' | 'inconsistent'>,
    safeErrorCode: BackupCoverageSafeErrorCode,
  ): Promise<void> {
    await this.batchRepo.update({ id: batchId }, { status, safeErrorCode });
  }

  private async upsertBackupRecord(input: {
    backupRunId: string;
    fileName: string;
    filePath: string;
    fileSizeBytes: number;
    checksumSha256: string;
    origin: BackupOrigin;
  }): Promise<BackupRecord> {
    let record = await this.recordRepo.findOne({ where: { backupRunId: input.backupRunId } });
    if (!record) {
      record = await this.recordRepo.findOne({ where: { fileName: input.fileName } });
    }
    if (record?.backupRunId && record.backupRunId !== input.backupRunId) {
      throw new CoverageCoordinatorError('BACKUP_RECORD_BIND_FAILED', 'BackupRecord is already bound to another run');
    }
    const now = new Date();
    const entity = this.recordRepo.create({
      ...(record ?? {}),
      backupRunId: input.backupRunId,
      fileName: input.fileName,
      filePath: input.filePath,
      relativePath: input.fileName,
      fileSizeBytes: input.fileSizeBytes,
      extension: '.sql.gz',
      backupType: 'database',
      origin: input.origin,
      status: 'ok',
      detectedAt: record?.detectedAt ?? now,
      lastModifiedAt: now,
      ageHours: 0,
      checksumSha256: input.checksumSha256,
      isEmpty: false,
      isRecent: true,
      isReadable: true,
      existsPhysically: true,
      integrityStatus: 'valid',
      lastValidationAt: now,
    });
    return this.recordRepo.save(entity);
  }

  private async runPgDumpWithSnapshot(
    db: { host: string; port: string; user: string; password: string; database: string },
    postgresSnapshotId: string,
    tempPath: string,
  ): Promise<void> {
    const env = { ...process.env, PGPASSWORD: db.password };
    const pgDump = spawn('pg_dump', [
      '-h', db.host,
      '-p', db.port,
      '-U', db.user,
      '-d', db.database,
      '--no-password',
      '--no-owner',
      '--no-privileges',
      '--format=plain',
      `--snapshot=${postgresSnapshotId}`,
    ], { env, stdio: ['ignore', 'pipe', 'pipe'] });

    const stderrChunks: Buffer[] = [];
    pgDump.stderr.on('data', (chunk: Buffer) => {
      if (Buffer.concat(stderrChunks).length < 64 * 1024) {
        stderrChunks.push(chunk);
      }
    });

    const gzip = zlib.createGzip({ level: 6 });
    const output = fs.createWriteStream(tempPath);
    const childExit = this.waitForChild(pgDump, 'pg_dump', stderrChunks);

    const pipelineResult = pipeline(pgDump.stdout, gzip, output).then(
      () => ({ ok: true as const }),
      () => ({ ok: false as const }),
    );
    const childResult = childExit.then(
      () => ({ ok: true as const }),
      () => ({ ok: false as const }),
    );
    const firstFailure = await Promise.race([
      pipelineResult.then((result) => ({ source: 'pipeline' as const, ...result })),
      childResult.then((result) => ({ source: 'child' as const, ...result })),
    ]);
    if (firstFailure.source === 'pipeline' && !firstFailure.ok) pgDump.kill('SIGTERM');
    const [stream, child] = await Promise.all([pipelineResult, childResult]);
    if (!child.ok) throw new CoverageCoordinatorError('PG_DUMP_EXECUTION_FAILED', 'pg_dump process failed');
    if (!stream.ok) throw new CoverageCoordinatorError('GZIP_PIPELINE_FAILED', 'Backup gzip pipeline failed');
  }

  private waitForChild(child: ChildProcessWithoutNullStreams, name: string, stderrChunks: Buffer[]): Promise<void> {
    return new Promise((resolve, reject) => {
      child.once('error', (error) => reject(error));
      child.once('close', (code, signal) => {
        if (code === 0) {
          resolve();
          return;
        }
        const stderr = Buffer.concat(stderrChunks).toString('utf8').trim().slice(0, 1000);
        reject(new Error(`${name} exited with ${code ?? signal}${stderr ? `: ${stderr}` : ''}`));
      });
    });
  }

  private assertBackupDirectory(backupDir: string): void {
    if (!backupDir) {
      throw new BadRequestException({
        message: 'Backup directory is not configured. Set BACKUP_DIR environment variable pointing to a writable persistent volume.',
        code: 'BACKUP_DIR_NOT_CONFIGURED',
      });
    }
    if (!fs.existsSync(backupDir)) {
      throw new BadRequestException({
        message: 'Backup directory does not exist. Create it and ensure it is writable by the container process.',
        code: 'BACKUP_DIR_NOT_FOUND',
      });
    }
    const testFile = path.join(backupDir, '.write_test');
    try {
      fs.writeFileSync(testFile, '');
      fs.unlinkSync(testFile);
    } catch {
      throw new BadRequestException({
        message: 'Backup directory is not writable. Configure BACKUP_DIR with a writable persistent volume.',
        code: 'BACKUP_DIR_NOT_WRITABLE',
      });
    }
  }

  private async validateArtifact(tempPath: string, minSizeBytes: number): Promise<number> {
    const size = fs.statSync(tempPath).size;
    if (size < minSizeBytes) {
      throw new CoverageCoordinatorError('ARTIFACT_VALIDATION_FAILED', 'Backup artifact is smaller than the configured minimum size');
    }
    try {
      await pipeline(
        fs.createReadStream(tempPath),
        zlib.createGunzip(),
        new Writable({
          write(_chunk, _encoding, callback) {
            callback();
          },
        }),
      );
    } catch {
      throw new CoverageCoordinatorError('ARTIFACT_VALIDATION_FAILED', 'Backup artifact is not a valid gzip stream');
    }
    return size;
  }

  private async computeSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk: Buffer) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  private async assertPgDumpVersionCompatible(): Promise<void> {
    let clientMajor = 0;
    try {
      const versionOutput = await new Promise<string>((resolve, reject) => {
        execFile('pg_dump', ['--version'], (error, stdout) => error ? reject(error) : resolve(stdout));
      });
      const match = /pg_dump \(PostgreSQL\) (\d+)(?:\.\d+)?/.exec(versionOutput);
      if (!match) throw new Error('pg_dump version output is not recognized');
      clientMajor = Number(match[1]);
      const rows = await this.dataSource.query('SHOW server_version');
      const serverMatch = /^(\d+)(?:\.\d+)?/.exec(String(rows?.[0]?.server_version ?? ''));
      const serverMajor = Number(serverMatch?.[1]);
      if (!Number.isSafeInteger(clientMajor) || !Number.isSafeInteger(serverMajor) || clientMajor < serverMajor) {
        throw new BadRequestException({ message: 'pg_dump client major is older than the PostgreSQL server', code: 'PG_DUMP_VERSION_INCOMPATIBLE' });
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const candidate = error as { code?: unknown } | null;
      throw new BadRequestException({
        message: candidate?.code === 'ENOENT' ? 'pg_dump is unavailable' : 'pg_dump version compatibility check failed',
        code: candidate?.code === 'ENOENT' ? 'PG_DUMP_NOT_FOUND' : 'PG_DUMP_VERSION_CHECK_FAILED',
      });
    }
  }

  private getDbConfig(): { host: string; port: string; user: string; password: string; database: string } {
    const password = process.env.DB_PASSWORD || '';
    if (!password) {
      throw new BadRequestException({
        message: 'Backup database configuration is incomplete',
        code: 'DATABASE_CONFIGURATION_FAILED',
      });
    }
    return {
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || '5432',
      user: process.env.DB_USER || 'pubuser',
      password,
      database: process.env.DB_DATABASE || 'pubsystem',
    };
  }

  private isBatchComplete(batch: BackupCoverageBatch): boolean {
    return batch.status === 'verified'
      && batch.tenantCount !== null
      && batch.persistedMembershipCount === batch.tenantCount
      && batch.manifestHashVersion === BACKUP_COVERAGE_MANIFEST_HASH_VERSION
      && typeof batch.manifestHashSha256 === 'string'
      && SHA256_HEX.test(batch.manifestHashSha256)
      && typeof batch.artifactChecksumSha256 === 'string'
      && SHA256_HEX.test(batch.artifactChecksumSha256)
      && !!batch.backupRecordId
      && !!batch.verifiedAt;
  }

  private snapshot(
    status: CoverageSnapshotStatus,
    backupRecordId: string,
    batch: BackupCoverageBatch | null,
    blockingReasons: string[],
  ): CoverageEvidenceSnapshot {
    return {
      status,
      batchId: batch?.id ?? null,
      backupRunId: batch?.backupRunId ?? null,
      backupRecordId,
      source: batch?.source ?? null,
      capturedAt: batch?.membershipCapturedAt ?? null,
      verifiedAt: batch?.verifiedAt ?? null,
      manifestFingerprint: batch?.manifestHashSha256 ? batch.manifestHashSha256.slice(0, 16) : null,
      blockingReasons,
    };
  }

  private classifyError(error: unknown, stage: BackupCoverageFailureStage): BackupCoverageSafeErrorCode {
    if (error instanceof BadRequestException) {
      const response = error.getResponse() as { code?: unknown };
      if (typeof response.code === 'string'
        && (BACKUP_COVERAGE_SAFE_ERROR_CODES as readonly string[]).includes(response.code)) {
        return response.code as BackupCoverageSafeErrorCode;
      }
    }
    const stageCode: Record<BackupCoverageFailureStage, BackupCoverageSafeErrorCode> = {
      SNAPSHOT_EXPORT: 'SNAPSHOT_EXPORT_FAILED',
      TENANT_MEMBERSHIP_CAPTURE: 'TENANT_MEMBERSHIP_CAPTURE_FAILED',
      PG_DUMP_EXECUTION: 'PG_DUMP_EXECUTION_FAILED',
      ARTIFACT_VALIDATION: 'ARTIFACT_VALIDATION_FAILED',
      ARTIFACT_CHECKSUM: 'ARTIFACT_CHECKSUM_FAILED',
      ARTIFACT_PUBLICATION: 'ARTIFACT_PUBLICATION_FAILED',
      BACKUP_RECORD_PERSISTENCE: 'BACKUP_RECORD_PERSISTENCE_FAILED',
      MEMBERSHIP_PERSISTENCE: 'MEMBERSHIP_PERSISTENCE_FAILED',
      GCS_PUBLICATION: 'GCS_PUBLICATION_FAILED',
      GCS_READBACK: 'GCS_READBACK_FAILED',
      FINAL_VERIFICATION: 'FINAL_VERIFICATION_FAILED',
    };
    return stageCode[stage] ?? 'FINAL_VERIFICATION_FAILED';
  }

  private async releaseExporter(runner: { isTransactionActive?: boolean; rollbackTransaction(): Promise<void>; release(): Promise<void> }): Promise<void> {
    try {
      if (runner.isTransactionActive) {
        await runner.rollbackTransaction();
      }
    } catch {
      this.logger.warn('Snapshot exporter rollback failed during cleanup');
    }
    try {
      await runner.release();
    } catch {
      this.logger.warn('Snapshot exporter release failed during cleanup');
    }
  }

  private safeUnlink(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      this.logger.warn('Partial C3 artifact cleanup failed');
    }
  }

  private async cleanupUnverifiedPublication(filePath: string, checksumPath: string, backupRecordId: string | null): Promise<void> {
    this.safeUnlink(filePath);
    this.safeUnlink(checksumPath);
    if (!backupRecordId) return;
    try {
      await this.recordRepo.update({ id: backupRecordId }, {
        status: 'missing',
        existsPhysically: false,
        isReadable: false,
        integrityStatus: 'unknown',
        statusReason: 'Backup C3 failed before final coverage verification',
      });
    } catch {
      this.logger.warn('Unverified C3 BackupRecord cleanup failed');
    }
  }

  private async recordValidationEvent(input: {
    backupRecordId?: string;
    eventType: string;
    status: 'ok' | 'warning' | 'critical' | 'invalid';
    message: string;
    details?: Record<string, unknown>;
  }): Promise<void> {
    const event = this.eventRepo.create({
      backupRecordId: input.backupRecordId ?? null,
      eventType: input.eventType,
      status: input.status,
      message: input.message,
      details: input.details ?? null,
    });
    await this.eventRepo.save(event);
  }
}

class CoverageCoordinatorError extends Error {
  constructor(
    readonly code: BackupCoverageSafeErrorCode,
    message: string,
  ) {
    super(message);
  }
}
