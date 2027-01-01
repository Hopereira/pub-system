import { NestFactory } from '@nestjs/core';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupOrigin } from '../modulos/backup-monitor/entities/backup-record.entity';
import { DataSource } from 'typeorm';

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

function diagnosticFailure(error: unknown): void {
  if (!diagnosticsEnabled) return;
  const candidate = error as { name?: unknown; code?: unknown } | null;
  const name = typeof candidate?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(candidate.name)
    ? candidate.name
    : 'Error';
  const rawCode = candidate?.code;
  const code = typeof rawCode === 'string' && /^(?:[A-Z0-9_-]{1,32}|[0-9]{3})$/.test(rawCode)
    ? rawCode
    : 'UNAVAILABLE';
  process.stderr.write(`C3_FAILURE name=${name} code=${code}\n`);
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
  process.once('uncaughtExceptionMonitor', diagnosticFailure);
  process.once('beforeExit', () => diagnosticMarker('BEFORE_EXIT', activeHandleTypes()));
  process.once('exit', (code) => diagnosticMarker('EXIT', `code=${code}`));
}

async function emitPostCloseDiagnostics(): Promise<void> {
  if (!diagnosticsEnabled) return;
  await new Promise((resolve) => setTimeout(resolve, 250));
  diagnosticMarker('POST_CLOSE_T250', activeHandleTypes());
}

function defaultBootstrap(): Promise<CliApp> {
  const { AppModule } = require('../app.module') as typeof import('../app.module');
  return NestFactory.createApplicationContext(AppModule, {
    abortOnError: false,
    logger: ['error', 'warn', 'log'],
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
    diagnosticFailure(error);
    throw error;
  } finally {
    diagnosticMarker('APP_CLOSE_START');
    try {
      await app.close();
    } catch (error) {
      diagnosticFailure(error);
      throw error;
    }
    diagnosticMarker('APP_CLOSE_DONE', activeHandleTypes());
    await emitPostCloseDiagnostics();
  }
}

if (require.main === module) {
  void runCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`backup-coverage-c3 failed: ${message}\n`);
    process.exitCode = 1;
  });
}
