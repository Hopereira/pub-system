import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { sanitizeAuditData } from '../audit/helpers/sanitize-audit-data.helper';
import { GlobalBackupArchiveStore } from './global-backup-archive.store';

const PSQL_STRICT_ARGS = ['-v', 'ON_ERROR_STOP=1'];

export enum BackupRestoreTestStatus {
  NOT_CONFIGURED = 'not_configured',
  NOT_TESTED = 'not_tested',
  DISABLED = 'disabled',
  RUNNING = 'running',
  PASSED = 'passed',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

export interface RestoreTestResult {
  status: BackupRestoreTestStatus;
  restoreStatus: 'unknown' | 'not_run' | 'passed' | 'failed';
  cleanupStatus: 'unknown' | 'not_run' | 'passed' | 'failed';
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

@Injectable()
export class BackupRestoreTestService {
  private readonly logger = new Logger(BackupRestoreTestService.name);
  private isRunning = false;

  constructor(
    @InjectRepository(BackupRecord)
    private readonly recordRepo: Repository<BackupRecord>,
    @InjectRepository(BackupValidationEvent)
    private readonly eventRepo: Repository<BackupValidationEvent>,
    @Optional() private readonly globalArchiveStore?: GlobalBackupArchiveStore,
  ) {}

  // ─── isEnabled ────────────────────────────────────────────────────────────

  isEnabled(): boolean {
    return process.env.BACKUP_RESTORE_TEST_ENABLED === 'true';
  }

  getRestoreDbUrl(): string {
    return process.env.BACKUP_RESTORE_TEST_DATABASE_URL ?? '';
  }

  isConfigured(): boolean {
    return this.isEnabled() && Boolean(this.getRestoreDbUrl());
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
      if (lastRecord?.restoreTestStatus === BackupRestoreTestStatus.RUNNING) {
        const meta = lastRecord.metadata as Record<string, unknown> | null;
        return this.buildResult(
          BackupRestoreTestStatus.RUNNING,
          lastRecord,
          (meta?.restoreTestStartedAt as string) ?? null,
        );
      }
      return this.buildResult(BackupRestoreTestStatus.NOT_TESTED, null, null);
    }

