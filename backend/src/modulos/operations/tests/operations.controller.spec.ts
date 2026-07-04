import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@nestjs/common';
import { OperationsController } from '../operations.controller';
import { OperationsService } from '../operations.service';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../../common/guards/super-admin.guard';

const mockDeployStatus = {
  status: 'ok',
  activeColor: 'green',
  activePort: 3002,
  activeCommit: 'abc123',
  activeImage: 'pub-backend-green:latest',
  deployedAt: '2026-05-30T10:00:00Z',
  previousColor: 'blue',
  previousCommit: 'def456',
  lastRollbackAt: null,
  rollbackAvailable: true,
  source: 'filesystem',
  checkedAt: '2026-05-30T12:00:00Z',
};

const mockInfraStatus = {
  status: 'ok',
  redis: { status: 'ok', latencyMs: 3, mode: 'redis' },
  bullmq: { status: 'ok', mode: 'redis', queues: ['audit'] },
  disk: { status: 'ok', usedPercent: 27, freeGb: null, totalGb: null, thresholdWarning: 80, thresholdCritical: 90, path: '/' },
  database: { status: 'ok', latencyMs: 5 },
  checkedAt: '2026-05-30T12:00:00Z',
};

const mockSmokeStatus = {
  status: 'ok',
  checks: [
    { name: 'health', status: 'ok', latencyMs: 10, httpStatus: 200 },
    { name: 'ready', status: 'ok', latencyMs: 15, httpStatus: 200 },
  ],
  criticalSmokeAvailable: false,
  criticalSmokeReason: 'Credenciais sintéticas ainda não configuradas.',
  checkedAt: '2026-05-30T12:00:00Z',
};

const mockOperationsService = {
  getDeployStatus: jest.fn().mockResolvedValue(mockDeployStatus),
  getInfraStatus: jest.fn().mockResolvedValue(mockInfraStatus),
  getSmokeStatus: jest.fn().mockResolvedValue(mockSmokeStatus),
  getOverview: jest.fn().mockResolvedValue({ deploy: mockDeployStatus, infra: mockInfraStatus, smoke: mockSmokeStatus, checkedAt: '2026-05-30T12:00:00Z' }),
};

const superAdminUser = { cargo: 'SUPER_ADMIN', sub: 'u1', email: 'sa@test.com' };
const regularUser = { cargo: 'ADMIN', sub: 'u2', email: 'a@test.com' };
const forbiddenUsers = [
  { cargo: 'ADMIN', sub: 'u-admin', email: 'admin@test.com' },
  { cargo: 'GERENTE', sub: 'u-gerente', email: 'gerente@test.com' },
  { cargo: 'CAIXA', sub: 'u-caixa', email: 'caixa@test.com' },
  { cargo: 'GARCOM', sub: 'u-garcom', email: 'garcom@test.com' },
];

describe('OperationsController', () => {
  let controller: OperationsController;

  it('mantém defesa dupla com JwtAuthGuard e SuperAdminGuard no controller', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, OperationsController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(SuperAdminGuard);
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OperationsController],
      providers: [{ provide: OperationsService, useValue: mockOperationsService }],
    }).compile();
    controller = module.get<OperationsController>(OperationsController);
    jest.clearAllMocks();
  });

  // ─── Access control ───────────────────────────────────────────────────────

  describe('access control — SUPER_ADMIN only', () => {
    it('deploy-status: bloqueia usuário não-SUPER_ADMIN', async () => {
      await expect(controller.getDeployStatus(regularUser)).rejects.toThrow(ForbiddenException);
    });

    it('infra-status: bloqueia usuário não-SUPER_ADMIN', async () => {
      await expect(controller.getInfraStatus(regularUser)).rejects.toThrow(ForbiddenException);
    });

    it('smoke-status: bloqueia usuário não-SUPER_ADMIN', async () => {
      await expect(controller.getSmokeStatus(regularUser)).rejects.toThrow(ForbiddenException);
    });

    it('overview: bloqueia usuário não-SUPER_ADMIN', async () => {
      await expect(controller.getOverview(regularUser)).rejects.toThrow(ForbiddenException);
    });

    it.each([
      ['deploy-status', (user: any) => controller.getDeployStatus(user), mockOperationsService.getDeployStatus],
      ['infra-status', (user: any) => controller.getInfraStatus(user), mockOperationsService.getInfraStatus],
      ['smoke-status', (user: any) => controller.getSmokeStatus(user), mockOperationsService.getSmokeStatus],
      ['overview', (user: any) => controller.getOverview(user), mockOperationsService.getOverview],
    ])('%s: bloqueia roles tenant antes de chamar service', async (_name, call, serviceMethod) => {
      for (const user of forbiddenUsers) {
        jest.clearAllMocks();
        await expect(call(user)).rejects.toThrow(ForbiddenException);
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });
  });

  // ─── deploy-status ────────────────────────────────────────────────────────

  describe('getDeployStatus', () => {
    it('retorna deploy status para SUPER_ADMIN', async () => {
      const result = await controller.getDeployStatus(superAdminUser);
      expect(result.status).toBe('ok');
      expect(result.activeColor).toBe('green');
      expect(result.activePort).toBe(3002);
      expect(result.rollbackAvailable).toBe(true);
      expect(mockOperationsService.getDeployStatus).toHaveBeenCalledTimes(1);
    });
  });

  // ─── infra-status ─────────────────────────────────────────────────────────

  describe('getInfraStatus', () => {
    it('retorna infra status para SUPER_ADMIN', async () => {
      const result = await controller.getInfraStatus(superAdminUser);
      expect(result.status).toBe('ok');
      expect(result.redis.status).toBe('ok');
      expect(result.database.status).toBe('ok');
      expect(mockOperationsService.getInfraStatus).toHaveBeenCalledTimes(1);
    });
  });

  // ─── smoke-status ─────────────────────────────────────────────────────────

  describe('getSmokeStatus', () => {
    it('retorna smoke status para SUPER_ADMIN', async () => {
      const result = await controller.getSmokeStatus(superAdminUser);
      expect(result.status).toBe('ok');
      expect(result.checks).toHaveLength(2);
      expect(result.criticalSmokeAvailable).toBe(false);
      expect(mockOperationsService.getSmokeStatus).toHaveBeenCalledTimes(1);
    });
  });

  // ─── overview ─────────────────────────────────────────────────────────────

  describe('getOverview', () => {
    it('retorna overview completo para SUPER_ADMIN', async () => {
      const result = await controller.getOverview(superAdminUser);
      expect(result.deploy).toBeDefined();
      expect(result.infra).toBeDefined();
      expect(result.smoke).toBeDefined();
      expect(mockOperationsService.getOverview).toHaveBeenCalledTimes(1);
    });
  });
});
