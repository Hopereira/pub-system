import { NestFactory } from '@nestjs/core';
import { C3_BACKUP_ENV_KEYS, C3BackupEnvironmentError, validateC3BackupEnvironment } from './c3-backup-environment';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupOrigin } from '../modulos/backup-monitor/entities/backup-record.entity';
import { DataSource } from 'typeorm';
import { HttpException } from '@nestjs/common';

type CliApp = {
  get<T>(token: unknown): T;
  close(): Promise<void>;
};

type Bootstrap = () => Promise<CliApp>;

const diagnosticsEnabled = process.env.BACKUP_CLI_DIAGNOSTICS === 'true';
const diagnosticsStartedAt = process.hrtime.bigint();

function diagnosticMarker(marker: string, details?: string): void {
  if (!diagnosticsEnabled) return;
  const elapsedMs = Number(process.hrtime.bigint() - diagnosticsStartedAt) / 1_000_000;
  process.stderr.write(`C3_DIAG ${marker} +${elapsedMs.toFixed(1)}ms${details ? ` ${details}` : ''}\n`);
}

type C3DiagnosticPhase = 'BOOTSTRAP' | 'PRE_BACKUP' | 'POST_BACKUP';
const OPERATIONAL_CODES = new Set([
  'BACKUP_DIR_NOT_WRITABLE', 'BACKUP_DIR_NOT_FOUND', 'BACKUP_DIR_NOT_CONFIGURED',
  'PG_DUMP_NOT_FOUND', 'DUMP_FAILED', 'BACKUP_FAILED', 'BACKUP_EMPTY_FILE',
  'BACKUP_INVALID_GZIP', 'BACKUP_CHECKSUM_FAILED',
  'DATABASE_CONFIGURATION_FAILED', 'PG_DUMP_VERSION_CHECK_FAILED', 'PG_DUMP_VERSION_INCOMPATIBLE',
  'COVERAGE_BATCH_CREATE_FAILED', 'BATCH_IMMUTABLE', 'TENANT_MEMBERSHIP_CAPTURE_FAILED',
  'MEMBERSHIP_LIMIT_EXCEEDED', 'PG_DUMP_EXECUTION_FAILED',
  'GZIP_PIPELINE_FAILED', 'ARTIFACT_VALIDATION_FAILED', 'ARTIFACT_CHECKSUM_FAILED',
  'ARTIFACT_CHECKSUM_MISMATCH', 'MANIFEST_COUNT_MISMATCH', 'MANIFEST_HASH_MISMATCH',
  'EXPORTER_DISCONNECTED', 'ARTIFACT_HASH_FAILED',
  'ARTIFACT_PUBLICATION_FAILED', 'BACKUP_RECORD_PERSISTENCE_FAILED', 'MEMBERSHIP_PERSISTENCE_FAILED',
  'GCS_PUBLICATION_FAILED', 'GCS_READBACK_FAILED', 'FINAL_VERIFICATION_FAILED',
  'SNAPSHOT_EXPORT_FAILED', 'MEMBERSHIP_CAPTURE_FAILED', 'MEMBERSHIP_PERSIST_FAILED',
  'BACKUP_RECORD_BIND_FAILED', 'C3_GLOBAL_ARCHIVE_REQUIRED',
]);
const SAFE_IDENTIFIERS = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
const ENV_KEY_SET = new Set<string>(C3_BACKUP_ENV_KEYS);
const SAFE_CATEGORIES = new Set([
  'ENV_VALIDATION', 'DEPENDENCY_INJECTION', 'DATABASE', 'CONNECTION', 'BOOTSTRAP', 'C3_OPERATION', 'UNAVAILABLE',
]);

function safeIdentifier(value: unknown): string | null {
  return typeof value === 'string' && SAFE_IDENTIFIERS.test(value) ? value : null;
}

function safeErrorCode(error: unknown): string {
  if (error instanceof HttpException) {
    try {
      const response = error.getResponse();
      const responseCode = typeof response === 'object' && response !== null && 'code' in response
        ? (response as { code?: unknown }).code
        : undefined;
      return typeof responseCode === 'string' && OPERATIONAL_CODES.has(responseCode)
        ? responseCode
        : 'UNAVAILABLE';
    } catch {
      return 'UNAVAILABLE';
    }
  }
  const candidate = error as { code?: unknown } | null;
  const code = candidate?.code;
  return typeof code === 'string' && OPERATIONAL_CODES.has(code) ? code : 'UNAVAILABLE';
}

function diagnosticCategory(error: unknown, phase: C3DiagnosticPhase): string {
  if (phase === 'POST_BACKUP') return 'C3_OPERATION';
  if (error instanceof C3BackupEnvironmentError) return 'ENV_VALIDATION';
  const candidate = error as { name?: unknown; code?: unknown } | null;
  const name = typeof candidate?.name === 'string' ? candidate.name : '';
  const code = typeof candidate?.code === 'string' ? candidate.code : '';
  if (/UnknownDependencies|UndefinedDependency|CircularDependency/.test(name)) return 'DEPENDENCY_INJECTION';
  if (/ECONN|ETIMEDOUT|EHOST|ENOTFOUND/.test(code)) return 'CONNECTION';
  if (/QueryFailed|EntityMetadata|DataSource/.test(name) || /^42[A-Z0-9]{3}$/.test(code)) return 'DATABASE';
  return 'BOOTSTRAP';
}

