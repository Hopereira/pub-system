import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { TurnoController } from './turno.controller';
import { TurnoService } from './turno.service';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { FeatureGuard } from '../../common/tenant';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';

const mockTurnoService = {
  checkIn: jest.fn().mockResolvedValue({ id: 'turno-1', ativo: true }),
  checkOut: jest.fn().mockResolvedValue({ id: 'turno-1', ativo: false }),
  getFuncionariosAtivos: jest.fn().mockResolvedValue([]),
  getTurnosFuncionario: jest.fn().mockResolvedValue([]),
  getEstatisticasFuncionario: jest.fn().mockResolvedValue({ totalHoras: 0 }),
  getTurnoAtivo: jest.fn().mockResolvedValue(null),
  getMeuStatus: jest.fn().mockResolvedValue({ hasActiveTurno: false, requiresCheckIn: true }),
};

const buildModule = async () =>
  Test.createTestingModule({
    controllers: [TurnoController],
    providers: [
      { provide: TurnoService, useValue: mockTurnoService },
      RolesGuard,
      Reflector,
    ],
  })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
    .overrideGuard(FeatureGuard).useValue({ canActivate: () => true })
    .compile();

const makeContext = (cargo: Cargo, handler: (...args: unknown[]) => unknown) => ({
  getHandler: () => handler,
  getClass: () => TurnoController,
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
  getType: () => 'http',
  getArgs: () => [],
  getArgByIndex: () => undefined,
  switchToRpc: () => ({}),
  switchToWs: () => ({}),
});

