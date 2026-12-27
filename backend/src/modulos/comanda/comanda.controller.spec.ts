import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ComandaController } from './comanda.controller';
import { ComandaService } from './comanda.service';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator';
import { SKIP_TENANT_GUARD } from '../../common/tenant/guards/tenant.guard';
import { SKIP_RATE_LIMIT } from '../../common/tenant/guards/tenant-rate-limit.guard';

const mockComandaService = {
  create: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  createPublicWithAccess: jest.fn().mockResolvedValue({
    comanda: { id: 'cmd-1' },
    publicAccessToken: 'capability-token',
    expiresAt: '2026-08-21T00:00:00.000Z',
  }),
  findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
  findOne: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  findAbertaByMesaId: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  findByPontoEntrega: jest.fn().mockResolvedValue([]),
  fecharComanda: jest.fn().mockResolvedValue({ id: 'cmd-1', status: 'FECHADA' }),
  update: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  remove: jest.fn().mockResolvedValue(undefined),
  search: jest.fn().mockResolvedValue([]),
  recuperarComandaPublica: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  findPublicOne: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  issuePublicAccess: jest.fn().mockResolvedValue({
    comandaId: 'cmd-1',
    publicAccessToken: 'capability-token',
    expiresAt: '2026-08-21T00:00:00.000Z',
  }),
  updateLocal: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  updatePontoEntrega: jest.fn().mockResolvedValue({ id: 'cmd-1' }),
  findAgregadosPublic: jest.fn().mockResolvedValue([]),
};

const buildModule = async () =>
  Test.createTestingModule({
    controllers: [ComandaController],
    providers: [
      { provide: ComandaService, useValue: mockComandaService },
      RolesGuard,
      Reflector,
    ],
  })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
    .overrideGuard(EmployeeSessionGuard).useValue({ canActivate: () => true })
    .compile();

const makeContext = (cargo: Cargo, handler: (...args: unknown[]) => unknown) => ({
  getHandler: () => handler,
  getClass: () => ComandaController,
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
  getType: () => 'http',
  getArgs: () => [],
  getArgByIndex: () => undefined,
  switchToRpc: () => ({}),
  switchToWs: () => ({}),
});

