import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { BackupRestoreTestService, BackupRestoreTestStatus } from '../backup-restore-test.service';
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

  beforeEach(async () => {
    recordRepo = makeRepo<BackupRecord>();
    eventRepo = makeRepo<BackupValidationEvent>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupRestoreTestService,
        { provide: getRepositoryToken(BackupRecord), useValue: recordRepo },
        { provide: getRepositoryToken(BackupValidationEvent), useValue: eventRepo },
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
    jest.resetAllMocks();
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

  describe('isConfigured()', () => {
    it('retorna false quando a feature está desabilitada', () => {
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      expect(service.isConfigured()).toBe(false);
    });

    it('retorna false quando a URL de restore está ausente', () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      expect(service.isConfigured()).toBe(false);
    });

    it('retorna true quando feature e URL estão presentes', () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      expect(service.isConfigured()).toBe(true);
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

    it('retorna NOT_TESTED quando não há restore executado', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      const qb: any = {
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      (recordRepo as any).createQueryBuilder.mockReturnValue(qb);
      const result = await service.getLastResult();
      expect(result.status).toBe(BackupRestoreTestStatus.NOT_TESTED);
    });

    it('rebaixa PASS legado sem estado de cleanup para NOT_TESTED', async () => {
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

      expect(result.status).toBe(BackupRestoreTestStatus.NOT_TESTED);
      expect(result.restoreStatus).toBe('unknown');
      expect(result.cleanupStatus).toBe('unknown');
      expect(result.safeErrorMessage).toBeNull(); // erro legado não deve aparecer
      expect(result.sanityCounts).toEqual({ migrations: 38, tenants: 2, plans: 4 });
    });

    it('mantém PASSED quando as fases foram explicitamente confirmadas', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://user:pass@other:5433/test';
      const verifiedRecord = {
        id: 'rec-verified-pass',
        fileName: 'backup_verified.sql',
        fileSizeBytes: 1024,
        restoreTestStatus: 'passed',
        lastRestoreTestAt: new Date('2026-05-30T03:00:00Z'),
        metadata: { restoreTestRestoreStatus: 'passed', restoreTestCleanupStatus: 'passed' },
      } as any;
      const qb: any = {
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(verifiedRecord),
      };
      (recordRepo as any).createQueryBuilder.mockReturnValue(qb);

      const result = await service.getLastResult();

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.PASSED, restoreStatus: 'passed', cleanupStatus: 'passed' });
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

  // ─── execRestoreCommand — strict SQL ─────────────────────────────────────

  describe('execRestoreCommand() — strict SQL', () => {
    it('passa ON_ERROR_STOP para restore plain .sql', async () => {
      const execSpy = jest
        .spyOn(service as any, 'execWithTimeout')
        .mockResolvedValue(undefined);

      await (service as any).execRestoreCommand(
        '/tmp/backup.sql',
        'backup.sql',
        'postgresql://user:pass@localhost:5433/restore',
        'restore_test_1',
      );

      expect(execSpy).toHaveBeenCalledWith(
        'psql',
        expect.arrayContaining(['-v', 'ON_ERROR_STOP=1', '-f', '/tmp/backup.sql']),
        expect.any(Number),
      );
    });

    it('passa ON_ERROR_STOP para restore .sql.gz via psql', async () => {
      const childProcess = require('child_process');
      const spawned: Array<{ cmd: string; args: string[] }> = [];
      const spawnSpy = jest
        .spyOn(childProcess, 'spawn')
        .mockImplementation((cmd: string, args: string[]) => {
          spawned.push({ cmd, args });
          const proc = new EventEmitter() as any;
          proc.stdout = new PassThrough();
          proc.stdin = new PassThrough();
          proc.stderr = new PassThrough();
          proc.kill = jest.fn();
          process.nextTick(() => proc.emit('close', 0));
          return proc;
        });

      await (service as any).execPipedRestoreGzip(
        '/tmp/backup.sql.gz',
        'postgresql://user:pass@localhost:5433/restore_test_1',
        30_000,
      );

      expect(spawnSpy).toHaveBeenCalled();
      expect(spawned).toContainEqual({
        cmd: 'psql',
        args: expect.arrayContaining(['-v', 'ON_ERROR_STOP=1']),
      });
      spawnSpy.mockRestore();
    });

    it('trata EPIPE após falha antecipada do psql e encerra o gunzip', async () => {
      const childProcess = require('child_process');
      const spawned: Array<{ cmd: string; proc: any }> = [];
      const spawnSpy = jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string) => {
        const proc = new EventEmitter() as any;
        proc.stdout = new PassThrough();
        proc.stdin = new PassThrough();
        proc.stderr = new PassThrough();
        proc.kill = jest.fn(() => {
          if (cmd === 'gunzip') process.nextTick(() => proc.emit('close', 143));
        });
        spawned.push({ cmd, proc });
        return proc;
      });

      const restore = (service as any).execPipedRestoreGzip(
        '/tmp/large-backup.sql.gz',
        'postgresql://user:pass@localhost:5433/restore_test_1',
        30_000,
      );
      const psql = spawned.find(({ cmd }) => cmd === 'psql')!.proc;
      const gunzip = spawned.find(({ cmd }) => cmd === 'gunzip')!.proc;

      psql.emit('close', 1);
      psql.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));

      await expect(restore).rejects.toThrow('Restore falhou (exit 1)');
      expect(gunzip.kill).toHaveBeenCalledWith('SIGTERM');
      spawnSpy.mockRestore();
    });

    it('falha quando o gunzip encerra com exit non-zero', async () => {
      const childProcess = require('child_process');
      const spawned: Array<{ cmd: string; proc: any }> = [];
      const spawnSpy = jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string) => {
        const proc = new EventEmitter() as any;
        proc.stdout = new PassThrough();
        proc.stdin = new PassThrough();
        proc.stderr = new PassThrough();
        proc.kill = jest.fn(() => {
          if (cmd === 'psql') process.nextTick(() => proc.emit('close', 143));
        });
        spawned.push({ cmd, proc });
        return proc;
      });

      const restore = (service as any).execPipedRestoreGzip('/tmp/corrupt.sql.gz', 'postgresql://restore', 30_000);
      const gunzip = spawned.find(({ cmd }) => cmd === 'gunzip')!.proc;
      gunzip.emit('close', 2);

      await expect(restore).rejects.toThrow('gunzip falhou (exit 2)');
      expect(spawned.find(({ cmd }) => cmd === 'psql')!.proc.kill).toHaveBeenCalledWith('SIGTERM');
      spawnSpy.mockRestore();
    });

    it('resolve quando gunzip e psql encerram com exit zero', async () => {
      const childProcess = require('child_process');
      const spawned: Array<{ cmd: string; proc: any }> = [];
      const spawnSpy = jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string) => {
        const proc = new EventEmitter() as any;
        proc.stdout = new PassThrough();
        proc.stdin = new PassThrough();
        proc.stderr = new PassThrough();
        proc.kill = jest.fn();
        spawned.push({ cmd, proc });
        return proc;
      });

      const restore = (service as any).execPipedRestoreGzip('/tmp/valid.sql.gz', 'postgresql://restore', 30_000);
      spawned.find(({ cmd }) => cmd === 'gunzip')!.proc.emit('close', 0);
      spawned.find(({ cmd }) => cmd === 'psql')!.proc.emit('close', 0);

      await expect(restore).resolves.toBeUndefined();
      spawnSpy.mockRestore();
    });

    it('encerra os dois processos e falha no timeout', async () => {
      const childProcess = require('child_process');
      const spawned: Array<{ cmd: string; proc: any }> = [];
      const spawnSpy = jest.spyOn(childProcess, 'spawn').mockImplementation((cmd: string) => {
        const proc = new EventEmitter() as any;
        proc.stdout = new PassThrough();
        proc.stdin = new PassThrough();
        proc.stderr = new PassThrough();
        proc.kill = jest.fn(() => process.nextTick(() => proc.emit('close', 143)));
        spawned.push({ cmd, proc });
        return proc;
      });

      const restore = (service as any).execPipedRestoreGzip('/tmp/hanging.sql.gz', 'postgresql://restore', 10);

      await expect(restore).rejects.toThrow('Timeout após 0s no restore');
      expect(spawned).toHaveLength(2);
      expect(spawned.every(({ proc }) => proc.kill.mock.calls[0]?.[0] === 'SIGTERM')).toBe(true);
      spawnSpy.mockRestore();
    });
  });

  // ─── runRestoreTest — restore failure ────────────────────────────────────

  describe('runRestoreTest() — erro SQL no restore', () => {
    it('retorna FAILED quando o restore SQL falha', async () => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL =
        'postgresql://user:pass@localhost:5433/restore';

      const record = {
        id: 'rec-sql-fail',
        fileName: 'backup.sql',
        fileSizeBytes: 1024,
        metadata: {},
      } as any;

      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({
        record,
        filePath: '/tmp/backup.sql',
      });
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest
        .spyOn(service as any, 'execRestoreCommand')
        .mockRejectedValue(new Error('psql falhou: SQL error'));
      jest.spyOn(service as any, 'dropTempDb').mockResolvedValue(undefined);

      const result = await service.runRestoreTest('scheduled');

      expect(result.status).toBe(BackupRestoreTestStatus.FAILED);
      expect(result.safeErrorMessage).toContain('psql falhou');
      expect(recordRepo.update).toHaveBeenCalledWith(
        'rec-sql-fail',
        expect.objectContaining({
          restoreTestStatus: BackupRestoreTestStatus.FAILED,
        }),
      );
    });
  });

  describe('runRestoreTest() — resultados independentes de restore e cleanup', () => {
    const prepareRun = (recordId: string) => {
      process.env.BACKUP_RESTORE_TEST_ENABLED = 'true';
      process.env.BACKUP_RESTORE_TEST_DATABASE_URL = 'postgresql://test:secret@localhost:5433/restore_test';
      const record = { id: recordId, fileName: 'backup.sql', fileSizeBytes: 1024, metadata: {} } as any;

      jest.spyOn(service as any, 'checkPsqlAvailable').mockResolvedValue(true);
      jest.spyOn(service as any, 'findLatestEligibleBackup').mockResolvedValue({ record, filePath: '/tmp/backup.sql' });
      jest.spyOn(service as any, 'execWithTimeout').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'execRestoreCommand').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'runSanityQueries').mockResolvedValue({ migrations: 1, tenants: 1, plans: 1 });
      return record;
    };

    it('passa somente quando restore, sanity e cleanup passam e persiste as fases', async () => {
      const record = prepareRun('rec-all-pass');

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.PASSED, restoreStatus: 'passed', cleanupStatus: 'passed' });
      expect(recordRepo.update).toHaveBeenLastCalledWith('rec-all-pass', expect.objectContaining({
        restoreTestStatus: BackupRestoreTestStatus.PASSED,
        metadata: expect.objectContaining({ restoreTestRestoreStatus: 'passed', restoreTestCleanupStatus: 'passed' }),
      }));
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_passed' }));
    });

    it('mantém falha do restore quando cleanup passa', async () => {
      prepareRun('rec-restore-fail');
      jest.spyOn(service as any, 'execRestoreCommand').mockRejectedValue(new Error('restore interno falhou'));

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'failed', cleanupStatus: 'passed' });
      expect(result.safeErrorMessage).toContain('restore interno falhou');
      expect(recordRepo.update).toHaveBeenLastCalledWith('rec-restore-fail', expect.objectContaining({
        restoreTestStatus: BackupRestoreTestStatus.FAILED,
        metadata: expect.objectContaining({ restoreTestRestoreStatus: 'failed', restoreTestCleanupStatus: 'passed' }),
      }));
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_failed', status: BackupRestoreTestStatus.FAILED }));
      expect(eventRepo.save).not.toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_passed' }));
    });

    it('reprova o resultado se cleanup falhar após restore bem-sucedido', async () => {
      prepareRun('rec-cleanup-fail');
      jest.spyOn(service as any, 'execWithTimeout')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('DROP falhou postgres://test:secret@db:5432/db password=hidden'));

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'passed', cleanupStatus: 'failed' });
      expect(result.safeErrorMessage).toContain('DB_URL_MASKED');
      expect(result.safeErrorMessage).toContain('PASSWORD_MASKED');
      expect(result.safeErrorMessage).not.toContain('secret');
      expect(recordRepo.update).toHaveBeenLastCalledWith('rec-cleanup-fail', expect.objectContaining({
        restoreTestStatus: BackupRestoreTestStatus.FAILED,
        metadata: expect.objectContaining({ restoreTestRestoreStatus: 'passed', restoreTestCleanupStatus: 'failed' }),
      }));
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        eventType: 'restore_test_failed', status: BackupRestoreTestStatus.FAILED,
        message: expect.stringContaining('PASSWORD_MASKED'),
      }));
      expect(eventRepo.save).not.toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_passed' }));
    });

    it('preserva ambos erros sanitizados quando restore e cleanup falham', async () => {
      prepareRun('rec-both-fail');
      jest.spyOn(service as any, 'execRestoreCommand').mockRejectedValue(new Error('restore deu erro'));
      jest.spyOn(service as any, 'execWithTimeout')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('DROP falhou postgresql://test:secret@db:5432/db'));

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'failed', cleanupStatus: 'failed' });
      expect(result.safeErrorMessage).toContain('restore deu erro');
      expect(result.safeErrorMessage).toContain('DROP falhou');
      expect(result.safeErrorMessage).toContain('DB_URL_MASKED');
      expect(result.safeErrorMessage).not.toContain('secret');
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_failed' }));
    });

    it('registra falha inesperada de persistência sem apagar o êxito técnico das fases', async () => {
      prepareRun('rec-persist-fail');
      recordRepo.update.mockImplementation(async (_id: any, values: any) => {
        if (values.restoreTestStatus === BackupRestoreTestStatus.PASSED) {
          throw new Error('falha password=private-value');
        }
        return {} as any;
      });

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'passed', cleanupStatus: 'passed' });
      expect(result.safeErrorMessage).toContain('PASSWORD_MASKED');
      expect(result.safeErrorMessage).not.toContain('private-value');
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_failed' }));
    });

    it('tenta cleanup após rejeição ambígua do CREATE e registra fases separadas', async () => {
      prepareRun('rec-create-fail');
      jest.spyOn(service as any, 'execWithTimeout')
        .mockRejectedValueOnce(new Error('CREATE timeout'))
        .mockResolvedValueOnce(undefined);

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'not_run', cleanupStatus: 'passed' });
      expect((service as any).execWithTimeout).toHaveBeenCalledTimes(2);
      expect((service as any).execWithTimeout).toHaveBeenLastCalledWith(
        'psql',
        expect.arrayContaining([expect.stringMatching(/^DROP DATABASE IF EXISTS "restore_test_/)]),
        30_000,
      );
      expect(recordRepo.update).toHaveBeenLastCalledWith('rec-create-fail', expect.objectContaining({
        restoreTestStatus: BackupRestoreTestStatus.FAILED,
        metadata: expect.objectContaining({ restoreTestRestoreStatus: 'not_run', restoreTestCleanupStatus: 'passed' }),
      }));
    });

    it('reseta a guarda e retorna FAILED quando a persistência inicial falha', async () => {
      prepareRun('rec-start-persist-fail');
      recordRepo.update.mockRejectedValueOnce(new Error('falha ao gravar RUNNING'));

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'not_run', cleanupStatus: 'not_run' });
      expect((service as any).isRunning).toBe(false);
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_failed' }));
    });

    it('registra FAILED e libera nova execução quando o evento inicial falha', async () => {
      prepareRun('rec-start-event-fail');
      eventRepo.save.mockRejectedValueOnce(new Error('falha ao registrar evento RUNNING'));

      const result = await service.runRestoreTest('manual');

      expect(result).toMatchObject({ status: BackupRestoreTestStatus.FAILED, restoreStatus: 'not_run', cleanupStatus: 'not_run' });
      expect((service as any).isRunning).toBe(false);
      expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'restore_test_failed' }));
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
});
