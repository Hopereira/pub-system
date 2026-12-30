import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BackupRestoreTestService } from '../backup-restore-test.service';

describe('BackupRestoreTestService global archive source', () => {
  const originalBackupDir = process.env.BACKUP_DIR;

  afterEach(() => {
    if (originalBackupDir === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = originalBackupDir;
  });

  it('uses the checksum-verified GCS archive when a C3 record identifies a published global archive', async () => {
    const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'global-restore-source-'));
    const archivedFilePath = path.join(temporaryDirectory, 'backup.sql.gz');
    fs.writeFileSync(archivedFilePath, 'verified synthetic dump');
    process.env.BACKUP_DIR = path.join(temporaryDirectory, 'local-backups-not-present');
    const record = {
      id: 'backup-record-id',
      backupRunId: '44444444-4444-4444-8444-444444444444',
      fileName: 'backup.sql.gz',
      checksumSha256: 'a'.repeat(64),
      metadata: { globalBackupArchive: { status: 'PUBLISHED' } },
    };
    const recordRepo = { find: jest.fn().mockResolvedValue([record]) };
    const eventRepo = { create: jest.fn((value) => value), save: jest.fn() };
    const globalArchiveStore = {
      materializeDatabaseBackup: jest.fn().mockResolvedValue({ filePath: archivedFilePath, temporaryDirectory }),
    };
    const service = new BackupRestoreTestService(recordRepo as any, eventRepo as any, globalArchiveStore as any);

    const result = await (service as any).findLatestEligibleBackup();

    expect(globalArchiveStore.materializeDatabaseBackup).toHaveBeenCalledWith(record.backupRunId, record.fileName, record.checksumSha256);
    expect(result).toEqual({ record, filePath: archivedFilePath, temporaryDirectory });
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });
});
