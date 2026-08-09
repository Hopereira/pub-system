import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import * as childProcess from 'child_process';
import * as zlib from 'zlib';
import { EventEmitter } from 'events';
import { PassThrough, Writable } from 'stream';
import { BackupRestoreTestService, BackupRestoreTestStatus } from '../backup-restore-test.service';
import { BackupRestoreEvidenceService } from '../backup-restore-evidence.service';
import { BackupRecord } from '../entities/backup-record.entity';
import { BackupValidationEvent } from '../entities/backup-validation-event.entity';

const makeRepo = <T>(overrides: Partial<Repository<T>> = {}): jest.Mocked<Repository<T>> =>
  ({
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn().mockImplementation((data) => data),
    save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
    update: jest.fn().mockResolvedValue({}),
    createQueryBuilder: jest.fn(),
    ...overrides,
  } as unknown as jest.Mocked<Repository<T>>);

describe('BackupRestoreTestService', () => {
  let service: BackupRestoreTestService;
  let recordRepo: jest.Mocked<Repository<BackupRecord>>;
  let eventRepo: jest.Mocked<Repository<BackupValidationEvent>>;
  let evidenceService: jest.Mocked<BackupRestoreEvidenceService>;

  beforeEach(async () => {
    recordRepo = makeRepo<BackupRecord>();
    eventRepo = makeRepo<BackupValidationEvent>();
    evidenceService = {
      createAttempt: jest.fn().mockResolvedValue({} as any),
      markPreVerified: jest.fn().mockResolvedValue(undefined),
      markConsumedVerified: jest.fn().mockResolvedValue(undefined),
      markTerminal: jest.fn().mockResolvedValue(undefined),
      getLatestSnapshotForBackup: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<BackupRestoreEvidenceService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupRestoreTestService,
        { provide: getRepositoryToken(BackupRecord), useValue: recordRepo },
        { provide: getRepositoryToken(BackupValidationEvent), useValue: eventRepo },
        { provide: BackupRestoreEvidenceService, useValue: evidenceService },
      ],
    }).compile();

    service = module.get<BackupRestoreTestService>(BackupRestoreTestService);

    // Reset env vars antes de cada teste
    delete process.env.BACKUP_RESTORE_TEST_ENABLED;
    delete process.env.BACKUP_RESTORE_TEST_DATABASE_URL;
    delete process.env.BACKUP_RESTORE_TEST_TIMEOUT_SECONDS;
    delete process.env.BACKUP_RESTORE_TEST_MAX_BACKUP_SIZE_MB;
    delete process.env.DB_HOST;
    delete process.env.DB_DATABASE;
    delete process.env.DB_PORT;
    delete process.env.DB_USER;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  // ─── isEnabled ─────────────────────────────────────────────────────────────

  describe('isEnabled()', () => {
    it('retorna false quando env não está definida', () => {
      expect(service.isEnabled()).toBe(false);
    });

    it('retorna true quando BACKUP_RESTORE_TEST_ENABLED=true', () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      expect(service.isEnabled()).toBe(true);
    });

    it('retorna false quando BACKUP_RESTORE_TEST_ENABLED=false', () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'false';
      expect(service.isEnabled()).toBe(false);
    });
  });

  // ─── getTimeoutMs ──────────────────────────────────────────────────────────

  describe('getTimeoutMs()', () => {
    it('retorna 300000ms por padrão', () => {
      expect(service.getTimeoutMs()).toBe(300_000);
    });

    it('converte segundos para ms corretamente', () => {
      process.env.BACKUP_RESTORE_TEST_TIMEOUT_SECONDS = '60';
      expect(service.getTimeoutMs()).toBe(60_000);
    });

    it('usa padrão em caso de valor inválido', () => {
      process.env.BACKUP_RESTORE_TEST_TIMEOUT_SECONDS = 'abc';
      expect(service.getTimeoutMs()).toBe(300_000);
    });
  });

  // ─── runRestoreTest — disabled ─────────────────────────────────────────────

  describe('runRestoreTest() — desabilitado', () => {
    it('retorna DISABLED quando env não configurada', async () => {
      const result = await service.runRestoreTest('scheduled');
      expect(result.status).toBe(BackupRestoreTestStatus.DISABLED);
      expect(eventRepo.save).toHaveBeenCalled();
    });

    it('retorna DISABLED quando BACKUP_RESTORE_TEST_ENABLED=false', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'false';
      const result = await service.runRestoreTest('manual');
      expect(result.status).toBe(BackupRestoreTestStatus.DISABLED);
    });

    it('não cria incidente quando desabilitado', async () => {
      const result = await service.runRestoreTest('scheduled');
      expect(result.status).toBe(BackupRestoreTestStatus.DISABLED);
      expect(result.safeErrorMessage).toBeNull();
    });
  });

  // ─── runRestoreTest — not_configured ──────────────────────────────────────

  describe('runRestoreTest() — não configurado', () => {
    it('retorna NOT_CONFIGURED quando URL ausente', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      const result = await service.runRestoreTest('scheduled');
      expect(result.status).toBe(BackupRestoreTestStatus.NOT_CONFIGURED);
    });

    it('registra evento not_configured', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      await service.runRestoreTest('scheduled');
      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'restore_test_not_configured' }),
      );
    });
  });

  // ─── validateRestoreUrlSafety ──────────────────────────────────────────────

  describe('validateRestoreUrlSafety()', () => {
    it('bloqueia quando URL é igual à DATABASE_URL de produção', () => {
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/pubsystem';
      const err = service.validateRestoreUrlSafety('postgresql://user:pass@localhost:5432/pubsystem');
      expect(err).toContain('DATABASE_URL');
      delete process.env.DATABASE_URL;
    });

    it('bloqueia quando URL aponta para mesmo host/porta/banco/user que produção', () => {
      process.env.DB_HOST = 'localhost';
      process.env.DB_PORT = '5432';
      process.env.DB_DATABASE = 'pubsystem';
      process.env.DB_USER = 'pubuser';
      const err = service.validateRestoreUrlSafety('postgresql://pubuser:pass@localhost:5432/pubsystem');
      expect(err).toContain('mesmo banco de produção');
    });

    it('permite URL diferente do banco de produção', () => {
      process.env.DB_HOST = 'localhost';
      process.env.DB_PORT = '5432';
      process.env.DB_DATABASE = 'pubsystem';
      process.env.DB_USER = 'pubuser';
      const err = service.validateRestoreUrlSafety('postgresql://pubuser:pass@localhost:5433/restore_test');
      expect(err).toBeNull();
    });

    it('retorna erro para URL inválida', () => {
      const err = service.validateRestoreUrlSafety('nao_e_uma_url_valida');
      expect(err).toContain('inválida');
    });
  });

  // ─── runRestoreTest — bloqueio por segurança ──────────────────────────────

  describe('runRestoreTest() — bloqueio de segurança', () => {
    it('retorna FAILED quando URL aponta para banco de produção', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://pubuser:pass@localhost:5432/pubsystem';
      process.env.DB_HOST = 'localhost';
      process.env.DB_PORT = '5432';
      process.env.DB_DATABASE = 'pubsystem';
      process.env.DB_USER = 'pubuser';
      const result = await service.runRestoreTest('manual');
      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(result.safeErrorMessage).toContain('mesmo banco de produção');
    });
  });

  // ─── runRestoreTest — execução concorrente ────────────────────────────────

  describe('runRestoreTest() — proteção contra execução concorrente', () => {
    it('retorna RUNNING quando já há execução em andamento', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@otherhost:5432/test';
      // Simular que isRunning=true internamente
      (service as any).isRunning = true;
      const result = await service.runRestoreTest('manual');
      expect(result.status).toBe(BackupRestoreTestStatus.RUNNING);
      (service as any).isRunning = false;
    });
  });

  // ─── safeguardError ────────────────────────────────────────────────────────

  describe('safeguardError()', () => {
    it('mascara connection string PostgreSQL', () => {
      const err = new Error('Falhou: postgresql://user:senha@localhost:5432/db');
      expect(service.safeguardError(err)).toContain('[DB_URL_MASKED]');
      expect(service.safeguardError(err)).not.toContain('senha');
    });

    it('mascara PGPASSWORD', () => {
      const err = new Error('PGPASSWORD=minha_senha_secreta falhou');
      expect(service.safeguardError(err)).toContain('[PGPASSWORD_MASKED]');
      expect(service.safeguardError(err)).not.toContain('minha_senha_secreta');
    });

    it('mascara path /app/', () => {
      const err = new Error('Arquivo /app/dist/main.js não encontrado');
      expect(service.safeguardError(err)).toContain('[PATH_MASKED]');
    });

    it('trata erro não-Error', () => {
      expect(service.safeguardError('string error')).toBe('Erro inesperado no restore test');
      expect(service.safeguardError(null)).toBe('Erro inesperado no restore test');
    });

    it('trunca mensagens longas em 500 chars', () => {
      const err = new Error('x'.repeat(1000));
      expect(service.safeguardError(err).length).toBeLessThanOrEqual(500);
    });
  });

  // ─── getLastResult — status + safeErrorMessage ────────────────────────────

  describe('getLastResult()', () => {
    it('retorna DISABLED quando env não configurada', async () => {
      const result = await service.getLastResult();
      expect(result.status).toBe(BackupRestoreTestStatus.DISABLED);
    });

    it('retorna NOT_CONFIGURED quando URL ausente', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      const result = await service.getLastResult();
      expect(result.status).toBe(BackupRestoreTestStatus.NOT_CONFIGURED);
    });

    it('retorna NOT_CONFIGURED quando não há registro no banco', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      const qb: any = {
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      (recordRepo as any).createQueryBuilder.mockReturnValue(qb);
      const result = await service.getLastResult();
      expect(result.status).toBe(BackupRestoreTestStatus.NOT_CONFIGURED);
    });

    it('não retorna safeErrorMessage quando status é passed — mesmo com dado legado no JSONB', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      const legacyRecord = {
        id: 'rec-1',
        fileName: 'backup_2026-05-30.sql.gz',
        fileSizeBytes: 1024,
        restoreTestStatus: 'passed',
        lastRestoreTestAt: new Date('2026-05-30T03:00:00Z'),
        metadata: {
          restoreTestStartedAt: '2026-05-30T02:59:00Z',
          restoreTestDurationMs: 45000,
          // erro legado de execução anterior com createdb -d
          restoreTestSafeError: 'psql falhou: Command failed: createdb -d [DB_URL_MASKED]',
          restoreTestSanityCounts: { migrations: 38, tenants: 2, plans: 4 },
        },
      } as any;
      const qb: any = {
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(legacyRecord),
      };
      (recordRepo as any).createQueryBuilder.mockReturnValue(qb);

      const result = await service.getLastResult();

      expect(result.status).toBe(BackupRestoreTestStatus.PASSED);
      expect(result.safeErrorMessage).toBeNull(); // erro legado não deve aparecer
      expect(result.sanityCounts).toEqual({ migrations: 38, tenants: 2, plans: 4 });
    });

    it('retorna safeErrorMessage quando status é failed', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      const failedRecord = {
        id: 'rec-2',
        fileName: 'backup_2026-05-31.sql.gz',
        fileSizeBytes: 2048,
        restoreTestStatus: 'failed',
        lastRestoreTestAt: new Date('2026-05-31T03:00:00Z'),
        metadata: {
          restoreTestStartedAt: '2026-05-31T02:59:00Z',
          restoreTestDurationMs: 5000,
          restoreTestSafeError: 'Tabelas essenciais ausentes no banco restaurado: migrations',
        },
      } as any;
      const qb: any = {
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(failedRecord),
      };
      (recordRepo as any).createQueryBuilder.mockReturnValue(qb);

      const result = await service.getLastResult();

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(result.safeErrorMessage).toBe('Tabelas essenciais ausentes no banco restaurado: migrations');
    });
  });

  // ─── persistTestResult — limpeza de erro legado ───────────────────────────

  describe('persistTestResult() — limpeza de campos antigos', () => {
    it('limpa restoreTestSafeError quando novo teste passou', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';

      const recordWithLegacyError = {
        id: 'rec-3',
        fileName: 'backup_test.sql.gz',
        fileSizeBytes: 1024,
        restoreTestStatus: 'failed',
        lastRestoreTestAt: new Date('2026-05-29T03:00:00Z'),
        metadata: {
          restoreTestStartedAt: '2026-05-29T02:59:00Z',
          restoreTestDurationMs: 5000,
          restoreTestSafeError: 'erro antigo de execução anterior',
          restoreTestSanityCounts: null,
        },
      } as any;

      const start = new Date('2026-05-30T03:00:00Z');
      const finish = new Date('2026-05-30T03:01:00Z');

      await (service as any).persistTestResult(
        recordWithLegacyError,
        BackupRestoreTestStatus.PASSED,
        start,
        finish,
        60000,
        null,
        { migrations: 38, tenants: 2, plans: 4 },
      );

      expect(recordRepo.update).toHaveBeenCalledWith(
        'rec-3',
        expect.objectContaining({
          restoreTestStatus: 'passed',
          metadata: expect.not.objectContaining({ restoreTestSafeError: expect.anything() }),
        }),
      );
    });

    it('mantém restoreTestSafeError quando teste falhou', async () => {
      const recordClean = {
        id: 'rec-4',
        fileName: 'backup_test2.sql.gz',
        fileSizeBytes: 1024,
        restoreTestStatus: 'passed',
        lastRestoreTestAt: new Date('2026-05-28T03:00:00Z'),
        metadata: {},
      } as any;

      const start = new Date('2026-05-30T03:00:00Z');
      const finish = new Date('2026-05-30T03:00:05Z');

      await (service as any).persistTestResult(
        recordClean,
        BackupRestoreTestStatus.FAILED,
        start,
        finish,
        5000,
        'psql falhou: exit 1',
        null,
      );

      expect(recordRepo.update).toHaveBeenCalledWith(
        'rec-4',
        expect.objectContaining({
          restoreTestStatus: 'failed',
          metadata: expect.objectContaining({ restoreTestSafeError: 'psql falhou: exit 1' }),
        }),
      );
    });
  });

  // ─── runRestoreTest — sem backup elegível ─────────────────────────────────

  describe('runRestoreTest() — sem backup elegível', () => {
    it('retorna SKIPPED quando não há backup disponível', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@otherhost:5433/restore_test';
      process.env.BACKUP_DIR = '/caminho/inexistente/backups_xyz';

      // Mock checkPsqlAvailable para não depender do psql real
      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      recordRepo.find.mockResolvedValue([]);

      const result = await service.runRestoreTest('scheduled');
      expect(result.status).toBe(BackupRestoreTestStatus.SKIPPED);

      delete process.env.BACKUP_DIR;
    });
  });

  // ─── restore byte identity ────────────────────────────────────────────────

  describe('restore byte identity', () => {
    let tmpDir: string;

    const sha256 = (data: string | Buffer) => crypto.createHash('sha256').update(data).digest('hex');

    const makeRecord = (fileName: string, contents: string | Buffer): BackupRecord => ({
      id: 'backup-byte-identity-1',
      fileName,
      filePath: null,
      relativePath: fileName,
      fileSizeBytes: Buffer.byteLength(contents),
      extension: path.extname(fileName),
      backupType: 'database',
      origin: 'automatic',
      status: 'ok',
      detectedAt: new Date('2026-08-09T00:00:00Z'),
      lastModifiedAt: new Date('2026-08-09T00:00:00Z'),
      ageHours: 1,
      checksumSha256: sha256(contents).toUpperCase(),
      isEmpty: false,
      isRecent: true,
      isReadable: true,
      existsPhysically: true,
      isProtected: false,
      protectedReason: null,
      statusReason: null,
      integrityStatus: 'valid',
      restoreTestStatus: 'not_configured',
      lastRestoreTestAt: null,
      lastValidationAt: null,
      deletedAt: null,
      metadata: null,
      events: [],
      restoreEvidences: [],
      createdAt: new Date('2026-08-09T00:00:00Z'),
      updatedAt: new Date('2026-08-09T00:00:00Z'),
    });

    const configureEnabledRestore = () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@restore-host:5432/restore_db';
      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'runSanityQueries').mockResolvedValue({ migrations: 1, tenants: 1, plans: 1 });
    };

    const mockSuccessfulRestoreChildren = () => {
      const spawnCalls: Array<{ cmd: string; args: string[]; received: Buffer[] }> = [];
      jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string, args: string[]) => {
        const child = new EventEmitter() as any;
        const received: Buffer[] = [];
        spawnCalls.push({ cmd, args, received });
        child.stderr = new PassThrough();
        child.stdout = new PassThrough();
        child.stdin = new Writable({
          write(chunk, _encoding, callback) {
            received.push(Buffer.from(chunk));
            callback();
          },
          final(callback) {
            if (cmd === 'gunzip') {
              child.stdout.end();
            }
            setImmediate(() => child.emit('close', 0));
            callback();
          },
        });
        child.kill = jest.fn();
        return child;
      });
      return spawnCalls;
    };

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-byte-identity-'));
      process.env.BACKUP_DIR = tmpDir;
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      delete process.env.BACKUP_DIR;
    });

    it('normaliza e valida expected/pre-restore SHA-256 com bytes reais', async () => {
      const contents = 'CREATE TABLE t(id int);';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);

      const verified = await (service as any).verifyArtifactBeforeRestore(record, filePath);

      expect(verified.expectedChecksumSha256).toBe(sha256(contents));
      expect(verified.preRestoreChecksumSha256).toBe(sha256(contents));
      expect(verified.artifactSizeBytes).toBe(Buffer.byteLength(contents));
    });

    it('falha fechado quando expected checksum está ausente', async () => {
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, 'SELECT 1;');
      const record = { ...makeRecord(fileName, 'SELECT 1;'), checksumSha256: null } as BackupRecord;

      await expect((service as any).verifyArtifactBeforeRestore(record, filePath))
        .rejects.toMatchObject({ safeErrorCode: 'EXPECTED_CHECKSUM_MISSING' });
    });

    it('falha fechado quando expected checksum é malformado', async () => {
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, 'SELECT 1;');
      const record = { ...makeRecord(fileName, 'SELECT 1;'), checksumSha256: 'not-a-sha' } as BackupRecord;

      await expect((service as any).verifyArtifactBeforeRestore(record, filePath))
        .rejects.toMatchObject({ safeErrorCode: 'EXPECTED_CHECKSUM_MALFORMED' });
    });

    it('falha fechado quando size atual diverge do BackupRecord', async () => {
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, 'SELECT 1;');
      const record = { ...makeRecord(fileName, 'SELECT 1;'), fileSizeBytes: 999 } as BackupRecord;

      await expect((service as any).verifyArtifactBeforeRestore(record, filePath))
        .rejects.toMatchObject({ safeErrorCode: 'SIZE_MISMATCH' });
    });

    it('TOCTOU lifecycle: substituição same-size após pre-hash produz terminal NOT PROVEN', async () => {
      configureEnabledRestore();
      const first = 'SELECT 1;';
      const second = 'SELECT 2;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, first);
      const record = makeRecord(fileName, first);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      mockSuccessfulRestoreChildren();
      evidenceService.markPreVerified.mockImplementationOnce(async () => {
        fs.writeFileSync(filePath, second);
      });

      const result = await service.runRestoreTest('manual');

      expect(Buffer.byteLength(first)).toBe(Buffer.byteLength(second));
      expect(sha256(first)).not.toBe(sha256(second));
      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markPreVerified).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        checksumSha256: sha256(first),
      }));
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.FAILED,
        byteIdentityStatus: 'mismatch',
        safeErrorCode: 'CHECKSUM_MISMATCH',
      }));
      expect(recordRepo.update).not.toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({ restoreTestStatus: BackupRestoreTestStatus.PASSED }),
      );
    });

    it('somente marca PROVEN depois de consumed hash, restore e sanity passarem', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@restore-host:5432/restore_db';
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);

      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(sha256(contents));
      jest.spyOn(service as any, 'runSanityQueries').mockResolvedValue({ migrations: 1, tenants: 1, plans: 1 });

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.PASSED);
      expect(evidenceService.markConsumedVerified).toHaveBeenCalledWith(expect.any(String), {
        checksumSha256: sha256(contents),
        verifiedAt: expect.any(Date),
      });
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.PASSED,
        byteIdentityStatus: 'proven',
      }));
    });

    it('sanity failure não pode produzir PROVEN mesmo com hashes iguais', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@restore-host:5432/restore_db';
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);

      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(sha256(contents));
      jest.spyOn(service as any, 'runSanityQueries').mockRejectedValue(new Error('Tabelas essenciais ausentes no banco restaurado: tenants'));

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.FAILED,
        byteIdentityStatus: expect.not.stringMatching('proven'),
        safeErrorCode: 'SANITY_CHECK_FAILED',
      }));
    });

    it('retry preserva histórico com restoreRunId novo por tentativa', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@restore-host:5432/restore_db';
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);

      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(sha256(contents));
      jest.spyOn(service as any, 'runSanityQueries').mockResolvedValue({ migrations: 1, tenants: 1, plans: 1 });

      await service.runRestoreTest('manual');
      await service.runRestoreTest('manual');

      const runIds = evidenceService.createAttempt.mock.calls.map(([input]) => input.restoreRunId);
      expect(runIds[0]).toEqual(expect.any(String));
      expect(runIds[1]).toEqual(expect.any(String));
      expect(runIds[0]).not.toBe(runIds[1]);
    });

    it.each([
      ['custom dump', 'backup.dump', 'pg_restore'],
      ['SQL plano', 'backup.sql', 'psql'],
    ])('%s usa stdin controlado e não passa filePath ao subprocesso', async (_label, fileName, expectedCommand) => {
      const contents = 'SELECT 1;';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const spawnCalls: Array<{ cmd: string; args: string[] }> = [];

      jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string, args: string[]) => {
        spawnCalls.push({ cmd, args });
        const child = new EventEmitter() as any;
        child.stderr = new PassThrough();
        child.stdout = new PassThrough();
        child.stdin = new Writable({
          write(_chunk, _encoding, callback) { callback(); },
          final(callback) {
            setImmediate(() => child.emit('close', 0));
            callback();
          },
        });
        child.kill = jest.fn();
        return child;
      });

      const consumed = await (service as any).execRestoreCommand(
        filePath,
        fileName,
        'postgresql://user:pass@restore-host:5432/restore_db',
        'restore_temp',
      );

      expect(consumed).toBe(sha256(contents));
      expect(spawnCalls[0].cmd).toBe(expectedCommand);
      expect(spawnCalls[0].args).not.toContain(filePath);
      expect(spawnCalls[0].args).not.toContain('-f');
      if (expectedCommand === 'psql') {
        expect(spawnCalls[0].args).toEqual(expect.arrayContaining(['-X', '--set', 'ON_ERROR_STOP=on']));
      }
    });

    it('.sql.gz usa gzip real e hasheia bytes comprimidos enviados ao gunzip stdin', async () => {
      const plainSql = Buffer.from('SELECT 1;');
      const compressedBytes = zlib.gzipSync(plainSql);
      const fileName = 'backup.sql.gz';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, compressedBytes);
      const spawnCalls = mockSuccessfulRestoreChildren();

      const consumed = await (service as any).execRestoreCommand(
        filePath,
        fileName,
        'postgresql://user:pass@restore-host:5432/restore_db',
        'restore_temp',
      );

      expect(consumed).toBe(sha256(compressedBytes));
      expect(consumed).not.toBe(sha256(plainSql));
      expect(spawnCalls.map((call) => ({ cmd: call.cmd, args: call.args }))).toEqual([
        { cmd: 'gunzip', args: ['-c'] },
        { cmd: 'psql', args: ['-X', '--set', 'ON_ERROR_STOP=on', '-d', expect.stringContaining('/restore_temp'), '--quiet'] },
      ]);
      expect(spawnCalls.flatMap((call) => call.args)).not.toContain(filePath);
      expect(Buffer.concat(spawnCalls[0].received)).toEqual(compressedBytes);
    });

    it('falha fechado quando psql retorna erro SQL no restore por stdin', async () => {
      configureEnabledRestore();
      const contents = 'SELECT broken_statement;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string, args: string[]) => {
        const child = new EventEmitter() as any;
        child.stderr = new PassThrough();
        child.stdout = new PassThrough();
        child.stdin = new Writable({
          write(_chunk, _encoding, callback) { callback(); },
          final(callback) {
            setImmediate(() => child.emit('close', cmd === 'psql' && args.includes('ON_ERROR_STOP=on') ? 1 : 0));
            callback();
          },
        });
        child.kill = jest.fn();
        return child;
      });

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.FAILED,
        byteIdentityStatus: expect.not.stringMatching('proven'),
        safeErrorCode: 'RESTORE_PROCESS_FAILED',
      }));
    });

    it('early child exit/stdin failure produz NOT PROVEN sem digest parcial aceito', async () => {
      configureEnabledRestore();
      const contents = 'SELECT 1;\n'.repeat(1000);
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      const originalCreateReadStream = fs.createReadStream;
      let readCount = 0;
      jest.spyOn(fs, 'createReadStream').mockImplementation((p: fs.PathLike) => {
        readCount += 1;
        if (readCount === 1) {
          return originalCreateReadStream(p);
        }
        const source = new PassThrough();
        setImmediate(() => source.write(Buffer.from(contents)));
        return source as unknown as fs.ReadStream;
      });
      jest.spyOn(childProcess, 'spawn').mockImplementation(() => {
        const child = new EventEmitter() as any;
        child.stderr = new PassThrough();
        child.stdout = new PassThrough();
        child.stdin = new Writable({
          write(_chunk, _encoding, callback) {
            setImmediate(() => child.emit('close', 1));
            callback(new Error('EPIPE'));
          },
        });
        child.kill = jest.fn();
        return child;
      });

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markConsumedVerified).not.toHaveBeenCalled();
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        byteIdentityStatus: expect.not.stringMatching('proven'),
      }));
    });

    it('stream read error durante consumed read produz NOT PROVEN', async () => {
      configureEnabledRestore();
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      mockSuccessfulRestoreChildren();
      evidenceService.markPreVerified.mockImplementationOnce(async () => {
        fs.unlinkSync(filePath);
      });

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markConsumedVerified).not.toHaveBeenCalled();
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        safeErrorCode: 'STREAM_FAILED',
        byteIdentityStatus: 'unavailable',
      }));
    });

    it('pre evidence update affected=0 impede criação do banco temporário e restore', async () => {
      configureEnabledRestore();
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      const execRestoreSpy = jest.spyOn(service as any, 'execRestoreCommand');
      evidenceService.markPreVerified.mockRejectedValueOnce(new Error('Restore evidence persistence failed: mark_pre_verified'));

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect((service as any).execWithTimeout).not.toHaveBeenCalled();
      expect(execRestoreSpy).not.toHaveBeenCalled();
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.FAILED,
        byteIdentityStatus: expect.not.stringMatching('proven'),
      }));
    });

    it('consumed evidence update affected=0 bloqueia PROVEN antes de sanity e caller PASSED', async () => {
      configureEnabledRestore();
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(sha256(contents));
      evidenceService.markConsumedVerified.mockRejectedValueOnce(new Error('Restore evidence persistence failed: mark_consumed_verified'));

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect((service as any).runSanityQueries).not.toHaveBeenCalled();
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        restoreStatus: BackupRestoreTestStatus.FAILED,
        byteIdentityStatus: expect.not.stringMatching('proven'),
      }));
      expect(recordRepo.update).not.toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({ restoreTestStatus: BackupRestoreTestStatus.PASSED }),
      );
    });

    it('.sql.gz falha fechado quando gunzip falha mesmo com psql aparentemente bem-sucedido', async () => {
      configureEnabledRestore();
      const compressedBytes = zlib.gzipSync(Buffer.from('SELECT 1;'));
      const fileName = 'backup.sql.gz';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, compressedBytes);
      const record = makeRecord(fileName, compressedBytes);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string) => {
        const child = new EventEmitter() as any;
        child.stderr = new PassThrough();
        child.stdout = new PassThrough();
        child.stdin = new Writable({
          write(_chunk, _encoding, callback) { callback(); },
          final(callback) {
            if (cmd === 'gunzip') {
              child.stdout.end();
            }
            setImmediate(() => child.emit('close', cmd === 'gunzip' ? 1 : 0));
            callback();
          },
        });
        child.kill = jest.fn();
        return child;
      });

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(evidenceService.markTerminal).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        safeErrorCode: 'DECOMPRESSION_FAILED',
        byteIdentityStatus: expect.not.stringMatching('proven'),
      }));
    });

    it('terminal evidence affected=0 bloqueia caller PASSED e summary PASSED', async () => {
      configureEnabledRestore();
      const contents = 'SELECT 1;';
      const fileName = 'backup.sql';
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents);
      const record = makeRecord(fileName, contents);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath });
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(sha256(contents));
      evidenceService.markTerminal.mockRejectedValueOnce(new Error('Restore evidence persistence failed: mark_terminal'));

      const result = await service.runRestoreTest('manual');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(recordRepo.update).not.toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({ restoreTestStatus: BackupRestoreTestStatus.PASSED }),
      );
    });
  });
});
