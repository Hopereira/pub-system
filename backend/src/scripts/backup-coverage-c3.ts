import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupOrigin } from '../modulos/backup-monitor/entities/backup-record.entity';

function resolveOrigin(args: string[]): BackupOrigin {
  return args.includes('--daily') || args.includes('--weekly') ? 'automatic' : 'manual';
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const backupService = app.get(BackupMonitorService);
    const result = await backupService.createBackup(resolveOrigin(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify({
      fileName: result.fileName,
      fileSizeBytes: result.fileSizeBytes,
      durationMs: result.durationMs,
      checksumSha256: result.checksumSha256,
      backupRunId: result.backupRunId,
      coverageBatchId: result.coverageBatchId,
    })}\n`);
  } finally {
    await app.close();
  }
}

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`backup-coverage-c3 failed: ${message}\n`);
  process.exitCode = 1;
});