describe('TurnoController', () => {
  let controller: TurnoController;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildModule();
    controller = module.get<TurnoController>(TurnoController);
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  // ─── POST /turnos/check-in ──────────────────────────────────────────────────
  describe('POST /turnos/check-in — @Roles(todos os cargos operacionais)', () => {
    const handler = TurnoController.prototype.checkIn;

    it('deve incluir todos os cargos operacionais nas roles de check-in', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.COZINHA);
      expect(roles).toContain(Cargo.BARTENDER);
      expect(roles).toContain(Cargo.CAIXA);
    });

    it('GARCOM → canActivate true (garçom faz check-in para iniciar turno)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('checkIn → usa funcionarioId do JWT (não do body)', async () => {
      const req = { user: { id: 'func-jwt-id', cargo: Cargo.GARCOM } } as any;
      const dto = { funcionarioId: 'outro-id-ignorado' } as any;
      await controller.checkIn(dto, req);
      expect(mockTurnoService.checkIn).toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 'func-jwt-id' }),
      );
    });
  });

  // ─── POST /turnos/check-out ─────────────────────────────────────────────────
  describe('POST /turnos/check-out — @Roles(todos os cargos operacionais)', () => {
    const handler = TurnoController.prototype.checkOut;

    it('returns the documented HTTP 200 status', () => {
      expect(reflector.get<number>(HTTP_CODE_METADATA, handler)).toBe(200);
    });

    it('deve incluir todos os cargos operacionais nas roles de check-out', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.CAIXA);
      expect(roles).toContain(Cargo.BARTENDER);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('checkOut → usa funcionarioId do JWT (não do body)', async () => {
      const req = { user: { id: 'func-jwt-id', cargo: Cargo.GARCOM } } as any;
      const dto = {} as any;
      await controller.checkOut(dto, req);
      expect(mockTurnoService.checkOut).toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 'func-jwt-id' }),
      );
    });
  });

  // ─── GET /turnos/ativos ─────────────────────────────────────────────────────
  describe('GET /turnos/ativos — @Roles(ADMIN,GERENTE,CAIXA)', () => {
    const handler = TurnoController.prototype.getFuncionariosAtivos;

    it('deve incluir ADMIN, GERENTE e CAIXA nas roles de ativos', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.CAIXA);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true (gerente pode ver quem está em turno ativo)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate false (garçom não pode ver lista de ativos geral)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });

    it('getFuncionariosAtivos → delega para turnoService.getFuncionariosAtivos', async () => {
      await controller.getFuncionariosAtivos();
      expect(mockTurnoService.getFuncionariosAtivos).toHaveBeenCalledTimes(1);
    });
  });

  // ─── GET /turnos/funcionario/:id ────────────────────────────────────────────
  describe('GET /turnos/funcionario/:id — @Roles(todos)', () => {
    const handler = TurnoController.prototype.getTurnosFuncionario;

    it('deve incluir todos os cargos operacionais nas roles de getTurnosFuncionario', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.CAIXA);
      expect(roles).toContain(Cargo.BARTENDER);
    });

    it('GARCOM → canActivate true (pode ver próprio histórico)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('SUPER_ADMIN → canActivate true (bypass)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN, handler) as any)).toBe(true);
    });

    it('getTurnosFuncionario → delega para turnoService.getTurnosFuncionario', async () => {
      await controller.getTurnosFuncionario('func-1');
      expect(mockTurnoService.getTurnosFuncionario).toHaveBeenCalledWith('func-1', undefined, undefined);
    });
  });

  // ─── GET /turnos/funcionario/:id/estatisticas — JWT only ───────────────────
  describe('GET /turnos/funcionario/:id/estatisticas — JWT only (sem @Roles)', () => {
    const handler = TurnoController.prototype.getEstatisticasFuncionario;

    it('não deve ter roles restritas (qualquer autenticado pode ver estatísticas)', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('getEstatisticasFuncionario → delega para turnoService.getEstatisticasFuncionario', async () => {
      await controller.getEstatisticasFuncionario('func-1');
      expect(mockTurnoService.getEstatisticasFuncionario).toHaveBeenCalledWith('func-1', undefined, undefined);
    });
  });

  // ─── GET /turnos/funcionario/:id/ativo — JWT only ──────────────────────────
  describe('GET /turnos/funcionario/:id/ativo — JWT only (sem @Roles)', () => {
    const handler = TurnoController.prototype.getTurnoAtivo;

    it('não deve ter roles restritas', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('getTurnoAtivo → delega para turnoService.getTurnoAtivo', async () => {
      await controller.getTurnoAtivo('func-1');
      expect(mockTurnoService.getTurnoAtivo).toHaveBeenCalledWith('func-1');
    });
  });

  // ─── GET /turnos/me/status — JWT only ──────────────────────────────────────
  describe('GET /turnos/me/status — JWT only (sem @Roles)', () => {
    const handler = TurnoController.prototype.getMeuStatus;

    it('não deve ter roles restritas (revalidação frontend — qualquer autenticado)', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('getMeuStatus → passa id e cargo do JWT para turnoService.getMeuStatus', async () => {
      const req = { user: { id: 'func-jwt-id', cargo: Cargo.GARCOM } } as any;
      await controller.getMeuStatus(req);
      expect(mockTurnoService.getMeuStatus).toHaveBeenCalledWith('func-jwt-id', Cargo.GARCOM);
    });

    it('getMeuStatus com CAIXA → passa cargo CAIXA corretamente', async () => {
      const req = { user: { id: 'caixa-id', cargo: Cargo.CAIXA } } as any;
      await controller.getMeuStatus(req);
      expect(mockTurnoService.getMeuStatus).toHaveBeenCalledWith('caixa-id', Cargo.CAIXA);
    });

    it('getMeuStatus com ADMIN → passa cargo ADMIN (não requer checkin)', async () => {
      const req = { user: { id: 'admin-id', cargo: Cargo.ADMIN } } as any;
      await controller.getMeuStatus(req);
      expect(mockTurnoService.getMeuStatus).toHaveBeenCalledWith('admin-id', Cargo.ADMIN);
    });
  });

  // ─── Segurança: check-in usa JWT id, não body id ───────────────────────────
  describe('Segurança: check-in/check-out não aceitam funcionarioId do body', () => {
    it('check-in sobrescreve funcionarioId do body com id do JWT', async () => {
      const req = { user: { id: 'jwt-real-id', cargo: Cargo.GARCOM } } as any;
      await controller.checkIn({ funcionarioId: 'body-id-malicioso' } as any, req);
      expect(mockTurnoService.checkIn).toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 'jwt-real-id' }),
      );
      expect(mockTurnoService.checkIn).not.toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 'body-id-malicioso' }),
      );
    });

    it('check-out sobrescreve funcionarioId do body com id do JWT', async () => {
      const req = { user: { id: 'jwt-real-id', cargo: Cargo.CAIXA } } as any;
      await controller.checkOut({ funcionarioId: 'body-id-malicioso' } as any, req);
      expect(mockTurnoService.checkOut).toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 'jwt-real-id' }),
      );
    });
  });
});
