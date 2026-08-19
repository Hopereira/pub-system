import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import * as crypto from 'crypto';
import { BackupMonitorService } from '../backup-monitor.service';
import { BackupRestoreTestService } from '../backup-restore-test.service';
import { BackupRecord } from '../entities/backup-record.entity';
import { BackupValidationEvent } from '../entities/backup-validation-event.entity';

// Integração com fs/zlib REAIS (sem jest.mock('fs')).
// Regression para o bug do validador gzip que lia apenas os primeiros 64 KB
// (createReadStream { start: 0, end: 65535 }) e marcava backups > 64 KB como
// 'invalid' por receber um stream gzip truncado.

const makeRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn().mockResolvedValue([]),
  save: jest.fn().mockImplementation(async (e: any) => e),
  create: jest.fn().mockImplementation((e: any) => e),
});

const makeDataSource = () => ({ query: jest.fn() });

describe('BackupMonitorService — validação gzip (fs/zlib reais)', () => {
  let service: BackupMonitorService;
  let recordRepo: ReturnType<typeof makeRepo>;
  let eventRepo: ReturnType<typeof makeRepo>;
  let tmpDir: string;

  const baseRecord = (fileName: string): Partial<BackupRecord> => ({
    id: 'rec-1',
    fileName,
    integrityStatus: 'unknown',
    status: 'ok',
    isRecent: true,
    isReadable: true,
    isEmpty: false,
    existsPhysically: true,
    checksumSha256: null,
  });

  beforeEach(async () => {
    recordRepo = makeRepo();
    eventRepo = makeRepo();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-gzip-test-'));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupMonitorService,
        { provide: getRepositoryToken(BackupRecord), useValue: recordRepo },
        { provide: getRepositoryToken(BackupValidationEvent), useValue: eventRepo },
        { provide: DataSource, useValue: makeDataSource() },
        {
          provide: BackupRestoreTestService,
          useValue: {
            isEnabled: jest.fn().mockReturnValue(false),
            isConfigured: jest.fn().mockReturnValue(false),
          },
        },
      ],
    }).compile();

    service = module.get<BackupMonitorService>(BackupMonitorService);
    (service as any).backupDir = fs.realpathSync(tmpDir);
    (service as any).maxAgeHours = 24;
    (service as any).minSizeBytes = 1024;
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  // Gera um SQL grande (> limite) com marcadores reais de pg_dump.
  // Usa conteúdo ALEATÓRIO para que o gzip resultante não comprima abaixo de
  // 64 KB — necessário para exercitar o bug da leitura parcial.
  function buildLargeSql(targetBytes: number): Buffer {
    const header = '-- PostgreSQL database dump\nSET statement_timeout = 0;\nCREATE TABLE clientes (id serial);\n';
    let body = header;
    let i = 0;
    while (Buffer.byteLength(body, 'utf8') < targetBytes) {
      const rand = crypto.randomBytes(48).toString('hex');
      body += `INSERT INTO clientes VALUES (${i}, '${rand}');\n`;
      i++;
    }
    return Buffer.from(body, 'utf8');
  }

  it('1) .sql.gz válido MAIOR que 64 KB deve resultar integrityStatus=valid', async () => {
    const sql = buildLargeSql(200 * 1024); // 200 KB de SQL
    const gz = zlib.gzipSync(sql);
    // garantir que o .gz comprimido também é > 64 KB para exercitar o bug
    expect(gz.length).toBeGreaterThan(64 * 1024);

    const fileName = 'backup_pubsystem_2026-06-15T14-49-27-739Z.sql.gz';
    fs.writeFileSync(path.join(tmpDir, fileName), gz);
    recordRepo.findOne.mockResolvedValue(baseRecord(fileName) as any);

    const result = await service.validateBackupFile(fileName);
    expect(result.integrityStatus).toBe('valid');
    expect(result.statusReason).toBeNull();
  });

  it('2) gzip TRUNCADO deve resultar integrityStatus=invalid', async () => {
    const sql = buildLargeSql(200 * 1024);
    const gz = zlib.gzipSync(sql);
    // Truncar removendo o footer (CRC32/ISIZE) e parte do corpo
    const truncated = gz.subarray(0, Math.floor(gz.length / 2));

    const fileName = 'backup_truncado.sql.gz';
    fs.writeFileSync(path.join(tmpDir, fileName), truncated);
    recordRepo.findOne.mockResolvedValue(baseRecord(fileName) as any);

    const result = await service.validateBackupFile(fileName);
    expect(result.integrityStatus).toBe('invalid');
    expect(result.statusReason).toBe('Arquivo gzip inválido ou corrompido');
  });

  it('3) SQL puro salvo com extensão .sql.gz deve resultar integrityStatus=invalid', async () => {
    const sql = buildLargeSql(100 * 1024); // SQL puro, NÃO comprimido
    const fileName = 'backup_sql_puro.sql.gz';
    fs.writeFileSync(path.join(tmpDir, fileName), sql);
    recordRepo.findOne.mockResolvedValue(baseRecord(fileName) as any);

    const result = await service.validateBackupFile(fileName);
    expect(result.integrityStatus).toBe('invalid');
    // magic bytes inválidos → motivo de gzip inválido
    expect(result.statusReason).toBe('Arquivo gzip inválido ou corrompido');
  });

  it('4) arquivo que passa em gunzip (descompressão completa) NÃO pode ser invalid', async () => {
    const sql = buildLargeSql(150 * 1024);
    const gz = zlib.gzipSync(sql);
    const fileName = 'backup_ok_150kb.sql.gz';
    fs.writeFileSync(path.join(tmpDir, fileName), gz);
    recordRepo.findOne.mockResolvedValue(baseRecord(fileName) as any);

    // Sanidade: o próprio zlib consegue descomprimir o arquivo inteiro
    expect(() => zlib.gunzipSync(fs.readFileSync(path.join(tmpDir, fileName)))).not.toThrow();

    const result = await service.validateBackupFile(fileName);
    expect(result.integrityStatus).not.toBe('invalid');
  });

  it('5) validateBackupFile atualiza integrityStatus=valid e persiste no repositório', async () => {
    const sql = buildLargeSql(120 * 1024);
    const gz = zlib.gzipSync(sql);
    const fileName = 'backup_persist.sql.gz';
    fs.writeFileSync(path.join(tmpDir, fileName), gz);
    recordRepo.findOne.mockResolvedValue(baseRecord(fileName) as any);

    const result = await service.validateBackupFile(fileName);
    expect(result.integrityStatus).toBe('valid');
    expect(recordRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ integrityStatus: 'valid', status: expect.any(String) }),
    );
  });
});
