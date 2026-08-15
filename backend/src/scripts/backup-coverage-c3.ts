import { NestFactory } from '@nestjs/core';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupOrigin } from '../modulos/backup-monitor/entities/backup-record.entity';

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
    logger: ['error', 'warn', 'log'],
  });
}

function resolveOrigin(args: string[]): BackupOrigin {
  return args.includes('--daily') || args.includes('--weekly') ? 'automatic' : 'manual';
}

export async function runCli(bootstrap: Bootstrap = defaultBootstrap): Promise<void> {
  diagnosticMarker('CLI_START');
  registerDiagnosticLifecycle();
  const app = await bootstrap();
  diagnosticMarker('APP_CREATED');

  try {
    const backupService = app.get<BackupMonitorService>(BackupMonitorService);
    diagnosticMarker('BACKUP_START');
    const result = await backupService.createBackup(resolveOrigin(process.argv.slice(2)));
    diagnosticMarker('BACKUP_DONE');
    process.stdout.write(`${JSON.stringify({
      fileName: result.fileName,
      fileSizeBytes: result.fileSizeBytes,
      durationMs: result.durationMs,
      checksumSha256: result.checksumSha256,
      backupRunId: result.backupRunId,
      coverageBatchId: result.coverageBatchId,
    })}\n`);
  } finally {
    diagnosticMarker('APP_CLOSE_START');
    await app.close();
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