    const meta = lastRecord.metadata as Record<string, unknown> | null;
    const currentStatus = lastRecord.restoreTestStatus as BackupRestoreTestStatus;
    const restoreStatus = this.readPhaseStatus(meta?.restoreTestRestoreStatus);
    const cleanupStatus = this.readPhaseStatus(meta?.restoreTestCleanupStatus);
    const resultStatus = currentStatus === BackupRestoreTestStatus.PASSED
      ? restoreStatus === 'failed' || cleanupStatus === 'failed'
        ? BackupRestoreTestStatus.FAILED
        : restoreStatus === 'passed' && cleanupStatus === 'passed'
          ? BackupRestoreTestStatus.PASSED
          : BackupRestoreTestStatus.NOT_TESTED
      : currentStatus;
    return {
      status: resultStatus,
      backupFileName: lastRecord.fileName,
      backupSizeBytes: lastRecord.fileSizeBytes,
      startedAt: (meta?.restoreTestStartedAt as string) ?? null,
      finishedAt: lastRecord.lastRestoreTestAt.toISOString(),
      durationMs: (meta?.restoreTestDurationMs as number) ?? null,
      // Nunca retornar erro antigo quando o status atual é passed — dados legados no JSONB
      // podem conter restoreTestSafeError de execução anterior à correção do persistTestResult.
      safeErrorMessage: currentStatus === BackupRestoreTestStatus.PASSED
        ? resultStatus === BackupRestoreTestStatus.FAILED
          ? 'A restauração ou a limpeza do banco temporário falhou.'
          : null
        : (meta?.restoreTestSafeError as string) ?? null,
      // Older records do not prove whether cleanup was verified; keep their
      // phase status unknown instead of inferring successful cleanup.
      restoreStatus,
      cleanupStatus,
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
      let backupFile: { record: BackupRecord; filePath: string; temporaryDirectory?: string } | null;
      try {
        backupFile = await this.findLatestEligibleBackup();
      } catch (err) {
        const safeMessage = this.safeguardError(err);
        await this.recordEvent(null, 'restore_test_failed', BackupRestoreTestStatus.FAILED, `Backup global não pôde ser lido e validado: ${safeMessage}`);
        return this.buildResult(BackupRestoreTestStatus.FAILED, null, null, safeMessage);
      }
    if (!backupFile) {
      const msg = 'Nenhum backup válido encontrado para teste de restauração.';
      await this.recordEvent(null, 'restore_test_skipped', BackupRestoreTestStatus.SKIPPED, msg);
      return this.buildResult(BackupRestoreTestStatus.SKIPPED, null, null, msg);
    }

      const { record, filePath, temporaryDirectory } = backupFile;
    this.isRunning = true;
    const startedAt = new Date();
    const tempDbName = `restore_test_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    let tempDbCreateAttempted = false;
    let restoreStatus: 'not_run' | 'passed' | 'failed' = 'not_run';
    let cleanupStatus: 'not_run' | 'passed' | 'failed' = 'not_run';
    let restoreError: string | null = null;
    let cleanupError: string | null = null;
    try {
      await this.recordRepo.update(record.id, { restoreTestStatus: 'running' as any });
      await this.recordEvent(record.id, 'restore_test_started', BackupRestoreTestStatus.RUNNING,
        `Teste de restauração iniciado por ${triggeredBy}: ${record.fileName}`);

      // Criar banco temporário via psql (compatível com PostgreSQL 15+)
      // The command may time out after PostgreSQL created the database, so
      // remember the attempt and clean up its generated name on any failure.
      tempDbCreateAttempted = true;
      await this.execWithTimeout(
        'psql', ['-d', restoreUrl, '-c', `CREATE DATABASE "${tempDbName}"`, '--quiet'],
        this.getTimeoutMs(),
      );

      let sanityCounts: Record<string, number> | null = null;

      try {
        // Executar restore
        await this.execRestoreCommand(filePath, record.fileName, restoreUrl, tempDbName);

        // Queries de sanidade
        sanityCounts = await this.runSanityQueries(restoreUrl, tempDbName);
        restoreStatus = 'passed';
      } catch (err) {
        restoreStatus = 'failed';
        restoreError = this.safeguardError(err);
      }

      try {
        // Cleanup is an independent phase: a restore is not operationally
        // successful until the disposable database is confirmed removed.
        cleanupStatus = 'failed';
        await this.dropTempDb(restoreUrl, tempDbName);
        tempDbCreateAttempted = false;
        cleanupStatus = 'passed';
      } catch (err) {
        cleanupStatus = 'failed';
        cleanupError = this.safeguardError(err);
      }

      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      if (restoreError || cleanupError) {
        const safeError = this.combinePhaseErrors(restoreError, cleanupError);
        await this.persistTestResult(
          record, BackupRestoreTestStatus.FAILED, startedAt, finishedAt, durationMs,
          safeError, restoreError ? null : sanityCounts, restoreStatus, cleanupStatus,
        );
        await this.recordEvent(record.id, 'restore_test_failed', BackupRestoreTestStatus.FAILED,
          `Restore test incompleto em ${durationMs}ms: ${safeError}`,
          { durationMs, safeError, restoreStatus, cleanupStatus });
        return this.buildResult(
          BackupRestoreTestStatus.FAILED, record, startedAt.toISOString(), safeError,
          durationMs, restoreError ? null : sanityCounts, restoreStatus, cleanupStatus,
        );
      }

      await this.persistTestResult(record, BackupRestoreTestStatus.PASSED, startedAt, finishedAt, durationMs, null, sanityCounts, restoreStatus, cleanupStatus);
      await this.recordEvent(record.id, 'restore_test_passed', BackupRestoreTestStatus.PASSED,
        `Restore test passou em ${durationMs}ms`,
        { durationMs, sanityCounts });

      return this.buildResult(BackupRestoreTestStatus.PASSED, record, startedAt.toISOString(), null, durationMs, sanityCounts, restoreStatus, cleanupStatus);

    } catch (outerErr) {
      const safeMsg = this.safeguardError(outerErr);
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      // Tentar cleanup emergencial
      let cleanupError: string | null = null;
      if (tempDbCreateAttempted) {
        cleanupStatus = 'failed';
        try {
          await this.dropTempDb(restoreUrl, tempDbName);
          tempDbCreateAttempted = false;
          cleanupStatus = 'passed';
          cleanupError = null;
        } catch (cleanupErr) {
          cleanupError = this.safeguardError(cleanupErr);
        }
      }
      const phaseErrors = this.combinePhaseErrors(restoreError, cleanupError);
      const safeError = phaseErrors
        ? `${phaseErrors}; fluxo: ${safeMsg.substring(0, 150)}`.substring(0, 500)
        : safeMsg;

      try {
        await this.persistTestResult(record, BackupRestoreTestStatus.FAILED, startedAt, finishedAt, durationMs, safeError, null, restoreStatus, cleanupStatus);
      } catch (persistErr) {
        const safePersistError = this.safeguardError(persistErr);
        this.logger.error(`Falha ao persistir resultado FAILED do restore test: ${safePersistError}`, 'BackupRestoreTestService');
      }
      try {
        await this.recordEvent(record.id, 'restore_test_failed', BackupRestoreTestStatus.FAILED,
          `Restore test falhou com erro inesperado em ${durationMs}ms: ${safeError}`,
          { durationMs, safeError, restoreStatus, cleanupStatus });
      } catch (eventErr) {
        const safeEventError = this.safeguardError(eventErr);
        this.logger.error(`Falha ao registrar evento FAILED do restore test: ${safeEventError}`, 'BackupRestoreTestService');
      }

      return this.buildResult(BackupRestoreTestStatus.FAILED, record, startedAt.toISOString(), safeError, durationMs, null, restoreStatus, cleanupStatus);
    } finally {
      this.isRunning = false;
        if (temporaryDirectory) {
          try { fs.rmSync(temporaryDirectory, { recursive: true, force: true }); }
          catch (err) { this.logger.warn(`Falha ao remover workspace temporário do restore global: ${this.safeguardError(err)}`, 'BackupRestoreTestService'); }
        }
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

  private async findLatestEligibleBackup(): Promise<{ record: BackupRecord; filePath: string; temporaryDirectory?: string } | null> {
    const backupDir = process.env.BACKUP_DIR ?? '';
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
    const archiveMetadata = record.metadata?.globalBackupArchive as { status?: unknown } | undefined;
    if (record.backupRunId && record.checksumSha256 && archiveMetadata?.status === 'PUBLISHED' && this.globalArchiveStore) {
      const materialized = await this.globalArchiveStore.materializeDatabaseBackup(record.backupRunId, record.fileName, record.checksumSha256);
      const maxBytes = this.getMaxSizeMb() * 1024 * 1024;
      const stat = fs.statSync(materialized.filePath);
      if (stat.size > maxBytes) {
        fs.rmSync(materialized.temporaryDirectory, { recursive: true, force: true });
        this.logger.warn(`Backup ${record.fileName} (${(stat.size / 1024 / 1024).toFixed(1)} MB) excede limite de ${this.getMaxSizeMb()} MB. Ignorando.`, 'BackupRestoreTestService');
        await this.recordEvent(record.id, 'restore_test_skipped', BackupRestoreTestStatus.SKIPPED,
          `Backup excede tamanho máximo (${(stat.size / 1024 / 1024).toFixed(1)} MB > ${this.getMaxSizeMb()} MB)`);
        return null;
      }
      return { record, filePath: materialized.filePath, temporaryDirectory: materialized.temporaryDirectory };
    }
    if (!backupDir || !fs.existsSync(backupDir)) return null;
    const filePath = path.join(backupDir, record.fileName);
    if (!fs.existsSync(filePath)) return null;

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
  ): Promise<void> {
    const isGzip = fileName.endsWith('.sql.gz');
    const isDump = fileName.endsWith('.dump');
    const timeoutMs = this.getTimeoutMs();

    if (isDump) {
      // Custom format: usar pg_restore
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      await this.execWithTimeout(
        'pg_restore',
        ['--no-owner', '--no-privileges', '-d', tempRestoreUrl, filePath],
        timeoutMs,
      );
    } else if (isGzip) {
      // Plain SQL gzipped: gunzip via pipe + psql
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      await this.execPipedRestoreGzip(filePath, tempRestoreUrl, timeoutMs);
    } else {
      // Plain SQL
      const tempRestoreUrl = this.buildTempDbUrl(restoreUrl, tempDbName);
      await this.execWithTimeout(
        'psql',
        ['-d', tempRestoreUrl, ...PSQL_STRICT_ARGS, '-f', filePath, '--quiet'],
        timeoutMs,
      );
    }
  }

  private execPipedRestoreGzip(filePath: string, dbUrl: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const { spawn } = require('child_process');
      const gunzip = spawn('gunzip', ['-c', filePath]);
      const psql = spawn('psql', ['-d', dbUrl, ...PSQL_STRICT_ARGS, '--quiet']);
      let promiseSettled = false;
      let cleanupRequested = false;
      let firstError: Error | null = null;
      let gunzipClosed = false;
      let psqlClosed = false;
      let gunzipExitCode: number | null = null;
      let psqlExitCode: number | null = null;
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;

      const finish = () => {
        if (promiseSettled || !cleanupRequested) return;
        if (!gunzipClosed || !psqlClosed) return;

        promiseSettled = true;
        clearTimeout(timer);
        if (cleanupTimer) clearTimeout(cleanupTimer);

        if (firstError) reject(firstError);
        else if (gunzipExitCode !== 0) reject(new Error(`gunzip falhou (exit ${gunzipExitCode ?? 'desconhecido'})`));
        else if (psqlExitCode !== 0) reject(new Error(`Restore falhou (exit ${psqlExitCode ?? 'desconhecido'})`));
        else resolve();
      };

      const stopChildren = () => {
        gunzip.stdout?.unpipe(psql.stdin);
        if (psql.stdin && !psql.stdin.destroyed) psql.stdin.destroy();
        if (!gunzipClosed) gunzip.kill('SIGTERM');
        if (!psqlClosed) psql.kill('SIGTERM');

        // A child can fail to emit close after kill. Do not leave the restore
        // promise pending forever, but give both children time to report close.
        if (!cleanupTimer) {
          cleanupTimer = setTimeout(() => {
            gunzipClosed = true;
            psqlClosed = true;
            finish();
          }, 1_000);
        }
      };

      const fail = (err: Error) => {
        if (!firstError) firstError = err;
        cleanupRequested = true;
        stopChildren();
        finish();
      };

      gunzip.stdout.pipe(psql.stdin);

      const timer = setTimeout(() => {
        fail(new Error(`Timeout após ${Math.round(timeoutMs / 1000)}s no restore`));
      }, timeoutMs);

      psql.stderr.on('data', (d: Buffer) => { /* silencioso — não acumular em memória */ void d; });
      gunzip.stderr.on('data', (d: Buffer) => { void d; });

      psql.stdin.on('error', (err: Error & { code?: string }) => {
        // EPIPE/ERR_STREAM_DESTROYED after psql has already failed is a
        // consequence of the producer writing to a closed stdin. It must be
        // observed, but must not replace the original psql failure.
        if (psqlClosed && firstError) return;
        fail(new Error(`psql stdin erro: ${err.message}`));
      });

      psql.on('close', (code: number | null) => {
        psqlClosed = true;
        psqlExitCode = code;
        if (code !== 0) {
          fail(new Error(`Restore falhou (exit ${code ?? 'desconhecido'})`));
        } else if (!gunzipClosed) {
          fail(new Error('Restore falhou: psql encerrou antes do gunzip'));
        } else {
          cleanupRequested = true;
          finish();
        }
      });

      gunzip.on('close', (code: number | null) => {
        gunzipClosed = true;
        gunzipExitCode = code;
        if (code !== 0) {
          fail(new Error(`gunzip falhou (exit ${code ?? 'desconhecido'})`));
        } else if (psqlClosed && psqlExitCode === 0) {
          cleanupRequested = true;
          finish();
        }
      });

      gunzip.on('error', (err: Error) => { fail(new Error(`gunzip erro: ${err.message}`)); });
      psql.on('error', (err: Error) => { fail(new Error(`psql erro: ${err.message}`)); });
    });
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
      const safeError = this.safeguardError(err);
      this.logger.warn(`Falha ao remover banco temporário ${tempDbName}: ${safeError}`, 'BackupRestoreTestService');
      throw new Error(`Falha ao remover banco temporário: ${safeError}`);
    }
  }

  private combinePhaseErrors(
    restoreError: string | null,
    cleanupError: string | null,
    primaryPhase = 'Restore',
  ): string | null {
    if (restoreError && cleanupError) {
      return `${primaryPhase}: ${restoreError.substring(0, 220)}; limpeza: ${cleanupError.substring(0, 220)}`;
    }
    return restoreError ?? cleanupError;
  }

  private readPhaseStatus(value: unknown): 'unknown' | 'not_run' | 'passed' | 'failed' {
    return value === 'passed' || value === 'failed' || value === 'not_run' ? value : 'unknown';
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
      execFile('psql', ['--version'], (err) => resolve(!err));
    });
  }

  private execWithTimeout(cmd: string, args: string[], timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (err) => {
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
      execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout) => {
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
    restoreStatus: 'unknown' | 'not_run' | 'passed' | 'failed' = 'not_run',
    cleanupStatus: 'unknown' | 'not_run' | 'passed' | 'failed' = 'not_run',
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
      restoreTestRestoreStatus: restoreStatus,
      restoreTestCleanupStatus: cleanupStatus,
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
    restoreStatus: 'not_run' | 'passed' | 'failed' = 'not_run',
    cleanupStatus: 'not_run' | 'passed' | 'failed' = 'not_run',
  ): RestoreTestResult {
    return {
      status,
      restoreStatus,
      cleanupStatus,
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