function safeFrames(error: unknown): Array<{ function: string; file: string; line: number }> {
  const candidate = error as { stack?: unknown } | null;
  if (typeof candidate?.stack !== 'string') return [];
  const frames: Array<{ function: string; file: string; line: number }> = [];
  for (const line of candidate.stack.split('\n').slice(1)) {
    const match = /^\s*at ([A-Za-z_$][A-Za-z0-9_.$<>-]{0,127}) \((\/app\/(?:dist\/src|node_modules\/@nestjs\/(?:core|common|config|typeorm))\/[A-Za-z0-9_./-]+\.js):(\d+):\d+\)$/.exec(line);
    if (!match) continue;
    const file = match[2].replace(/^\/app\//, '');
    if (file.split('/').some((part) => part === '..')) continue;
    const frameLine = Number(match[3]);
    if (!Number.isSafeInteger(frameLine) || frameLine < 1 || frameLine > 999999) continue;
    frames.push({ function: match[1], file, line: frameLine });
    if (frames.length === 6) break;
  }
  return frames;
}

export function formatC3BootstrapDiagnostic(error: unknown, phase: C3DiagnosticPhase = 'BOOTSTRAP'): string {
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    providerName?: unknown;
    moduleName?: unknown;
  } | null;
  const rawName = typeof candidate?.name === 'string' ? candidate.name : 'Error';
  const exceptionName = SAFE_IDENTIFIERS.test(rawName) ? rawName : 'Error';
  const code = safeErrorCode(error);
  const environmentKeys = error instanceof C3BackupEnvironmentError
    ? [...new Set(error.invalidKeys.filter((key) => ENV_KEY_SET.has(key)))].sort().slice(0, C3_BACKUP_ENV_KEYS.length)
    : [];
  const provider = safeIdentifier(candidate?.providerName);
  const module = safeIdentifier(candidate?.moduleName);
  const diagnostic = {
    version: 1,
    phase,
    category: SAFE_CATEGORIES.has(diagnosticCategory(error, phase)) ? diagnosticCategory(error, phase) : 'UNAVAILABLE',
    exceptionName,
    code,
    environmentKeys,
    provider,
    module,
    frames: safeFrames(error),
  };
  const serialized = JSON.stringify(diagnostic);
  return `C3_DIAGNOSTIC=${serialized.length <= 3072 ? serialized : JSON.stringify({
    version: 1, phase, category: diagnostic.category, exceptionName, code, environmentKeys, provider, module, frames: [],
  })}`;
}

function diagnosticFailure(error: unknown, phase: C3DiagnosticPhase = 'BOOTSTRAP'): void {
  if (!diagnosticsEnabled) return;
  process.stderr.write(`${formatC3BootstrapDiagnostic(error, phase)}\n`);
  const candidate = error as { name?: unknown; code?: unknown } | null;
  const name = typeof candidate?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(candidate.name)
    ? candidate.name
    : 'Error';
  const code = safeErrorCode(error);
  process.stderr.write(`C3_FAILURE name=${name} code=${code} phase=${phase}\n`);
}

function activeHandleTypes(): string {
  if (!diagnosticsEnabled) return '';
  const diagnosticProcess = process as NodeJS.Process & {
    _getActiveHandles?: () => unknown[];
    _getActiveRequests?: () => unknown[];
  };
  const handles = diagnosticProcess._getActiveHandles?.() ?? [];
  const requests = diagnosticProcess._getActiveRequests?.() ?? [];
  const counts = new Map<string, number>();
  const socketPorts = new Map<number, number>();
  for (const handle of handles) {
    const type = handle?.constructor?.name ?? 'Unknown';
    counts.set(type, (counts.get(type) ?? 0) + 1);
    if (type === 'Socket' && typeof (handle as { remotePort?: unknown }).remotePort === 'number') {
      const port = (handle as { remotePort: number }).remotePort;
      socketPorts.set(port, (socketPorts.get(port) ?? 0) + 1);
    }
  }
  const handleSummary = [...counts.entries()].map(([type, count]) => `${type}x${count}`).join(',') || 'none';
  const socketSummary = [...socketPorts.entries()].map(([port, count]) => `${port}x${count}`).join(',');
  return `handles=${handleSummary}${socketSummary ? ` socketPorts=${socketSummary}` : ''} requests=${requests.length}`;
}

function registerDiagnosticLifecycle(): void {
  if (!diagnosticsEnabled) return;
  process.once('uncaughtExceptionMonitor', (error) => diagnosticFailure(error, 'BOOTSTRAP'));
  process.once('beforeExit', () => diagnosticMarker('BEFORE_EXIT', activeHandleTypes()));
  process.once('exit', (code) => diagnosticMarker('EXIT', `code=${code}`));
}

