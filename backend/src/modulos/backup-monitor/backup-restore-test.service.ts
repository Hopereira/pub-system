import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as childProcess from 'child_process';
import { ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupRestoreEvidencePersistenceError, BackupRestoreEvidenceService } from './backup-restore-evidence.service';
import {
  RestoreByteIdentityStatus,
  RestoreEvidenceSafeErrorCode,
  RestoreEvidenceVerificationStatus,
} from './entities/backup-restore-evidence.entity';
import { sanitizeAuditData } from '../audit/helpers/sanitize-audit-data.helper';

export enum BackupRestoreTestStatus {
  NOT_CONFIGURED = 'not_configured',
  DISABLED = 'disabled',
  RUNNING = 'running',
  PASSED = 'passed',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

export interface RestoreTestResult {
  status: BackupRestoreTestStatus;
  backupFileName: string | null;
  backupSizeBytes: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  safeErrorMessage: string | null;
  sanityCounts: Record<string, number> | null;
}

const ESSENTIAL_TABLES = ['migrations', 'tenants', 'plans'];
const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_MAX_SIZE_MB = 512;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const PSQL_RESTORE_ARGS = ['-X', '--set', 'ON_ERROR_STOP=on'];

interface VerifiedArtifact {
  expectedChecksumSha256: string;
  preRestoreChecksumSha256: string;
  artifactSizeBytes: number;
  artifactMtime: Date;
}

class RestoreEvidenceError extends Error {
  constructor(
    message: string,
    readonly safeErrorCode: RestoreEvidenceSafeErrorCode,
    readonly verificationStatus: RestoreEvidenceVerificationStatus,
    readonly byteIdentityStatus: RestoreByteIdentityStatus,
  ) {
    super(message);
  }
}

@Injectable()
export class BackupRestoreTestService {
  private readonly logger = new Logger(BackupRestoreTestService.name);
  private isRunning = false;

  constructor(
    @InjectRepository(BackupRecord)
    private readonly recordRepo: Repository<BackupRecord>,
    @InjectRepository(BackupValidationEvent)
    private readonly eventRepo: Repository<BackupValidationEvent>,
    private readonly restoreEvidenceService: BackupRestoreEvidenceService,
  ) {}

  // ─── isEnabled ────────────────────────────────────────────────────────────

  isEnabled(): boolean {
    return process.env.BACKUP_RESTORE_TEST_ENABLED === 'true';
  }

  getRestoreDbUrl(): string {
    return process.env.BACKUP_RESTORE_TEST_DATABASE_URL ?? '';
  }

  getTimeoutMs(): number {
    const v = parseInt(process.env.BACKUP_RESTORE_TEST_TIMEOUT_SECONDS ?? '300', 10);
    return isNaN(v) ? DEFAULT_TIMEOUT_MS : v * 1000;
  }

  getMaxSizeMb(): number {
    const v = parseInt(process.env.BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB ?? '512', 10);
    return isNaN(v) ? DEFAULT_MAX_SIZE_MB : v;
  }

  getRetentionDays(): number {
    const v = parseInt(process.env.BACKUP_RESTORE_TEST_RETENTION_DAYS ?? '7', 10);
    return isNaN(v) ? 7 : v;
  }

  // ─── getLastResult ─────────────────────────────────────────────────────────

  async getLastResult(): Promise<RestoreTestResult> {
    if (!this.isEnabled()) {
      return this.buildResult(BackupRestoreTestStatus.DISABLED, null, null);
    }
    if (!this.getRestoreDbUrl()) {
      return this.buildResult(BackupRestoreTestStatus.NOT_CONFIGURED, null, null);
    }

    const lastRecord = await this.recordRepo
      .createQueryBuilder('br')
      .orderBy('br.last_restore_test_at', 'DESC', 'NULLS LAST')
      .getOne();

    if (!lastRecord || !lastRecord.lastRestoreTestAt) {
      return this.buildResult(BackupRestoreTestStatus.NOT_CONFIGURED, null, null);
    }

    const meta = lastRecord.metadata as Record<string, unknown> | null;
    const currentStatus = lastRecord.restoreTestStatus as BackupRestoreTestStatus;
    return {
      status: currentStatus,
      backupFileName: lastRecord.fileName,
      backupSizeBytes: lastRecord.fileSizeBytes,
      startedAt: (meta?.restoreTestStartedAt as string) ?? null,
      finishedAt: lastRecord.lastRestoreTestAt.toISOString(),
      durationMs: (meta?.restoreTestDurationMs as number) ?? null,
      // Nunca retornar erro antigo quando o status atual é passed — dados legados no JSONB
      // podem conter restoreTestSafeError de execução anterior à correção do persistTestResult.
      safeErrorMessage: currentStatus === BackupRestoreTestStatus.PASSED
        ? null
        : (meta?.restoreTestSafeError as string) ?? null,
      sanityCounts: (meta?.restoreTestSanityCounts as Record<string, number>) ?? null,
    };
  }

