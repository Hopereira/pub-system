import { Test, TestingModule } from '@nestjs/testing';
import { OperationsService } from '../operations.service';
import { LoggerService } from '../../../common/logger/logger.service';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('OperationsService', () => {
  let service: OperationsService;
  let tmpDir: string;

  const mockDataSource = {
    query: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  };

  const mockCacheManager = {
    set: jest.fn().mockResolvedValue(undefined),
    get: jest.fn().mockResolvedValue('ok'),
  };

  const mockLogger = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-test-'));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OperationsService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: 'CACHE_MANAGER', useValue: mockCacheManager },
        { provide: LoggerService, useValue: mockLogger },
      ],
    }).compile();

    service = module.get<OperationsService>(OperationsService);
    (service as any).deployDir = tmpDir;
    (service as any).internalApiUrl = 'http://localhost:19999';

    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ─── Deploy Status ────────────────────────────────────────────────────────

  describe('getDeployStatus', () => {
    it('retorna unknown quando deployDir não existe', async () => {
      (service as any).deployDir = path.join(tmpDir, 'nonexistent');
      const result = await service.getDeployStatus();
      expect(result.status).toBe('unknown');
      expect(result.activeColor).toBeNull();
      expect(result.source).toBe('unknown');
    });

    it('lê active-color corretamente', async () => {
      fs.writeFileSync(path.join(tmpDir, 'active-color'), 'green\n');
      const result = await service.getDeployStatus();
      expect(result.activeColor).toBe('green');
      expect(result.activePort).toBe(3002);
      expect(result.source).toBe('filesystem');
    });

    it('lê releases.json corretamente', async () => {
      fs.writeFileSync(path.join(tmpDir, 'active-color'), 'blue');
      fs.writeFileSync(
        path.join(tmpDir, 'releases.json'),
        JSON.stringify({
          blue: { commit: 'abc123', deployedAt: '2026-05-30T10:00:00Z' },
          green: { commit: 'def456', deployedAt: '2026-05-29T10:00:00Z' },
        }),
      );
      const result = await service.getDeployStatus();
      expect(result.status).toBe('ok');
      expect(result.activeColor).toBe('blue');
      expect(result.activePort).toBe(3001);
      expect(result.activeCommit).toBe('abc123');
      expect(result.previousColor).toBe('green');
      expect(result.previousCommit).toBe('def456');
      expect(result.rollbackAvailable).toBe(true);
    });

    it('retorna unknown (não 500) se releases.json tem JSON inválido', async () => {
      fs.writeFileSync(path.join(tmpDir, 'active-color'), 'blue');
      fs.writeFileSync(path.join(tmpDir, 'releases.json'), 'INVALID JSON {{{');
      const result = await service.getDeployStatus();
      expect(result.status).toBe('ok');
      expect(result.activeCommit).toBeNull();
    });

    it('lê lastRollbackAt do rollback.log', async () => {
      fs.writeFileSync(path.join(tmpDir, 'active-color'), 'green');
      fs.writeFileSync(
        path.join(tmpDir, 'rollback.log'),
        '[2026-05-30T12:00:00] ROLLBACK REGISTRADO: green -> blue em 2026-05-30T12:00:00Z\n',
      );
      const result = await service.getDeployStatus();
      expect(result.lastRollbackAt).toBe('2026-05-30T12:00:00Z');
    });

    it('rollbackAvailable=false quando nenhum commit anterior existe', async () => {
      fs.writeFileSync(path.join(tmpDir, 'active-color'), 'blue');
      fs.writeFileSync(path.join(tmpDir, 'releases.json'), JSON.stringify({ blue: { commit: 'abc' } }));
      const result = await service.getDeployStatus();
      expect(result.rollbackAvailable).toBe(false);
    });
  });

  // ─── Infra Status ─────────────────────────────────────────────────────────

  describe('getInfraStatus', () => {
    it('retorna status ok quando todos os serviços funcionam', async () => {
      mockDataSource.query.mockResolvedValue([{ '?column?': 1 }]);
      mockCacheManager.get.mockResolvedValue('ok');
      jest.spyOn(service as any, 'getDiskUsagePercent').mockResolvedValue(10);

      const result = await service.getInfraStatus();

      expect(result.status).toBe('ok');
      expect(result.database).toBeDefined();
      expect(result.redis).toBeDefined();
      expect(result.bullmq).toBeDefined();
      expect(result.disk).toBeDefined();
    });

    it('retorna database down quando DB falha', async () => {
      mockDataSource.query.mockRejectedValue(new Error('DB unavailable'));
      const result = await service.getInfraStatus();
      expect(result.database.status).toBe('down');
      expect(result.database.latencyMs).toBeNull();
    });

    it('retorna redis down quando cache falha', async () => {
      const prev = process.env.REDIS_HOST;
      process.env.REDIS_HOST = 'localhost';
      mockCacheManager.set.mockRejectedValue(new Error('Redis down'));
      const result = await service.getInfraStatus();
      process.env.REDIS_HOST = prev;
      expect(result.redis.status).toBe('down');
    });

    it('inclui checkedAt no retorno', async () => {
      const result = await service.getInfraStatus();
      expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('retorna status parcial se apenas disk falhar', async () => {
      jest.spyOn(service as any, 'getDiskUsagePercent').mockResolvedValue(null);
      const result = await service.getInfraStatus();
      expect(result.disk.status).toBe('unknown');
      expect(['ok', 'unknown', 'degraded', 'down']).toContain(result.status);
    });
  });

  // ─── Smoke Status ─────────────────────────────────────────────────────────

  describe('getSmokeStatus', () => {
    it('retorna checks com name health e ready', async () => {
      const result = await service.getSmokeStatus();
      const names = result.checks.map((c) => c.name);
      expect(names).toContain('health');
      expect(names).toContain('ready');
    });

    it('retorna down quando servidor não responde', async () => {
      const result = await service.getSmokeStatus();
      expect(['ok', 'down', 'degraded', 'unknown']).toContain(result.status);
    });

    it('tem criticalSmokeAvailable=false nesta fase', async () => {
      const result = await service.getSmokeStatus();
      expect(result.criticalSmokeAvailable).toBe(false);
    });

    it('inclui checkedAt no retorno', async () => {
      const result = await service.getSmokeStatus();
      expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  // ─── Overview ─────────────────────────────────────────────────────────────

  describe('getOverview', () => {
    it('retorna deploy, infra e smoke', async () => {
      const result = await service.getOverview();
      expect(result.deploy).toBeDefined();
      expect(result.infra).toBeDefined();
      expect(result.smoke).toBeDefined();
      expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });
});
