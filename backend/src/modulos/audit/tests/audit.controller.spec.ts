import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { AuditController } from '../audit.controller';
import { AuditService } from '../audit.service';
import { RolesGuard } from '../../../auth/guards/roles.guard';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { Cargo } from '../../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../../auth/decorators/roles.decorator';
import { AuditAction } from '../entities/audit-log.entity';

const mockAuditService = {
  findAll: jest.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 0 } }),
  getEntityHistory: jest.fn().mockResolvedValue([]),
  getUserActivity: jest.fn().mockResolvedValue([]),
  generateReport: jest.fn().mockResolvedValue([]),
  getStatistics: jest.fn().mockResolvedValue({ totalLogs: 0, byAction: [], byEntity: [], topUsers: [] }),
  getFailedLogins: jest.fn().mockResolvedValue([]),
};

const makeUser = (cargo: Cargo) => ({
  id: 'user-1',
  cargo,
  tenantId: 'tenant-1',
  email: `${cargo.toLowerCase()}@test.com`,
});

const buildGuardedModule = async () => {
  const module: TestingModule = await Test.createTestingModule({
    controllers: [AuditController],
    providers: [
      { provide: AuditService, useValue: mockAuditService },
      RolesGuard,
      Reflector,
    ],
  })
    .overrideGuard(JwtAuthGuard)
    .useValue({ canActivate: () => true })
    .compile();

  return module;
};

// ─────────────────────────────────────────────────────────────────────────────
describe('AuditController — Roles @Roles(ADMIN, GERENTE)', () => {
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildGuardedModule();
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
  });

  const makeContext = (cargo: Cargo) => ({
    getHandler: () => AuditController.prototype.findAll,
    getClass: () => AuditController,
    switchToHttp: () => ({
      getRequest: () => ({ user: makeUser(cargo) }),
    }),
    getType: () => 'http',
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => ({}),
    switchToWs: () => ({}),
  });

  describe('Decorators no controller', () => {
    it('deve ter @Roles com ADMIN e GERENTE no nível do controller', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, AuditController);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('deve ter exatamente 2 roles declaradas (ADMIN e GERENTE)', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, AuditController);
      expect(roles).toHaveLength(2);
    });

    it('não deve incluir cargos operacionais nas roles do controller', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, AuditController);
      const operacionais = [Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER];
      operacionais.forEach((cargo) => {
        expect(roles).not.toContain(cargo);
      });
    });
  });

  describe('RolesGuard — roles autorizadas', () => {
    it('ADMIN → canActivate retorna true', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.ADMIN) as any);
      expect(result).toBe(true);
    });

    it('GERENTE → canActivate retorna true', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.GERENTE) as any);
      expect(result).toBe(true);
    });

    it('SUPER_ADMIN → canActivate retorna true (bypass automático)', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN) as any);
      expect(result).toBe(true);
    });
  });

  describe('RolesGuard — roles bloqueadas (retorna false → NestJS emite 403)', () => {
    it('GARCOM → canActivate retorna false', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.GARCOM) as any);
      expect(result).toBe(false);
    });

    it('CAIXA → canActivate retorna false', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.CAIXA) as any);
      expect(result).toBe(false);
    });

    it('COZINHEIRO → canActivate retorna false', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO) as any);
      expect(result).toBe(false);
    });

    it('COZINHA (alias legado) → canActivate retorna false', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.COZINHA) as any);
      expect(result).toBe(false);
    });

    it('BARTENDER → canActivate retorna false', () => {
      const result = rolesGuard.canActivate(makeContext(Cargo.BARTENDER) as any);
      expect(result).toBe(false);
    });
  });

  describe('Endpoints — comportamento funcional (ADMIN)', () => {
    let controller: AuditController;

    beforeEach(async () => {
      const module = await buildGuardedModule();
      controller = module.get<AuditController>(AuditController);
      jest.clearAllMocks();
    });

    it('findAll → delega para auditService.findAll', async () => {
      await controller.findAll();
      expect(mockAuditService.findAll).toHaveBeenCalledTimes(1);
    });

    it('findAll com filtros → passa args corretamente', async () => {
      await controller.findAll(
        'func-1',
        'Produto',
        'entity-1',
        AuditAction.LOGIN,
        '2026-01-01',
        '2026-12-31',
        1,
        20,
      );
      expect(mockAuditService.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          funcionarioId: 'func-1',
          entityName: 'Produto',
          entityId: 'entity-1',
          action: AuditAction.LOGIN,
          page: 1,
          limit: 20,
        }),
      );
    });

    it('getEntityHistory → delega para auditService.getEntityHistory', async () => {
      await controller.getEntityHistory('Produto', 'entity-1');
      expect(mockAuditService.getEntityHistory).toHaveBeenCalledWith('Produto', 'entity-1');
    });

    it('getUserActivity → delega para auditService.getUserActivity', async () => {
      await controller.getUserActivity('func-1', 10);
      expect(mockAuditService.getUserActivity).toHaveBeenCalledWith('func-1', 10);
    });

    it('generateReport → delega para auditService.generateReport', async () => {
      await controller.generateReport();
      expect(mockAuditService.generateReport).toHaveBeenCalledTimes(1);
    });

    it('getStatistics → delega para auditService.getStatistics', async () => {
      await controller.getStatistics();
      expect(mockAuditService.getStatistics).toHaveBeenCalledWith(undefined, undefined);
    });

    it('getFailedLogins → delega para auditService.getFailedLogins', async () => {
      await controller.getFailedLogins(25);
      expect(mockAuditService.getFailedLogins).toHaveBeenCalledWith(25);
    });
  });
});