async function emitPostCloseDiagnostics(): Promise<void> {
  if (!diagnosticsEnabled) return;
  await new Promise((resolve) => setTimeout(resolve, 250));
  diagnosticMarker('POST_CLOSE_T250', activeHandleTypes());
}

async function defaultBootstrap(): Promise<CliApp> {
  validateC3BackupEnvironment(process.env);
  const { C3BackupModule } = await import('./c3-backup.module');
  return NestFactory.createApplicationContext(C3BackupModule, {
    abortOnError: false,
    logger: false,
  });
}

function resolveOrigin(args: string[]): BackupOrigin {
  return args.includes('--daily') || args.includes('--weekly') ? 'automatic' : 'manual';
}

export async function runCli(bootstrap: Bootstrap = defaultBootstrap): Promise<void> {
  diagnosticMarker('CLI_START');
  registerDiagnosticLifecycle();
  let app: CliApp;
  try {
    app = await bootstrap();
  } catch (error) {
    diagnosticFailure(error);
    throw error;
  }
  diagnosticMarker('APP_CREATED');

  let operationFailed = false;
  let failurePhase: C3DiagnosticPhase = 'PRE_BACKUP';
  try {
    const backupService = app.get<BackupMonitorService>(BackupMonitorService);
    const requireGlobalArchiveVerification = process.env.BACKUP_REQUIRE_GLOBAL_ARCHIVE === 'true';
    if (requireGlobalArchiveVerification) {
      if (process.env.GLOBAL_BACKUP_GCS_WRITE_ENABLED !== 'true'
        || !process.env.TENANT_RECOVERY_GCS_BUCKET_NAME
        || !process.env.TENANT_RECOVERY_GCS_KMS_KEY) {
        throw new Error('C3_PREDEPLOY_ARCHIVE_CONFIGURATION_REQUIRED');
      }
      const dataSource = app.get<DataSource>(DataSource);
      const requiredTables = [
        'backup_records',
        'backup_validation_events',
        'backup_coverage_batches',
        'backup_coverage_memberships',
      ];
      let tableRows: Array<{ name: string; present: boolean }>;
      try {
        tableRows = await dataSource.query(
          "SELECT name, to_regclass(format('%I.%I', 'public', name)) IS NOT NULL AS present FROM unnest($1::text[]) AS name",
          [requiredTables],
        ) as Array<{ name: string; present: boolean }>;
      } catch {
        throw new Error('C3_PREDEPLOY_SCHEMA_PREFLIGHT_FAILED');
      }
      if (tableRows.length !== requiredTables.length || tableRows.some((row) => row.present !== true)) {
        throw new Error('C3_PREDEPLOY_SCHEMA_MISSING');
      }
    }
    diagnosticMarker('BACKUP_START');
    failurePhase = 'POST_BACKUP';
    const result = await backupService.createBackup(resolveOrigin(process.argv.slice(2)), {
      requireGlobalArchiveVerification,
    });
    if (requireGlobalArchiveVerification
      && (!result.backupRunId
        || !result.coverageBatchId
        || !result.globalArchiveVerification
        || result.globalArchiveVerification.status !== 'VERIFIED'
        || result.globalArchiveVerification.manifestSha256 === ''
        || !/^[a-f0-9]{64}$/.test(result.globalArchiveVerification.manifestSha256)
        || !/^[a-f0-9]{64}$/.test(result.globalArchiveVerification.checksumsSha256))) {
      throw new Error('C3_PREDEPLOY_VERIFICATION_REQUIRED');
    }
    diagnosticMarker('BACKUP_DONE');
    const resultJson = JSON.stringify({
      c3Verified: Boolean(result.backupRunId && result.coverageBatchId),
      fileName: result.fileName,
      fileSizeBytes: result.fileSizeBytes,
      durationMs: result.durationMs,
      checksumSha256: result.checksumSha256,
      backupRunId: result.backupRunId,
      coverageBatchId: result.coverageBatchId,
      globalArchiveVerification: result.globalArchiveVerification ?? null,
    });
    process.stdout.write(requireGlobalArchiveVerification
      ? `C3_BACKUP_RESULT=${resultJson}\n`
      : `${resultJson}\n`);
  } catch (error) {
    operationFailed = true;
    diagnosticFailure(error, failurePhase);
    throw error;
  } finally {
    diagnosticMarker('APP_CLOSE_START');
    try {
      await app.close();
    } catch (error) {
      if (!operationFailed) {
        diagnosticFailure(error, 'POST_BACKUP');
        throw error;
      }
      diagnosticMarker('APP_CLOSE_FAILED', 'preserving=original_failure');
    }
    diagnosticMarker('APP_CLOSE_DONE', activeHandleTypes());
    await emitPostCloseDiagnostics();
  }
}

if (require.main === module) {
  void runCli().catch(() => {
    if (!diagnosticsEnabled) process.stderr.write('backup-coverage-c3 failed: C3 operation did not complete\n');
    process.exitCode = 1;
  });
}
