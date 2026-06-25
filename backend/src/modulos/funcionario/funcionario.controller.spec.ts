import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { FuncionarioController } from './funcionario.controller';
import { FuncionarioService } from './funcionario.service';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Cargo } from './enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';

const mockFuncionarioService = {
  create: jest.fn().mockResolvedValue({ id: 'func-1', nome: 'Joao' }),
  findAll: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({ id: 'func-1' }),
  update: jest.fn().mockResolvedValue({ id: 'func-1' }),
  remove: jest.fn().mockResolvedValue(undefined),
  isFirstAccess: jest.fn().mockResolvedValue(false),
  registroPrimeiroAcesso: jest.fn().mockResolvedValue({ id: 'func-1' }),
  alterarSenha: jest.fn().mockResolvedValue({ success: true }),
  uploadFoto: jest.fn().mockResolvedValue({ url: 'https://example.com/foto.jpg' }),
};

const buildModule = async () =>
  Test.createTestingModule({
    controllers: [FuncionarioController],
    providers: [
      { provide: FuncionarioService, useValue: mockFuncionarioService },
      RolesGuard,
      Reflector,
    ],
  })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
    .compile();

const makeContext = (cargo: Cargo, handler: (...args: unknown[]) => unknown) => ({
  getHandler: () => handler,
  getClass: () => FuncionarioController,
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
  getType: () => 'http',
  getArgs: () => [],
  getArgByIndex: () => undefined,
  switchToRpc: () => ({}),
  switchToWs: () => ({}),
});

