import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as childProcess from 'child_process';
import { BackupMonitorService } from '../backup-monitor.service';
import { BackupRestoreTestService } from '../backup-restore-test.service';
import { BackupRecord } from '../entities/backup-record.entity';
import { BackupValidationEvent } from '../entities/backup-validation-event.entity';

jest.mock('fs');
jest.mock('child_process');
const mockFs = fs as jest.Mocked<typeof fs>;
const mockChildProcess = childProcess as jest.Mocked<typeof childProcess>;

const makeRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  save: jest.fn(),
  create: jest.fn(),
  createQueryBuilder: jest.fn(() => ({
    orderBy: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  })),
});

const makeDataSource = () => ({ query: jest.fn() });

describe('BackupMonitorService', () => {
  let service: BackupMonitorService;
  let recordRepo: ReturnType<typeof makeRepo>;
  let eventRepo: ReturnType<typeof makeRepo>;
  let dataSource: ReturnType<typeof makeDataSource>;
  let restoreTestService: { isEnabled: jest.Mock; isConfigured: jest.Mock };

  beforeEach(async () => {
    recordRepo = makeRepo();
    eventRepo = makeRepo();
    dataSource = makeDataSource();
    restoreTestService = {
      isEnabled: jest.fn().mockReturnValue(false),
      isConfigured: jest.fn().mockReturnValue(false),
    };

    // Default: save returns argument
    recordRepo.save.mockImplementation(async (e: any) => ({ id: 'rec-1', ...e }));
    eventRepo.save.mockImplementation(async (e: any) => ({ id: 'evt-1', ...e }));
    eventRepo.create.mockImplementation((e: any) => e);
    recordRepo.create.mockImplementation((e: any) => e);
    recordRepo.find.mockResolvedValue([]);
    mockFs.realpathSync.mockImplementation(((value: fs.PathLike) => String(value)) as any);
    mockFs.lstatSync.mockReturnValue({
      isSymbolicLink: () => false,
      isFile: () => true,
    } as any);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupMonitorService,
        { provide: getRepositoryToken(BackupRecord), useValue: recordRepo },
        { provide: getRepositoryToken(BackupValidationEvent), useValue: eventRepo },
        { provide: DataSource, useValue: dataSource },
        { provide: BackupRestoreTestService, useValue: restoreTestService },
      ],
    }).compile();

    service = module.get<BackupMonitorService>(BackupMonitorService);
    // Override backupDir for predictable tests
    (service as any).backupDir = path.resolve('C:\\fake\\backups');
    (service as any).maxAgeHours = 24;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  // ─── getCurrentStatus ────────────────────────────────────────────────────

  it('returns unavailable with message when BACKUP_DIR is not configured (empty string)', async () => {
    (service as any).backupDir = '';
    const result = await service.getCurrentStatus();
    expect(result.status).toBe('unavailable');
    expect(result.lastBackup).toBeNull();
    expect(result.warnings[0]).toContain('BACKUP_DIR não configurado');
    expect(result.backupDir).toBe('');
  });

  it('returns unavailable if BACKUP_DIR does not exist', async () => {
    mockFs.existsSync.mockReturnValue(false);
    const result = await service.getCurrentStatus();
    expect(result.status).toBe('unavailable');
    expect(result.lastBackup).toBeNull();
    expect(result.warnings).toContain('Diretório de backup não existe');
  });

  it('returns critical if directory is empty', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue([] as any);
    const result = await service.getCurrentStatus();
    expect(result.status).toBe('critical');
    expect(result.summary.totalFiles).toBe(0);
    expect(result.warnings).toContain('Nenhum backup encontrado');
  });

  it('returns ok for a recent non-empty readable .sql file with restore test passed', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup_20261201_120000.sql'] as any);
    const recentMtime = new Date(Date.now() - 2 * 3600_000);
    const statResult = { size: 1024, mtime: recentMtime };
    mockFs.statSync.mockReturnValue(statResult as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue({
      id: 'rec-ok',
      fileName: 'backup_20261201_120000.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'passed',
      lastModifiedAt: recentMtime,
    });

    const result = await service.getCurrentStatus();
    expect(result.status).toBe('ok');
    expect(result.lastBackup?.fileName).toBe('backup_20261201_120000.sql');
    expect(result.lastBackup?.isEmpty).toBe(false);
    expect(result.lastBackup?.isRecent).toBe(true);
  });

  it('does not warn for a recent valid backup that is configured but not yet tested', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup_20261201_120000.sql'] as any);
    const recentMtime = new Date(Date.now() - 2 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: recentMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    restoreTestService.isEnabled.mockReturnValue(true);
    restoreTestService.isConfigured.mockReturnValue(true);
    recordRepo.findOne.mockResolvedValue({
      id: 'rec-untested',
      fileName: 'backup_20261201_120000.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'not_tested',
      lastModifiedAt: recentMtime,
    });

    const result = await service.getCurrentStatus();

    expect(result.status).toBe('ok');
    expect(result.warnings).not.toContain('Restore test não está configurado');
    expect(result.lastBackup?.restoreTestStatus).toBe('not_tested');
  });

  it('does not infer missing configuration from a legacy not_configured record', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['legacy.sql'] as any);
    const recentMtime = new Date(Date.now() - 2 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: recentMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    restoreTestService.isEnabled.mockReturnValue(true);
    restoreTestService.isConfigured.mockReturnValue(true);
    recordRepo.findOne.mockResolvedValue({
      id: 'rec-legacy',
      fileName: 'legacy.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'not_configured',
      lastModifiedAt: recentMtime,
    });

    const result = await service.getCurrentStatus();

    expect(result.status).toBe('ok');
    expect(result.warnings).not.toContain('Restore test não está configurado');
  });

  it('warns when restore is enabled but its database URL is absent', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup.sql'] as any);
    const recentMtime = new Date(Date.now() - 2 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: recentMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    restoreTestService.isEnabled.mockReturnValue(true);
    restoreTestService.isConfigured.mockReturnValue(false);
    recordRepo.findOne.mockResolvedValue({
      id: 'rec-missing-config',
      fileName: 'backup.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'not_tested',
      lastModifiedAt: recentMtime,
    });

    const result = await service.getCurrentStatus();

    expect(result.status).toBe('warning');
    expect(result.warnings).toContain('Restore test não está configurado');
  });

  it('does not report not_configured when restore test is intentionally disabled', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup.sql'] as any);
    const recentMtime = new Date(Date.now() - 2 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: recentMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    restoreTestService.isEnabled.mockReturnValue(false);
    restoreTestService.isConfigured.mockReturnValue(false);
    recordRepo.findOne.mockResolvedValue({
      id: 'rec-disabled',
      fileName: 'backup.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'not_tested',
      lastModifiedAt: recentMtime,
    });

    const result = await service.getCurrentStatus();

    expect(result.status).toBe('ok');
    expect(result.warnings).not.toContain('Restore test não está configurado');
  });

  it('returns critical when backup is older than maxAgeHours', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['old_backup.sql'] as any);
    const oldMtime = new Date(Date.now() - 30 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 512, mtime: oldMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);
    // Ensure save returns an entity with lastModifiedAt as Date so latestRecord gets populated
    recordRepo.save.mockImplementation(async (e: any) => ({
      id: 'rec-old',
      ...e,
      lastModifiedAt: oldMtime,
      ageHours: 30,
      isEmpty: false,
      isRecent: false,
      isReadable: true,
      restoreTestStatus: 'passed',
    }));

    const result = await service.getCurrentStatus();
    expect(result.status).toBe('critical');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('returns critical when backup is empty (size 0)', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['empty.sql'] as any);
    mockFs.statSync.mockReturnValue({ size: 0, mtime: new Date() } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);

    const result = await service.getCurrentStatus();
    expect(result.status).toBe('critical');
    expect(result.lastBackup?.isEmpty).toBe(true);
  });

  // ─── scanBackupDirectory ──────────────────────────────────────────────────

  it('scanBackupDirectory: ignores non-allowed files', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup.sql', 'backup.sql.gz', 'readme.txt', 'config.json', 'backup.dump'] as any);
    const mtime = new Date(Date.now() - 1 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 512, mtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);

    const result = await service.scanBackupDirectory();
    expect(result.scanned).toBe(3); // .sql, .sql.gz, .dump only
  });

  it('scanBackupDirectory: registers .sql file', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup_test.sql'] as any);
    const mtime = new Date(Date.now() - 1 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 2048, mtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);

    const result = await service.scanBackupDirectory();
    expect(result.scanned).toBe(1);
    expect(result.created).toBe(1);
    expect(recordRepo.save).toHaveBeenCalled();
  });

  it('scanBackupDirectory: registers .sql.gz file', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['backup_test.sql.gz'] as any);
    const mtime = new Date(Date.now() - 1 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 4096, mtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);

    const result = await service.scanBackupDirectory();
    expect(result.scanned).toBe(1);
    expect(result.created).toBe(1);
    expect(recordRepo.save).toHaveBeenCalledWith(expect.objectContaining({ restoreTestStatus: 'not_tested' }));
  });

  it('scanBackupDirectory: preserves automatic origin for C3 pub_system_auto backups', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['pub_system_auto_2026-08-09T10-00-00-000Z_run.sql.gz'] as any);
    const mtime = new Date(Date.now() - 1 * 3600_000);
    mockFs.statSync.mockReturnValue({ size: 4096, mtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue(null);

    await service.scanBackupDirectory();

    expect(recordRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'pub_system_auto_2026-08-09T10-00-00-000Z_run.sql.gz',
      origin: 'automatic',
    }));
  });

  it('scanBackupDirectory returns unavailable if dir not found', async () => {
    mockFs.existsSync.mockReturnValue(false);
    const result = await service.scanBackupDirectory();
    expect(result.status).toBe('unavailable');
    expect(result.scanned).toBe(0);
  });

  it('scanBackupDirectory returns warning for missing historical records when latest backup is valid and restore passed', async () => {
    const now = new Date();
    const oldRecord = {
      id: 'old-rec',
      fileName: 'old.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'passed',
      lastModifiedAt: new Date(now.getTime() - 72 * 3600_000),
      checksumSha256: 'old-hash',
    };
    const latestRecord = {
      id: 'latest-rec',
      fileName: 'latest.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'passed',
      lastModifiedAt: now,
      checksumSha256: 'latest-hash',
    };
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['latest.sql'] as any);
    mockFs.statSync.mockReturnValue({ size: 2048, mtime: now } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.find.mockResolvedValue([oldRecord, latestRecord] as any);
    recordRepo.findOne.mockImplementation(async ({ where }: any) =>
      where.fileName === 'latest.sql' ? latestRecord : null,
    );
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('latest-hash');

    const result = await service.scanBackupDirectory();

    expect(result.status).toBe('warning');
    expect(result.reason).toBe('inventory_inconsistent');
    expect(result.currentHealthStatus).toBe('ok');
    expect(result.latestBackupFileName).toBe('latest.sql');
    expect(result.latestBackupStatus).toBe('ok');
    expect(result.restoreTestStatus).toBe('passed');
    expect(result.missingRecords).toEqual([
      { id: 'old-rec', fileName: 'old.sql', previousStatus: 'ok' },
    ]);
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'backup_missing',
      status: 'critical',
    }));
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'scan_completed',
      status: 'warning',
    }));
  });

  it('scanBackupDirectory returns critical when latest backup is invalid', async () => {
    const now = new Date();
    const latestRecord = {
      id: 'latest-rec',
      fileName: 'latest.sql',
      status: 'invalid',
      integrityStatus: 'invalid',
      restoreTestStatus: 'passed',
      statusReason: 'Validação de integridade falhou',
      lastModifiedAt: now,
      checksumSha256: 'latest-hash',
    };
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['latest.sql'] as any);
    mockFs.statSync.mockReturnValue({ size: 2048, mtime: now } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.find.mockResolvedValue([latestRecord] as any);
    recordRepo.findOne.mockResolvedValue(latestRecord as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('latest-hash');

    const result = await service.scanBackupDirectory();

    expect(result.status).toBe('critical');
    expect(result.reason).toBe('latest_backup_invalid');
    expect(result.latestBackupStatus).toBe('invalid');
  });

  it('scanBackupDirectory returns critical when there is no recent backup', async () => {
    const oldMtime = new Date(Date.now() - 30 * 3600_000);
    const oldRecord = {
      id: 'old-rec',
      fileName: 'old.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'passed',
      lastModifiedAt: oldMtime,
      checksumSha256: 'old-hash',
    };
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['old.sql'] as any);
    mockFs.statSync.mockReturnValue({ size: 2048, mtime: oldMtime } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.find.mockResolvedValue([oldRecord] as any);
    recordRepo.findOne.mockResolvedValue(oldRecord as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('old-hash');

    const result = await service.scanBackupDirectory();

    expect(result.status).toBe('critical');
    expect(result.reason).toBe('no_recent_backup');
  });

  it('scanBackupDirectory returns critical when restore test failed', async () => {
    const now = new Date();
    const latestRecord = {
      id: 'latest-rec',
      fileName: 'latest.sql',
      status: 'ok',
      integrityStatus: 'valid',
      restoreTestStatus: 'failed',
      lastModifiedAt: now,
      checksumSha256: 'latest-hash',
    };
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readdirSync.mockReturnValue(['latest.sql'] as any);
    mockFs.statSync.mockReturnValue({ size: 2048, mtime: now } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.find.mockResolvedValue([latestRecord] as any);
    recordRepo.findOne.mockResolvedValue(latestRecord as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('latest-hash');

    const result = await service.scanBackupDirectory();

    expect(result.status).toBe('critical');
    expect(result.reason).toBe('restore_test_failed');
  });

  // ─── createBackup ─────────────────────────────────────────────────────────

  it('createBackup throws BACKUP_DIR_NOT_CONFIGURED when backupDir is empty', async () => {
    (service as any).backupDir = '';
    await expect(service.createBackup()).rejects.toThrow(BadRequestException);
    try {
      await service.createBackup();
    } catch (e: any) {
      expect(e.response?.code).toBe('BACKUP_DIR_NOT_CONFIGURED');
    }
  });

  it('createBackup throws BACKUP_DIR_NOT_FOUND when dir does not exist', async () => {
    mockFs.existsSync.mockReturnValue(false);
    await expect(service.createBackup()).rejects.toThrow(BadRequestException);
    try {
      await service.createBackup();
    } catch (e: any) {
      expect(e.response?.code).toBe('BACKUP_DIR_NOT_FOUND');
    }
  });

  it('createBackup throws BACKUP_DIR_NOT_WRITABLE when dir not writable', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.writeFileSync.mockImplementation(() => { throw new Error('EACCES: permission denied'); });
    eventRepo.save.mockResolvedValue({ id: 'ev-perm', eventType: 'backup_permission_error', status: 'critical' });
    await expect(service.createBackup()).rejects.toThrow(BadRequestException);
    try {
      await service.createBackup();
    } catch (e: any) {
      expect(e.response?.code).toBe('BACKUP_DIR_NOT_WRITABLE');
    }
  });

  it('createBackup throws PG_DUMP_NOT_FOUND when pg_dump binary is missing', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.writeFileSync.mockReturnValue(undefined);
    mockFs.unlinkSync.mockReturnValue(undefined);
    // Simulate pg_dump --version failing (ENOENT)
    mockChildProcess.execFile.mockImplementation((_cmd: any, _args: any, cb?: any) => {
      const callback = typeof _args === 'function' ? _args : cb;
      if (typeof callback === 'function') {
        callback(new Error('spawn pg_dump ENOENT'), '', '');
      }
      return {} as any;
    });
    await expect(service.createBackup()).rejects.toThrow(BadRequestException);
    try {
      await service.createBackup();
    } catch (e: any) {
      expect(e.response?.code).toBe('PG_DUMP_NOT_FOUND');
      expect(e.response?.message).toContain('pg_dump');
    }
  });

  it('createBackup removes partial file and throws BACKUP_FAILED when pg_dump errors mid-stream', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.writeFileSync.mockReturnValue(undefined);
    mockFs.unlinkSync.mockReturnValue(undefined);
    // Mock execFile: --version succeeds; real dump call fails
    mockChildProcess.execFile.mockImplementation((_cmd: any, args: any, optsOrCb?: any, cb?: any) => {
      const isVersionCheck = Array.isArray(args) && args[0] === '--version';
      if (isVersionCheck) {
        const callback = typeof optsOrCb === 'function' ? optsOrCb : cb;
        if (typeof callback === 'function') callback(null, 'pg_dump (PostgreSQL) 17.0', '');
        return {} as any;
      }
      // Real pg_dump call: fire callback with error
      const callback = typeof optsOrCb === 'function' ? optsOrCb : cb;
      const fakeProc: any = {
        stdout: { pipe: jest.fn().mockReturnThis() },
        stderr: { on: jest.fn() },
      };
      if (typeof callback === 'function') {
        setImmediate(() => callback(new Error('pg_dump falhou: authentication failed'), '', ''));
      }
      return fakeProc;
    });
    process.env.DB_PASSWORD = 'test';
    try {
      await service.createBackup();
      fail('should have thrown');
    } catch (e: any) {
      expect(e).toBeInstanceOf(BadRequestException);
      expect(e.response?.code).toBe('BACKUP_FAILED');
    }
    delete process.env.DB_PASSWORD;
  });

  it('createBackup throws BACKUP_EMPTY_FILE and removes file when output is 0 bytes', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.writeFileSync.mockReturnValue(undefined);
    mockFs.unlinkSync.mockReturnValue(undefined);
    // Mock execFile: --version succeeds; real dump call succeeds but produces empty file
    mockChildProcess.execFile.mockImplementation((_cmd: any, args: any, optsOrCb?: any, cb?: any) => {
      const isVersionCheck = Array.isArray(args) && args[0] === '--version';
      if (isVersionCheck) {
        const callback = typeof optsOrCb === 'function' ? optsOrCb : cb;
        if (typeof callback === 'function') callback(null, 'pg_dump (PostgreSQL) 17.0', '');
        return {} as any;
      }
      // Real pg_dump call: returns a fake process, no error — output stream will fire 'finish'
      const fakeProc: any = {
        stdout: { pipe: jest.fn().mockReturnThis() },
        stderr: { on: jest.fn() },
      };
      return fakeProc;
    });
    // WriteStream fires 'finish' immediately (simulating empty write)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const EventEmitter = require('events');
    const fakeStream = new EventEmitter();
    const originalOn = fakeStream.on.bind(fakeStream);
    fakeStream.on = jest.fn((event: string, handler: any) => {
      if (event === 'finish') setImmediate(handler);
      return originalOn(event, handler);
    });
    mockFs.createWriteStream.mockReturnValue(fakeStream as any);
    // File stat returns 0 bytes
    mockFs.statSync.mockReturnValue({ size: 0, mtime: new Date() } as any);
    process.env.DB_PASSWORD = 'test';
    try {
      await service.createBackup();
      fail('should have thrown');
    } catch (e: any) {
      expect(e).toBeInstanceOf(BadRequestException);
      expect(e.response?.code).toBe('BACKUP_EMPTY_FILE');
    }
    expect(mockFs.unlinkSync).toHaveBeenCalled();
    delete process.env.DB_PASSWORD;
  });

  // ─── validateBackupFile ───────────────────────────────────────────────────

  it('validateBackupFile: blocks path traversal', async () => {
    mockFs.existsSync.mockReturnValue(true);
    await expect(service.validateBackupFile('../etc/passwd')).rejects.toThrow('path traversal');
  });

  it('validateBackupFile: blocks disallowed extension', async () => {
    mockFs.existsSync.mockReturnValue(true);
    await expect(service.validateBackupFile('backup.zip')).rejects.toThrow('Extensão não permitida');
  });

  it('validateBackupFile: returns empty integrity for 0-byte file', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.statSync.mockReturnValue({ size: 0, mtime: new Date() } as any);
    recordRepo.findOne.mockResolvedValue({ id: 'rec-1', fileName: 'empty.sql', integrityStatus: 'unknown' });

    const result = await service.validateBackupFile('empty.sql');
    expect(result.integrityStatus).toBe('invalid');
    expect(result.statusReason).toContain('menor que o mínimo');
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'file_too_small' }));
  });

  it('validateBackupFile: returns unreadable when file cannot be opened', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: new Date() } as any);
    mockFs.openSync.mockImplementation(() => { throw new Error('EACCES: permission denied'); });
    recordRepo.findOne.mockResolvedValue({ id: 'rec-1', fileName: 'locked.sql' });

    const result = await service.validateBackupFile('locked.sql');
    expect(result.integrityStatus).toBe('invalid');
    expect(result.statusReason).toBe('Arquivo não é legível');
  });

  it('validateBackupFile: returns a clear invalid result and creates invalid_gzip event', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.statSync.mockReturnValue({ size: 4096, mtime: new Date() } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    const record = { id: 'rec-gzip', fileName: 'corrupted.sql.gz', integrityStatus: 'unknown', checksumSha256: null, isRecent: true };
    recordRepo.findOne.mockResolvedValue(record as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('checksum-new');
    jest.spyOn(service as any, 'validateGzipFile').mockResolvedValue('invalid');

    const result = await service.validateBackupFile('corrupted.sql.gz');

    expect(result).toEqual(expect.objectContaining({
      id: 'rec-gzip',
      fileName: 'corrupted.sql.gz',
      status: 'invalid',
      integrityStatus: 'invalid',
      statusReason: 'Arquivo gzip inválido ou corrompido',
      checksumSha256: 'checksum-new',
    }));
    expect(result.validationMessage).toContain('backup está inválido');
    expect(result.validatedAt).toBeTruthy();
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'invalid_gzip',
      status: 'invalid',
    }));
  });

  it('validateBackupFile: returns valid result and creates backup_validated event', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.statSync.mockReturnValue({ size: 4096, mtime: new Date() } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue({ id: 'rec-valid', fileName: 'valid.sql', integrityStatus: 'unknown', checksumSha256: null, isRecent: true } as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('checksum-valid');
    jest.spyOn(service as any, 'validateSqlFile').mockResolvedValue('valid');

    const result = await service.validateBackupFile('valid.sql');

    expect(result.integrityStatus).toBe('valid');
    expect(result.validationMessage).toBe('Backup validado com sucesso.');
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'backup_validated', status: 'ok' }));
  });

  it('validateBackupFile: reports checksum mismatch without replacing the trusted checksum', async () => {
    mockFs.existsSync.mockReturnValue(true);
    mockFs.statSync.mockReturnValue({ size: 4096, mtime: new Date() } as any);
    mockFs.openSync.mockReturnValue(3 as any);
    mockFs.closeSync.mockReturnValue(undefined);
    recordRepo.findOne.mockResolvedValue({ id: 'rec-changed', fileName: 'changed.sql', integrityStatus: 'valid', checksumSha256: 'trusted', isRecent: true } as any);
    jest.spyOn(service as any, 'computeSha256').mockResolvedValue('changed');
    jest.spyOn(service as any, 'validateSqlFile').mockResolvedValue('valid');

    const result = await service.validateBackupFile('changed.sql');

    expect(result.integrityStatus).toBe('invalid');
    expect(result.statusReason).toContain('Checksum atual diverge');
    expect(recordRepo.save).toHaveBeenCalledWith(expect.objectContaining({ checksumSha256: 'trusted', status: 'invalid' }));
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'checksum_mismatch' }));
  });

  // ─── computeFileStatus ────────────────────────────────────────────────────

  it('computeFileStatus: empty → critical', () => {
    expect(service.computeFileStatus(true, true, true)).toBe('critical');
  });

  it('computeFileStatus: unreadable → critical', () => {
    expect(service.computeFileStatus(false, false, true)).toBe('critical');
  });

  it('computeFileStatus: old → warning', () => {
    expect(service.computeFileStatus(false, true, false)).toBe('warning');
  });

  it('computeFileStatus: recent and valid → ok', () => {
    expect(service.computeFileStatus(false, true, true)).toBe('ok');
  });

  // ─── isAllowedExtension ───────────────────────────────────────────────────

  it('isAllowedExtension: allows .sql', () => {
    expect(service.isAllowedExtension('backup.sql')).toBe(true);
  });

  it('isAllowedExtension: allows .sql.gz', () => {
    expect(service.isAllowedExtension('backup.sql.gz')).toBe(true);
  });

  it('isAllowedExtension: allows .dump', () => {
    expect(service.isAllowedExtension('backup.dump')).toBe(true);
  });

  it('isAllowedExtension: rejects .txt', () => {
    expect(service.isAllowedExtension('readme.txt')).toBe(false);
  });

  it('isAllowedExtension: rejects .zip', () => {
    expect(service.isAllowedExtension('backup.zip')).toBe(false);
  });

  it('deleteBackup blocks a symlink even when the record points to an allowed filename', async () => {
    const record = {
      id: 'old', fileName: 'old.sql', existsPhysically: true, isProtected: false,
      restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid',
      lastModifiedAt: new Date(Date.now() - 48 * 3600_000),
    };
    recordRepo.findOne.mockResolvedValue(record as any);
    recordRepo.find.mockResolvedValue([
      { ...record, id: 'latest', fileName: 'latest.sql', lastModifiedAt: new Date() } as any,
      record as any,
    ]);
    mockFs.lstatSync.mockReturnValue({ isSymbolicLink: () => true, isFile: () => true } as any);

    await expect(service.deleteBackup('old')).rejects.toThrow('Links simbólicos não são permitidos');
    expect(mockFs.unlinkSync).not.toHaveBeenCalled();
  });

  it('deleteBackup preserves the latest valid backup', async () => {
    const record = {
      id: 'latest', fileName: 'latest.sql', existsPhysically: true, isProtected: false,
      restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid',
      lastModifiedAt: new Date(),
    };
    recordRepo.findOne.mockResolvedValue(record as any);
    recordRepo.find.mockResolvedValue([record as any]);

    await expect(service.deleteBackup('latest')).rejects.toThrow('backup válido mais recente');
    expect(mockFs.unlinkSync).not.toHaveBeenCalled();
  });

  it('previewCleanup preserves keepLast and selects only an old eligible backup', async () => {
    const records = [
      { id: 'latest', fileName: 'latest.sql', existsPhysically: true, isProtected: false, restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid', lastModifiedAt: new Date(), fileSizeBytes: 100 },
      { id: 'old', fileName: 'old.sql', existsPhysically: true, isProtected: false, restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid', lastModifiedAt: new Date(Date.now() - 40 * 24 * 3600_000), fileSizeBytes: 200 },
    ];
    recordRepo.find.mockResolvedValue(records as any);

    const result = await service.previewCleanup({ olderThanDays: 30, keepLast: 1, includeWarning: false, includeCritical: false, maxDeletes: 20 });
    expect(result.candidatos.map((item) => item.id)).toEqual(['old']);
    expect(result.backupMaisRecentePreservado).toBe(true);
    expect(result.espacoLiberavelBytes).toBe(200);
  });

  it('deleteBackup removes an eligible old backup and records the deletion event', async () => {
    const latest = { id: 'latest', fileName: 'latest.sql', existsPhysically: true, isProtected: false, restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid', lastModifiedAt: new Date() };
    const old = { id: 'old', fileName: 'old.sql', existsPhysically: true, isProtected: false, restoreTestStatus: 'not_tested', status: 'ok', integrityStatus: 'valid', lastModifiedAt: new Date(Date.now() - 48 * 3600_000), fileSizeBytes: 123, checksumSha256: 'abc' };
    recordRepo.findOne.mockResolvedValue(old as any);
    recordRepo.find.mockResolvedValue([latest, old] as any);

    const result = await service.deleteBackup('old');
    expect(result.fileName).toBe('old.sql');
    expect(mockFs.unlinkSync).toHaveBeenCalledTimes(1);
    expect(eventRepo.save).toHaveBeenCalled();
  });

  // ─── CORREÇÃO: Validação Gzip e Checksum ─────────────────────────────────

  it('validateTempBackupFile rejects file with invalid gzip magic bytes', async () => {
    // Arquivo com conteúdo SQL puro mas extensão .gz (magic bytes inválidos)
    const invalidGzip = Buffer.from('CREATE TABLE test (id serial);');
    mockFs.openSync.mockReturnValue(1);
    mockFs.readSync.mockImplementation((fd: number, buf: Buffer) => {
      invalidGzip.copy(buf, 0, 0, Math.min(invalidGzip.length, 10));
      return 10;
    });
    mockFs.closeSync.mockReturnValue(undefined);

    const result = await (service as any).validateTempBackupFile('/fake/backup.sql.gz.tmp');
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('Arquivo tem extensão .gz, mas o conteúdo não está compactado em gzip');
  });

  it('validateTempBackupFile accepts file with valid gzip magic bytes', async () => {
    // Gzip magic bytes: 0x1f 0x8b
    const validGzipHeader = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03]);
    mockFs.openSync.mockReturnValue(1);
    mockFs.readSync.mockImplementation((fd: number, buf: Buffer) => {
      validGzipHeader.copy(buf);
      return 10;
    });
    mockFs.closeSync.mockReturnValue(undefined);

    // Mock do testGunzipComplete para passar
    jest.spyOn(service as any, 'testGunzipComplete').mockResolvedValue(undefined);

    const result = await (service as any).validateTempBackupFile('/fake/backup.sql.gz.tmp');
    expect(result.valid).toBe(true);
    expect(result.details).toContain('Magic bytes gzip válidos (1f 8b)');
  });

  it('computeSha256 generates SHA256 checksum of file', async () => {
    const testData = Buffer.from('test data for checksum');
    mockFs.createReadStream.mockReturnValue({
      on: jest.fn().mockImplementation(function(event: string, handler: any) {
        if (event === 'data') handler(testData);
        if (event === 'end') handler();
        return this;
      }),
    } as any);

    const checksum = await (service as any).computeSha256('/fake/file.sql.gz');
    expect(checksum).toMatch(/^[a-f0-9]{64}$/); // SHA256 hex string
  });

  it('updateBackupRecordWithChecksum updates record with checksum and marks as valid', async () => {
    const mockRecord = {
      id: 'rec-123',
      fileName: 'backup_test.sql.gz',
      checksumSha256: null,
      integrityStatus: 'unknown',
      lastValidationAt: null,
    };
    recordRepo.findOne.mockResolvedValue(mockRecord as any);

    await (service as any).updateBackupRecordWithChecksum('backup_test.sql.gz', 'abc123'.repeat(8));

    expect(recordRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        checksumSha256: 'abc123'.repeat(8),
        integrityStatus: 'valid',
      }),
    );
  });
});