  // ─── runRestoreTest ────────────────────────────────────────────────────────

  async runRestoreTest(triggeredBy: 'manual' | 'scheduled' = 'scheduled'): Promise<RestoreTestResult> {
    if (!this.isEnabled()) {
      this.logger.log('Restore test desabilitado por env. Ignorando.', 'BackupRestoreTestService');
      await this.recordEvent(null, 'restore_test_disabled', BackupRestoreTestStatus.DISABLED, 'Restore test desabilitado (BACKUP_RESTORE_TEST_ENABLED=false)');
      return this.buildResult(BackupRestoreTestStatus.DISABLED, null, null);
    }

    const restoreUrl = this.getRestoreDbUrl();
    if (!restoreUrl) {
      this.logger.warn('BACKUP_RESTORE_TEST_DATABASE_URL não configurado. Ignorando.', 'BackupRestoreTestService');
      await this.recordEvent(null, 'restore_test_not_configured', BackupRestoreTestStatus.NOT_CONFIGURED, 'BACKUP_RESTORE_TEST_DATABASE_URL não configurado');
      return this.buildResult(BackupRestoreTestStatus.NOT_CONFIGURED, null, null);
    }

    if (this.isRunning) {
      this.logger.warn('Restore test já em andamento. Ignorando nova execução.', 'BackupRestoreTestService');
      return this.buildResult(BackupRestoreTestStatus.RUNNING, null, null);
    }

    // Validar que a URL de restore não aponta para o banco de produção
    const safetyError = this.validateRestoreUrlSafety(restoreUrl);
    if (safetyError) {
      this.logger.error(`Restore test bloqueado por segurança: ${safetyError}`, 'BackupRestoreTestService');
      await this.recordEvent(null, 'restore_test_safety_blocked', BackupRestoreTestStatus.FAILED, `Bloqueado por segurança: ${safetyError}`);
      return this.buildResult(BackupRestoreTestStatus.FAILED, null, null, safetyError);
    }

    // Verificar disponibilidade do psql
    const psqlCheck = await this.checkPsqlAvailable();
    if (!psqlCheck) {
      const msg = 'psql não encontrado no container. Verifique postgresql-client na imagem Docker.';
      await this.recordEvent(null, 'restore_test_failed', BackupRestoreTestStatus.FAILED, msg);
      return this.buildResult(BackupRestoreTestStatus.FAILED, null, null, msg);
    }

    // Encontrar backup mais recente elegível
    const backupFile = await this.findLatestEligibleBackup();
    if (!backupFile) {
      const msg = 'Nenhum backup válido encontrado para teste de restauração.';
      await this.recordEvent(null, 'restore_test_skipped', BackupRestoreTestStatus.SKIPPED, msg);
      return this.buildResult(BackupRestoreTestStatus.SKIPPED, null, null, msg);
    }

    const { record, filePath } = backupFile;
    this.isRunning = true;
    const startedAt = new Date();
    const restoreRunId = crypto.randomUUID();
    const expectedChecksum = this.normalizeChecksum(record.checksumSha256);

    try {
      await this.restoreEvidenceService.createAttempt({
        backupRecordId: record.id,
        restoreRunId,
        expectedArtifactChecksumSha256: expectedChecksum,
        metadata: { triggeredBy },
      });
    } catch (err) {
      const safeMsg = this.safeguardError(err);
      this.isRunning = false;
      await this.recordEvent(record.id, 'restore_test_failed', BackupRestoreTestStatus.FAILED,
        `Restore evidence não pôde ser criada: ${safeMsg}`,
        { safeErrorCode: 'EVIDENCE_PERSIST_FAILED', restoreRunId });
      return this.buildResult(BackupRestoreTestStatus.FAILED, record, startedAt.toISOString(), safeMsg, 0, null);
    }

    await this.recordRepo.update(record.id, { restoreTestStatus: 'running' as any });
    await this.recordEvent(record.id, 'restore_test_started', BackupRestoreTestStatus.RUNNING,
      `Teste de restauração iniciado por ${triggeredBy}: ${record.fileName}`,
      { restoreRunId });

    const tempDbName = `restore_test_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    let tempDbCreated = false;

    try {
      const verifiedArtifact = await this.verifyArtifactBeforeRestore(record, filePath);
      const restoreStartedAt = new Date();
      await this.restoreEvidenceService.markPreVerified(restoreRunId, {
        checksumSha256: verifiedArtifact.preRestoreChecksumSha256,
        artifactSizeBytes: verifiedArtifact.artifactSizeBytes,
        artifactMtime: verifiedArtifact.artifactMtime,
        verifiedAt: restoreStartedAt,
        restoreStartedAt,
      });

      // Criar banco temporário via psql (compatível com PostgreSQL 15+)
      await this.execWithTimeout(
        'psql', ['-d', restoreUrl, '-c', `CREATE DATABASE "${tempDbName}"`, '--quiet'],
        this.getTimeoutMs(),
      );
      tempDbCreated = true;

      let sanityCounts: Record<string, number> | null = null;
      let restoreError: string | null = null;
      let restoreFailure: unknown = null;

      try {
        // Executar restore
        const consumedChecksum = await this.execRestoreCommand(filePath, record.fileName, restoreUrl, tempDbName);
        if (consumedChecksum !== verifiedArtifact.expectedChecksumSha256 || consumedChecksum !== verifiedArtifact.preRestoreChecksumSha256) {
          throw new RestoreEvidenceError(
            'Checksum consumido pelo restore diverge do checksum esperado',
            'CHECKSUM_MISMATCH',
            'mismatch',
            'mismatch',
          );
        }
        await this.restoreEvidenceService.markConsumedVerified(restoreRunId, {
          checksumSha256: consumedChecksum,
          verifiedAt: new Date(),
        });

        // Queries de sanidade
        sanityCounts = await this.runSanityQueries(restoreUrl, tempDbName);
      } catch (err) {
        restoreError = this.safeguardError(err);
        restoreFailure = err;
      } finally {
        // Cleanup SEMPRE — mesmo em erro
        if (tempDbCreated) await this.dropTempDb(restoreUrl, tempDbName);
      }

      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      if (restoreError) {
        await this.tryPersistEvidenceTerminal(restoreRunId, BackupRestoreTestStatus.FAILED, finishedAt, restoreFailure ?? restoreError);
        await this.persistTestResult(record, BackupRestoreTestStatus.FAILED, startedAt, finishedAt, durationMs, restoreError, null);
        await this.recordEvent(record.id, 'restore_test_failed', BackupRestoreTestStatus.FAILED,
          `Restore test falhou em ${durationMs}ms: ${restoreError}`,
          { durationMs, safeError: restoreError, restoreRunId });
        return this.buildResult(BackupRestoreTestStatus.FAILED, record, startedAt.toISOString(), restoreError, durationMs, null);
      }

      await this.restoreEvidenceService.markTerminal(restoreRunId, {
        restoreStatus: BackupRestoreTestStatus.PASSED,
        byteIdentityStatus: 'proven',
        restoreFinishedAt: finishedAt,
        metadata: { durationMs, sanityCounts },
      });
      await this.persistTestResult(record, BackupRestoreTestStatus.PASSED, startedAt, finishedAt, durationMs, null, sanityCounts);
      await this.recordEvent(record.id, 'restore_test_passed', BackupRestoreTestStatus.PASSED,
        `Restore test passou em ${durationMs}ms`,
        { durationMs, sanityCounts, restoreRunId });

      return this.buildResult(BackupRestoreTestStatus.PASSED, record, startedAt.toISOString(), null, durationMs, sanityCounts);

    } catch (outerErr) {
      const safeMsg = this.safeguardError(outerErr);
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      // Tentar cleanup emergencial
      try {
        if (tempDbCreated) await this.dropTempDb(restoreUrl, tempDbName);
      } catch (_) { /* ignorar */ }

      await this.tryPersistEvidenceTerminal(restoreRunId, BackupRestoreTestStatus.FAILED, finishedAt, outerErr);
      await this.persistTestResult(record, BackupRestoreTestStatus.FAILED, startedAt, finishedAt, durationMs, safeMsg, null);
      await this.recordEvent(record.id, 'restore_test_failed', BackupRestoreTestStatus.FAILED,
        `Restore test falhou com erro inesperado em ${durationMs}ms: ${safeMsg}`,
        { durationMs, safeError: safeMsg, restoreRunId });

      return this.buildResult(BackupRestoreTestStatus.FAILED, record, startedAt.toISOString(), safeMsg, durationMs, null);
    } finally {
      this.isRunning = false;
    }
  }

  // ─── validateRestoreUrlSafety ──────────────────────────────────────────────

  validateRestoreUrlSafety(restoreUrl: string): string | null {
    const prodDb = process.env.DB_DATABASE ?? 'pubsystem';
    const prodHost = process.env.DB_HOST ?? 'localhost';
    const prodPort = process.env.DB_PORT ?? '5432';
    const prodUser = process.env.DB_USER ?? 'pubuser';

    // Nunca deixar a URL de restore ser a URL principal de produção
    const databaseUrl = process.env.DATABASE_URL ?? '';
    if (databaseUrl && restoreUrl === databaseUrl) {
      return 'BACKUP_RESTORE_TEST_DATABASE_URL aponta para o banco de produção (DATABASE_URL)';
    }

    // Verificar se aponta para o mesmo banco/host/porta/user que produção
    try {
      const url = new URL(restoreUrl);
      const restoreHost = url.hostname;
      const restorePort = url.port || '5432';
      const restoreDbPath = url.pathname.replace(/^\//, '');
      const restoreUser = url.username;

      if (
        restoreHost === prodHost &&
        restorePort === prodPort &&
        restoreDbPath === prodDb &&
        restoreUser === prodUser
      ) {
        return 'BACKUP_RESTORE_TEST_DATABASE_URL aponta para o mesmo banco de produção (mesmo host/porta/banco/usuário)';
      }
    } catch {
      return 'BACKUP_RESTORE_TEST_DATABASE_URL inválida (não é uma URL PostgreSQL válida)';
    }

    return null;
  }

  // ─── findLatestEligibleBackup ──────────────────────────────────────────────

  private async findLatestEligibleBackup(): Promise<{ record: BackupRecord; filePath: string } | null> {
    const backupDir = process.env.BACKUP_DIR ?? '';
    if (!backupDir || !fs.existsSync(backupDir)) return null;

    const records = await this.recordRepo.find({
      where: {
        isEmpty: false,
        isReadable: true,
        integrityStatus: 'valid', // CORREÇÃO: Só usar backups com integridade válida
      },
      order: { lastModifiedAt: 'DESC' },
      take: 1,
    });

    if (!records.length) return null;

    const record = records[0];
    const filePath = await this.resolveSafeExistingBackupPath(backupDir, record.fileName);
    if (!filePath) return null;

    // Verificar tamanho máximo
    const maxBytes = this.getMaxSizeMb() * 1024 * 1024;
    const stat = fs.statSync(filePath);
    if (stat.size > maxBytes) {
      this.logger.warn(
        `Backup ${record.fileName} (${(stat.size / 1024 / 1024).toFixed(1)} MB) excede limite de ${this.getMaxSizeMb()} MB. Ignorando.`,
        'BackupRestoreTestService',
      );
      await this.recordEvent(record.id, 'restore_test_skipped', BackupRestoreTestStatus.SKIPPED,
        `Backup excede tamanho máximo (${(stat.size / 1024 / 1024).toFixed(1)} MB > ${this.getMaxSizeMb()} MB)`);
      return null;
    }

    return { record, filePath };
  }

  // ─── execRestoreCommand ────────────────────────────────────────────────────

  private async execRestoreCommand(
    filePath: string,
    fileName: string,
    restoreUrl: string,
    tempDbName: string,
  ): Promise<string> {
    const isGzip = fileName.endsWith('.sql.gz');
    const isDump = fileName.endsWith('.dump');
    const timeoutMs = this.getTimeoutMs();

    if (isDump) {
      // Custom format: usar pg_restore
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      return this.execRestoreFromControlledStream(
        'pg_restore',
        ['--no-owner', '--no-privileges', '-d', tempRestoreUrl],
        filePath,
        timeoutMs,
      );
    } else if (isGzip) {
      // Plain SQL gzipped: gunzip via pipe + psql
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      return this.execPipedRestoreGzip(filePath, tempRestoreUrl, timeoutMs);
    } else {
      // Plain SQL
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      return this.execRestoreFromControlledStream(
        'psql',
        [...PSQL_RESTORE_ARGS, '-d', tempRestoreUrl, '--quiet'],
        filePath,
        timeoutMs,
      );
    }
  }

  private async execRestoreFromControlledStream(
    cmd: string,
    args: string[],
    filePath: string,
    timeoutMs: number,
  ): Promise<string> {
    const child = childProcess.spawn(cmd, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    child.stderr?.on('data', (d: Buffer) => { void d; });
    const childResult = this.waitForChildSuccess(child, cmd);
    try {
      const checksum = await this.raceWriteWithChildFailure(
        this.writeFileToChildStdinAndHash(filePath, child.stdin, [child], timeoutMs),
        childResult,
      );
      await this.withChildTimeout(childResult, [child], timeoutMs);
      return checksum;
    } catch (err) {
      child.kill('SIGTERM');
      childResult.catch(() => undefined);
      throw err;
    }
  }

  private execPipedRestoreGzip(filePath: string, dbUrl: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const gunzip = childProcess.spawn('gunzip', ['-c'], { stdio: ['pipe', 'pipe', 'pipe'] });
      const psql = childProcess.spawn('psql', [...PSQL_RESTORE_ARGS, '-d', dbUrl, '--quiet'], { stdio: ['pipe', 'ignore', 'pipe'] });
      let settled = false;

      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };

      gunzip.stdout.pipe(psql.stdin);

      psql.stderr?.on('data', (d: Buffer) => { /* silencioso — não acumular em memória */ void d; });
      gunzip.stderr?.on('data', (d: Buffer) => { void d; });
      const gunzipResult = this.waitForChildSuccess(gunzip, 'gunzip');
      const psqlResult = this.waitForChildSuccess(psql, 'psql');
      const childFailure = Promise.all([
        gunzipResult,
        psqlResult,
      ]).then(() => undefined);

      this.raceWriteWithChildFailure(
        this.writeFileToChildStdinAndHash(filePath, gunzip.stdin, [gunzip, psql], timeoutMs),
        childFailure,
      )
        .then(async (checksum) => {
          await this.withChildTimeout(Promise.all([
            gunzipResult,
            psqlResult,
          ]).then(() => undefined), [gunzip, psql], timeoutMs);
          settle(() => resolve(checksum));
        })
        .catch(async (err) => {
          gunzip.kill('SIGTERM');
          psql.kill('SIGTERM');
          gunzipResult.catch(() => undefined);
          psqlResult.catch(() => undefined);
          settle(() => reject(err));
        });
    });
  }

  private async raceWriteWithChildFailure(
    writePromise: Promise<string>,
    childResult: Promise<void>,
  ): Promise<string> {
    const childFailure = childResult.then(
      () => new Promise<string>(() => undefined),
      (err) => Promise.reject(err),
    );
    return Promise.race([writePromise, childFailure]);
  }

  private async verifyArtifactBeforeRestore(record: BackupRecord, filePath: string): Promise<VerifiedArtifact> {
    const expectedChecksum = this.normalizeChecksum(record.checksumSha256);
    if (!expectedChecksum) {
      throw new RestoreEvidenceError(
        'Checksum esperado ausente para o backup selecionado',
        'EXPECTED_CHECKSUM_MISSING',
        'missing_checksum',
        'missing',
      );
    }
    if (!SHA256_HEX_RE.test(expectedChecksum)) {
      throw new RestoreEvidenceError(
        'Checksum esperado malformado para o backup selecionado',
        'EXPECTED_CHECKSUM_MALFORMED',
        'malformed_checksum',
        'inconsistent',
      );
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      throw new RestoreEvidenceError(
        'Artefato de backup indisponível para restore test',
        'ARTIFACT_MISSING',
        'artifact_missing',
        'unavailable',
      );
    }

    const actualSize = stat.size;
    const expectedSize = record.fileSizeBytes == null ? null : Number(record.fileSizeBytes);
    if (expectedSize !== null && Number.isFinite(expectedSize) && expectedSize !== actualSize) {
      throw new RestoreEvidenceError(
        'Tamanho atual do artefato diverge do BackupRecord',
        'SIZE_MISMATCH',
        'size_mismatch',
        'inconsistent',
      );
    }

    let preRestoreChecksum: string;
    try {
      preRestoreChecksum = await this.calculateFileSha256(filePath);
    } catch {
      throw new RestoreEvidenceError(
        'Falha ao calcular checksum pré-restore do artefato',
        'CHECKSUM_CALCULATION_FAILED',
        'hash_failed',
        'unavailable',
      );
    }

    if (preRestoreChecksum !== expectedChecksum) {
      throw new RestoreEvidenceError(
        'Checksum pré-restore diverge do checksum esperado',
        'CHECKSUM_MISMATCH',
        'mismatch',
        'mismatch',
      );
    }

    return {
      expectedChecksumSha256: expectedChecksum,
      preRestoreChecksumSha256: preRestoreChecksum,
      artifactSizeBytes: actualSize,
      artifactMtime: stat.mtime,
    };
  }

  private async resolveSafeExistingBackupPath(backupDir: string, fileName: string): Promise<string | null> {
    try {
      const backupRoot = await fs.promises.realpath(backupDir);
      const candidate = path.resolve(backupRoot, fileName);
      const realCandidate = await fs.promises.realpath(candidate);
      const relative = path.relative(backupRoot, realCandidate);
      if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
      return realCandidate;
    } catch {
      return null;
    }
  }

  private normalizeChecksum(value: string | null | undefined): string | null {
    if (!value) return null;
    return value.trim().toLowerCase();
  }

  private calculateFileSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk: Buffer) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  private writeFileToChildStdinAndHash(
    filePath: string,
    stdin: NodeJS.WritableStream,
    children: ChildProcess[],
    timeoutMs: number,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          for (const child of children) child.kill('SIGTERM');
          if (stream.closed) {
            reject(err);
          } else {
            stream.once('close', () => reject(err));
            stream.destroy();
          }
        }
      };

      const timer = setTimeout(() => {
        finish(new Error(`Timeout após ${Math.round(timeoutMs / 1000)}s no restore`));
      }, timeoutMs);

      stdin.on('error', () => {
        finish(new RestoreEvidenceError('Falha no stream de entrada do restore', 'STREAM_FAILED', 'unavailable', 'unavailable'));
      });

      stream.on('error', () => {
        finish(new RestoreEvidenceError('Falha ao ler artefato para restore', 'STREAM_FAILED', 'unavailable', 'unavailable'));
      });

      stream.on('data', (chunk: Buffer) => {
        hash.update(chunk);
        if (!stdin.write(chunk)) {
          stream.pause();
          stdin.once('drain', () => stream.resume());
        }
      });

      stream.on('end', () => {
        stdin.end(() => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(hash.digest('hex'));
        });
      });
    });
  }

  private waitForChildSuccess(child: ChildProcess, name: string): Promise<void> {
    return new Promise((resolve, reject) => {
      child.on('error', (err) => reject(new Error(`${name} erro: ${this.safeguardError(err)}`)));
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new RestoreEvidenceError(`${name} falhou (exit ${code})`, this.restoreProcessErrorCode(name), 'unavailable', 'unavailable'));
      });
    });
  }

  private restoreProcessErrorCode(name: string): RestoreEvidenceSafeErrorCode {
    return name === 'gunzip' ? 'DECOMPRESSION_FAILED' : 'RESTORE_PROCESS_FAILED';
  }

  private withChildTimeout<T>(promise: Promise<T>, children: ChildProcess[], timeoutMs: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        for (const child of children) child.kill('SIGTERM');
        reject(new Error(`Timeout após ${Math.round(timeoutMs / 1000)}s no restore`));
      }, timeoutMs);

      promise
        .then((value) => {
          clearTimeout(timer);
          resolve(value);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  private async persistEvidenceTerminal(
    restoreRunId: string,
    status: BackupRestoreTestStatus,
    finishedAt: Date,
    failure: unknown,
  ): Promise<void> {
    const err = this.toRestoreEvidenceError(failure);
    await this.restoreEvidenceService.markTerminal(restoreRunId, {
      restoreStatus: status,
      byteIdentityStatus: err.byteIdentityStatus,
      restoreFinishedAt: finishedAt,
      safeErrorCode: err.safeErrorCode,
      metadata: { safeError: this.safeguardError(err) },
    });
  }

  private async tryPersistEvidenceTerminal(
    restoreRunId: string,
    status: BackupRestoreTestStatus,
    finishedAt: Date,
    failure: unknown,
  ): Promise<void> {
    try {
      await this.persistEvidenceTerminal(restoreRunId, status, finishedAt, failure);
    } catch (err) {
      this.logger.warn(`Falha ao persistir evidence terminal: ${this.safeguardError(err)}`, 'BackupRestoreTestService');
    }
  }

  private toRestoreEvidenceError(err: unknown): RestoreEvidenceError {
    if (err instanceof RestoreEvidenceError) return err;
    if (err instanceof BackupRestoreEvidencePersistenceError) {
      return new RestoreEvidenceError(
        err.message,
        err.safeErrorCode,
        err.verificationStatus,
        err.byteIdentityStatus,
      );
    }
    const message = typeof err === 'string' ? err : this.safeguardError(err);
    if (message.includes('Tabelas essenciais ausentes')) {
      return new RestoreEvidenceError(message, 'SANITY_CHECK_FAILED', 'consumed_verified', 'inconsistent');
    }
    return new RestoreEvidenceError(message, 'RESTORE_PROCESS_FAILED', 'unavailable', 'unavailable');
  }

  // ─── runSanityQueries ─────────────────────────────────────────────────────

  private async runSanityQueries(restoreUrl: string, tempDbName: string): Promise<Record<string, number>> {
    const tempUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
    const counts: Record<string, number> = {};

    // SELECT 1 para verificar conectividade básica
    await this.execWithTimeout('psql', ['-d', tempUrl, '-c', 'SELECT 1', '--quiet', '-t'], 15_000);

    for (const table of ESSENTIAL_TABLES) {
      try {
        const result = await this.execGetOutput(
          'psql',
          ['-d', tempUrl, '-c', `SELECT COUNT(*) FROM "${table}"`, '-t', '--quiet'],
          30_000,
        );
        const count = parseInt(result.trim(), 10);
        counts[table] = isNaN(count) ? 0 : count;
      } catch {
        // Tabela não existe ou falhou — marcar como -1
        counts[table] = -1;
      }
    }

    // Verificar se tabelas essenciais existem (count >= 0)
    const missingTables = ESSENTIAL_TABLES.filter((t) => counts[t] === -1);
    if (missingTables.length > 0) {
      throw new Error(`Tabelas essenciais ausentes no banco restaurado: ${missingTables.join(', ')}`);
    }

    return counts;
  }

  // ─── dropTempDb ───────────────────────────────────────────────────────────

  private async dropTempDb(restoreUrl: string, tempDbName: string): Promise<void> {
    try {
      await this.execWithTimeout(
        'psql',
        ['-d', restoreUrl, '-c', `DROP DATABASE IF EXISTS "${tempDbName}"`, '--quiet'],
        30_000,
      );
      this.logger.log(`Banco temporário removido: ${tempDbName}`, 'BackupRestoreTestService');
    } catch (err) {
      this.logger.warn(`Falha ao remover banco temporário ${tempDbName}: ${this.safeguardError(err)}`, 'BackupRestoreTestService');
    }
  }

  // ─── Helpers utilitários ──────────────────────────────────────────────────

  private buildTempDbUrl(baseUrl: string, dbName: string): string {
    try {
      const url = new URL(baseUrl);
      url.pathname = `/${dbName}`;
      return url.toString();
    } catch {
      return baseUrl;
    }
  }

  private checkPsqlAvailable(): Promise<boolean> {
    return new Promise((resolve) => {
      childProcess.execFile('psql', ['--version'], (err) => resolve(!err));
    });
  }

  private execWithTimeout(cmd: string, args: string[], timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = childProcess.execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (err) => {
        if (err) {
          reject(new Error(`${cmd} falhou: ${this.safeguardError(err)}`));
        } else {
          resolve();
        }
      });
      child.stderr?.on('data', (d: Buffer) => {
        const msg = d.toString().trim();
        if (msg) this.logger.debug(`${cmd} stderr: ${msg.substring(0, 200)}`, 'BackupRestoreTestService');
      });
    });
  }

  private execGetOutput(cmd: string, args: string[], timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      childProcess.execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) reject(new Error(`${cmd} falhou: ${this.safeguardError(err)}`));
        else resolve(stdout);
      });
    });
  }

  safeguardError(err: unknown): string {
    if (!(err instanceof Error)) return 'Erro inesperado no restore test';
    const msg = err.message ?? '';
    // Mascarar connection strings, senhas e paths internos
    return msg
      .replace(/postgresql:\/\/[^\s]*/gi, '[DB_URL_MASKED]')
      .replace(/postgres:\/\/[^\s]*/gi, '[DB_URL_MASKED]')
      .replace(/PGPASSWORD=[^\s]*/g, '[PGPASSWORD_MASKED]')
      .replace(/password=[^\s&]*/gi, '[PASSWORD_MASKED]')
      .replace(/\/app\/[^\s]*/g, '[PATH_MASKED]')
      .replace(/\/home\/[^\s]*/g, '[PATH_MASKED]')
      .replace(/\/var\/[^\s]*/g, '[PATH_MASKED]')
      .substring(0, 500);
  }

  private async persistTestResult(
    record: BackupRecord,
    status: BackupRestoreTestStatus,
    startedAt: Date,
    finishedAt: Date,
    durationMs: number,
    safeError: string | null,
    sanityCounts: Record<string, number> | null,
  ): Promise<void> {
    const prevMeta = { ...(record.metadata ?? {}) };

    // Limpar sempre campos do teste anterior para evitar que erro antigo
    // sobreviva no JSONB quando o novo teste passou sem erro.
    delete prevMeta['restoreTestSafeError'];
    delete prevMeta['restoreTestSanityCounts'];

    const meta: Record<string, unknown> = {
      ...prevMeta,
      restoreTestStartedAt: startedAt.toISOString(),
      restoreTestDurationMs: durationMs,
      ...(safeError ? { restoreTestSafeError: safeError } : {}),
      ...(sanityCounts ? { restoreTestSanityCounts: sanityCounts } : {}),
    };

    await this.recordRepo.update(record.id, {
      restoreTestStatus: status as any,
      lastRestoreTestAt: finishedAt,
      metadata: meta,
    });
  }

  private async recordEvent(
    backupRecordId: string | null,
    eventType: string,
    status: BackupRestoreTestStatus | string,
    message: string,
    details?: Record<string, unknown>,
  ): Promise<void> {
    const event = this.eventRepo.create({
      backupRecordId,
      eventType,
      status,
      message: message.substring(0, 5000),
      details: details ? (sanitizeAuditData(details) as Record<string, unknown>) : null,
    });
    await this.eventRepo.save(event);
  }

  private buildResult(
    status: BackupRestoreTestStatus,
    record: BackupRecord | null,
    startedAt: string | null,
    safeError?: string | null,
    durationMs?: number | null,
    sanityCounts?: Record<string, number> | null,
  ): RestoreTestResult {
    return {
      status,
      backupFileName: record?.fileName ?? null,
      backupSizeBytes: record?.fileSizeBytes ?? null,
      startedAt,
      finishedAt: null,
      durationMs: durationMs ?? null,
      safeErrorMessage: safeError ?? null,
      sanityCounts: sanityCounts ?? null,
    };
  }
}
