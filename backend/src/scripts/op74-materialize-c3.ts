import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { chmod, copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { GlobalBackupArchiveStore } from '../modulos/backup-monitor/global-backup-archive.store';
import { GcsClientProvider } from '../shared/storage/gcs-client.provider';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true })], providers: [GcsClientProvider, GlobalBackupArchiveStore] })
class ArchiveOnlyModule {}

async function main(): Promise<void> {
  const [backupRunId, fileName, checksum, outputPath] = process.argv.slice(2);
  if (!/^[a-f0-9-]{36}$/.test(backupRunId ?? '') || !fileName || !/^[a-f0-9]{64}$/.test(checksum ?? '') || !outputPath || basename(fileName) !== fileName || !fileName.endsWith('.sql.gz')) throw new Error('invalid input');
  const app = await NestFactory.createApplicationContext(ArchiveOnlyModule, { logger: false });
  let temporaryDirectory = '';
  try {
    const store = app.get(GlobalBackupArchiveStore);
    const materialized = await store.materializeDatabaseBackup(backupRunId, fileName, checksum);
    temporaryDirectory = materialized.temporaryDirectory;
    const target = resolve(outputPath);
    await mkdir(resolve(target, '..'), { recursive: true, mode: 0o700 });
    await copyFile(materialized.filePath, target, 1);
    await chmod(target, 0o600);
    const info = await stat(target);
    if (!info.isFile() || info.size < 1) throw new Error('empty materialized artifact');
    process.stdout.write(`C3_ARCHIVE_MATERIALIZED_AND_VERIFIED backupRunId=${backupRunId} databaseSha256=${checksum} fileSizeBytes=${info.size}\n`);
  } finally {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
    await app.close();
  }
}

main().catch(() => { process.stderr.write('C3_MATERIALIZATION_FAILED\n'); process.exitCode = 1; });
