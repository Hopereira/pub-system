import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { AmbienteController } from './ambiente.controller';
import { AmbienteService } from './ambiente.service';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';

const mockAmbienteService = {
  create: jest.fn().mockResolvedValue({ id: 'amb-1' }),
  findAll: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({ id: 'amb-1' }),
  update: jest.fn().mockResolvedValue({ id: 'amb-1' }),
  remove: jest.fn().mockResolvedValue(undefined),
};

const buildModule = async () =>
  Test.createTestingModule({
    controllers: [AmbienteController],
    providers: [
      { provide: AmbienteService, useValue: mockAmbienteService },
      RolesGuard,
      Reflector,
    ],
  }).compile();

const makeContext = (cargo: Cargo, handler: (...args: unknown[]) => unknown) => ({
  getHandler: () => handler,
  getClass: () => AmbienteController,
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
  getType: () => 'http',
  getArgs: () => [],
  getArgByIndex: () => undefined,
  switchToRpc: () => ({}),
  switchToWs: () => ({}),
});

describe('AmbienteController', () => {
  let controller: AmbienteController;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildModule();
    controller = module.get<AmbienteController>(AmbienteController);
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  // ─── GET /ambientes — findAll ───────────────────────────────────────────────
  describe('GET /ambientes — @Roles', () => {
    const handler = AmbienteController.prototype.findAll;

    it('deve incluir GERENTE nas roles de findAll', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('deve incluir ADMIN nas roles de findAll', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('SUPER_ADMIN → canActivate true (bypass)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });

    it('findAll → delega para ambienteService.findAll', async () => {
      await controller.findAll();
      expect(mockAmbienteService.findAll).toHaveBeenCalledTimes(1);
    });
  });

  // ─── GET /ambientes/:id — findOne ───────────────────────────────────────────
  describe('GET /ambientes/:id — @Roles', () => {
    const handler = AmbienteController.prototype.findOne;

    it('deve incluir GERENTE nas roles de findOne', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });
  });

  // ─── POST /ambientes — create (ADMIN only) ──────────────────────────────────
  describe('POST /ambientes — @Roles(ADMIN)', () => {
    const handler = AmbienteController.prototype.create;

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (ADMIN only)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });
  });

  describe('PUT /ambientes/:id — @Roles(ADMIN)', () => {
    const handler = AmbienteController.prototype.update;

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (ADMIN only)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });
  });

  describe('DELETE /ambientes/:id — @Roles(ADMIN)', () => {
    const handler = AmbienteController.prototype.remove;

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (ADMIN only)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });
  });
});