describe('FuncionarioController', () => {
  let controller: FuncionarioController;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildModule();
    controller = module.get<FuncionarioController>(FuncionarioController);
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  // ─── POST /funcionarios — create ────────────────────────────────────────────
  describe('POST /funcionarios — @Roles(ADMIN,SUPER_ADMIN)', () => {
    const handler = FuncionarioController.prototype.create;

    it('deve ter apenas ADMIN e SUPER_ADMIN nas roles de create', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('SUPER_ADMIN → canActivate true (bypass)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (gerente não pode criar funcionário)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false (caixa não pode criar funcionário)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false (garçom não pode criar funcionário)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false (cozinheiro não pode criar funcionário)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });

    it('create → delega para funcionarioService.create', async () => {
      const dto = { nome: 'Maria', email: 'maria@test.com', cargo: Cargo.GARCOM } as any;
      const req = { user: { cargo: Cargo.ADMIN } };
      await controller.create(dto, req);
      expect(mockFuncionarioService.create).toHaveBeenCalledWith(dto);
    });
  });

  // ─── GET /funcionarios — findAll ────────────────────────────────────────────
  describe('GET /funcionarios — @Roles(ADMIN,SUPER_ADMIN,GERENTE)', () => {
    const handler = FuncionarioController.prototype.findAll;

    it('deve incluir ADMIN, SUPER_ADMIN e GERENTE nas roles de findAll', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true (gerente pode listar funcionários)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('findAll → delega para funcionarioService.findAll', async () => {
      await controller.findAll();
      expect(mockFuncionarioService.findAll).toHaveBeenCalledTimes(1);
    });
  });

  // ─── GET /funcionarios/:id — findOne ───────────────────────────────────────
  describe('GET /funcionarios/:id — @Roles(ADMIN,SUPER_ADMIN,GERENTE)', () => {
    const handler = FuncionarioController.prototype.findOne;

    it('deve incluir ADMIN, SUPER_ADMIN e GERENTE nas roles de findOne', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('findOne → delega para funcionarioService.findOne', async () => {
      await controller.findOne('func-1');
      expect(mockFuncionarioService.findOne).toHaveBeenCalledWith('func-1');
    });
  });

  // ─── PATCH /funcionarios/:id — update ──────────────────────────────────────
  describe('PATCH /funcionarios/:id — @Roles(ADMIN,SUPER_ADMIN)', () => {
    const handler = FuncionarioController.prototype.update;

    it('deve ter apenas ADMIN e SUPER_ADMIN nas roles de update', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (gerente não pode alterar funcionário de outro)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('update → delega para funcionarioService.update', async () => {
      const req = { user: { cargo: Cargo.ADMIN } };
      await controller.update('func-1', { telefone: '99999' } as any, req);
      expect(mockFuncionarioService.update).toHaveBeenCalledWith('func-1', { telefone: '99999' });
    });
  });

  // ─── DELETE /funcionarios/:id — remove ────────────────────────────────────
  describe('DELETE /funcionarios/:id — @Roles(ADMIN,SUPER_ADMIN)', () => {
    const handler = FuncionarioController.prototype.remove;

    it('deve ter apenas ADMIN e SUPER_ADMIN nas roles de remove', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (gerente não pode remover funcionário)', () => {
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

    it('remove → delega para funcionarioService.remove', async () => {
      await controller.remove('func-1');
      expect(mockFuncionarioService.remove).toHaveBeenCalledWith('func-1');
    });
  });

  // ─── PATCH /funcionarios/:id/upload-foto — uploadFotoAdmin ─────────────────
  describe('PATCH /funcionarios/:id/upload-foto — @Roles(ADMIN,SUPER_ADMIN)', () => {
    const handler = FuncionarioController.prototype.uploadFotoAdmin;

    it('deve ter apenas ADMIN e SUPER_ADMIN nas roles de uploadFotoAdmin', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.SUPER_ADMIN);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });
  });

  // ─── Anti-escalação de privilégio ──────────────────────────────────────────
  describe('Anti-escalação de privilégio — POST /funcionarios', () => {
    const handler = FuncionarioController.prototype.create;

    it('GERENTE não pode criar funcionário (canActivate false)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('CAIXA não pode criar funcionário (canActivate false)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GARCOM não pode criar funcionário (canActivate false)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO não pode criar funcionário (canActivate false)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER não pode criar funcionário (canActivate false)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });
  });

  // ─── GET /funcionarios/meu-perfil — sem @Roles (JWT only) ──────────────────
  describe('GET /funcionarios/meu-perfil — JWT only (sem @Roles)', () => {
    const handler = FuncionarioController.prototype.getMeuPerfil;

    it('não deve ter roles restritas (qualquer autenticado pode ver próprio perfil)', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('getMeuPerfil → delega para funcionarioService.findOne com id do JWT', async () => {
      const req = { user: { id: 'func-jwt-id' } };
      await controller.getMeuPerfil(req);
      expect(mockFuncionarioService.findOne).toHaveBeenCalledWith('func-jwt-id');
    });
  });

  // ─── PATCH /funcionarios/alterar-senha — sem @Roles (JWT only) ─────────────
  describe('PATCH /funcionarios/alterar-senha — JWT only (sem @Roles)', () => {
    const handler = FuncionarioController.prototype.alterarSenha;

    it('não deve ter roles restritas (qualquer autenticado altera própria senha)', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('alterarSenha → delega para funcionarioService.alterarSenha com id do JWT', async () => {
      const req = { user: { id: 'func-jwt-id' } };
      const dto = { senhaAtual: 'old', novaSenha: 'new' } as any;
      await controller.alterarSenha(req, dto);
      expect(mockFuncionarioService.alterarSenha).toHaveBeenCalledWith('func-jwt-id', dto);
    });
  });

  // ─── PATCH /funcionarios/meu-perfil — sem @Roles (JWT only) ────────────────
  describe('PATCH /funcionarios/meu-perfil — JWT only (sem @Roles)', () => {
    const handler = FuncionarioController.prototype.atualizarMeuPerfil;

    it('não deve ter roles restritas', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toBeUndefined();
    });

    it('atualizarMeuPerfil → só passa telefone/endereco para o service (campos restritos)', async () => {
      const req = { user: { id: 'func-jwt-id' } };
      const dto = { telefone: '99999', cargo: Cargo.ADMIN, email: 'hack@evil.com' } as any;
      await controller.atualizarMeuPerfil(req, dto);
      expect(mockFuncionarioService.update).toHaveBeenCalledWith('func-jwt-id', {
        telefone: '99999',
        endereco: undefined,
      });
    });
  });
});