describe('ComandaController', () => {
  let controller: ComandaController;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildModule();
    controller = module.get<ComandaController>(ComandaController);
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('POST /comandas — legacy compatibility lock', () => {
    it('retorna exatamente a Comanda legada sem wrapper', async () => {
      const legacyComanda = { id: 'legacy-cmd', status: 'ABERTA' };
      mockComandaService.create.mockResolvedValueOnce(legacyComanda);

      const result = await controller.create({ mesaId: 'mesa-1' } as any);

      expect(result).toBe(legacyComanda);
      expect(mockComandaService.create).toHaveBeenCalledWith({ mesaId: 'mesa-1' });
    });
  });

  describe('POST /comandas/public — public create issuer', () => {
    const handler = ComandaController.prototype.createPublic;

    it('mantém o endpoint público e preserva os bypasses históricos necessários', () => {
      expect(reflector.get(IS_PUBLIC_KEY, handler)).toBe(true);
      expect(reflector.get(SKIP_TENANT_GUARD, handler)).toBe(true);
      expect(reflector.get(SKIP_RATE_LIMIT, handler)).toBe(true);
    });

    it('delega somente para createPublicWithAccess e retorna o wrapper', async () => {
      const dto = { paginaEventoId: 'pagina-1' };

      const result = await controller.createPublic(dto as any);

      expect(mockComandaService.createPublicWithAccess).toHaveBeenCalledWith(dto);
      expect(result).toEqual({
        comanda: { id: 'cmd-1' },
        publicAccessToken: 'capability-token',
        expiresAt: '2026-08-21T00:00:00.000Z',
      });
      expect(mockComandaService.create).not.toHaveBeenCalled();
    });
  });

  // ─── GET /comandas — findAll ────────────────────────────────────────────────
  describe('GET /comandas — @Roles(ADMIN,GERENTE,GARCOM,CAIXA)', () => {
    const handler = ComandaController.prototype.findAll;

    it('deve incluir ADMIN, GERENTE, GARCOM e CAIXA nas roles', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.CAIXA);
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

    it('SUPER_ADMIN → canActivate true (bypass)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false (não tem acesso a listagem de comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });

    it('findAll → delega para comandaService.findAll', async () => {
      await controller.findAll({} as any);
      expect(mockComandaService.findAll).toHaveBeenCalledTimes(1);
    });
  });

  // ─── POST /comandas/:id/public-token — issuePublicAccess ──────────────────
  describe('POST /comandas/:id/public-token — @Roles(ADMIN,GARCOM)', () => {
    const handler = ComandaController.prototype.issuePublicAccess;

    it('deve permitir somente ADMIN e GARCOM', () => {
      expect(reflector.get<Cargo[]>(ROLES_KEY, handler)).toEqual([
        Cargo.ADMIN,
        Cargo.GARCOM,
      ]);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it.each([Cargo.GERENTE, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.BARTENDER])(
      '%s → canActivate false',
      (cargo) => {
        expect(rolesGuard.canActivate(makeContext(cargo, handler) as any)).toBe(false);
      },
    );

    it('delega o UUID exclusivamente ao service', async () => {
      await controller.issuePublicAccess('cmd-1');
      expect(mockComandaService.issuePublicAccess).toHaveBeenCalledWith('cmd-1');
    });
  });

  // ─── GET /comandas/search ───────────────────────────────────────────────────
  describe('GET /comandas/search — @Roles(todos os cargos)', () => {
    const handler = ComandaController.prototype.search;

    it('deve incluir todos os cargos operacionais nas roles de search', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.CAIXA);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.COZINHA);
      expect(roles).toContain(Cargo.BARTENDER);
    });

    it('COZINHEIRO → canActivate true (pode buscar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });

    it('search → delega para comandaService.search', async () => {
      await controller.search('mesa 5');
      expect(mockComandaService.search).toHaveBeenCalledWith('mesa 5');
    });
  });

  // ─── GET /comandas/:id — findOne ────────────────────────────────────────────
  describe('GET /comandas/:id — @Roles(ADMIN,GERENTE,GARCOM,CAIXA)', () => {
    const handler = ComandaController.prototype.findOne;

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

    it('COZINHEIRO → canActivate false (não pode ver comanda pelo id)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('findOne → delega para comandaService.findOne', async () => {
      await controller.findOne('cmd-id-1');
      expect(mockComandaService.findOne).toHaveBeenCalledWith('cmd-id-1');
    });
  });

  // ─── PATCH /comandas/:id/fechar — fecharComanda ─────────────────────────────
  describe('PATCH /comandas/:id/fechar — @Roles(ADMIN,GERENTE,CAIXA)', () => {
    const handler = ComandaController.prototype.fecharComanda;

    it('deve incluir apenas ADMIN, GERENTE e CAIXA nas roles de fechar comanda', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.CAIXA);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate false (garçom não pode fechar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false (cozinheiro não pode fechar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });

    it('fecharComanda → delega para comandaService.fecharComanda', async () => {
      await controller.fecharComanda('cmd-1', {} as any, { id: 'u1', cargo: 'CAIXA' });
      expect(mockComandaService.fecharComanda).toHaveBeenCalledWith('cmd-1', {}, { id: 'u1', cargo: 'CAIXA' });
    });
  });

  // ─── DELETE /comandas/:id — remove ──────────────────────────────────────────
  describe('DELETE /comandas/:id — @Roles(ADMIN)', () => {
    const handler = ComandaController.prototype.remove;

    it('deve ter apenas ADMIN nas roles de delete', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toEqual([Cargo.ADMIN]);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (gerente não pode deletar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('remove → delega para comandaService.remove', async () => {
      await controller.remove('cmd-1');
      expect(mockComandaService.remove).toHaveBeenCalledWith('cmd-1');
    });
  });

  // ─── PATCH /comandas/:id — update ───────────────────────────────────────────
  describe('PATCH /comandas/:id — @Roles(ADMIN,GERENTE,GARCOM,CAIXA)', () => {
    const handler = ComandaController.prototype.update;

    it('GARCOM → canActivate true (pode atualizar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false (não pode atualizar comanda)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('update → delega para comandaService.update', async () => {
      await controller.update('cmd-1', { clienteNome: 'João' } as any);
      expect(mockComandaService.update).toHaveBeenCalledWith('cmd-1', { clienteNome: 'João' });
    });
  });

  // ─── GET /comandas/mesa/:id/aberta — findAbertaByMesaId ────────────────────
  describe('GET /comandas/mesa/:id/aberta — @Roles(ADMIN,GERENTE,GARCOM,CAIXA)', () => {
    const handler = ComandaController.prototype.findAbertaByMesaId;

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('findAbertaByMesaId → delega para comandaService.findAbertaByMesaId', async () => {
      await controller.findAbertaByMesaId('mesa-1');
      expect(mockComandaService.findAbertaByMesaId).toHaveBeenCalledWith('mesa-1');
    });
  });
});
