import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { MesaController } from './mesa.controller';
import { MesaService } from './mesa.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';

describe('MesaController', () => {
  let controller: MesaController;

  const mockMesaService = {
    create: jest.fn().mockResolvedValue({ id: 'mesa-id-1', numero: 1 }),
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue({ id: 'mesa-id-1', numero: 1 }),
    update: jest.fn().mockResolvedValue({ id: 'mesa-id-1', numero: 2 }),
    remove: jest.fn().mockResolvedValue({ affected: 1 }),
    findByAmbiente: jest.fn().mockResolvedValue([]),
    findMesasLivres: jest.fn().mockResolvedValue([]),
    getMapa: jest.fn().mockResolvedValue({ ambientes: [] }),
    atualizarPosicao: jest.fn().mockResolvedValue({ id: 'mesa-id-1' }),
    atualizarPosicoesBatch: jest.fn().mockResolvedValue([]),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MesaController],
      providers: [
        { provide: MesaService, useValue: mockMesaService },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<MesaController>(MesaController);
  });

  afterEach(() => jest.clearAllMocks());

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // ── Metadados de roles (Sprint 1.5) ──────────────────────────────────────

  describe('POST /mesas — roles metadata', () => {
    it('deve exigir apenas Cargo.ADMIN', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.create,
        MesaController,
      ]);
      expect(roles).toEqual([Cargo.ADMIN]);
    });

    it('não deve incluir Cargo.GERENTE na lista de roles permitidos', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.create,
        MesaController,
      ]);
      expect(roles).not.toContain(Cargo.GERENTE);
    });
  });

  describe('PATCH /mesas/:id — roles metadata', () => {
    it('deve exigir apenas Cargo.ADMIN', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.update,
        MesaController,
      ]);
      expect(roles).toEqual([Cargo.ADMIN]);
    });

    it('não deve incluir Cargo.GERENTE na lista de roles permitidos', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.update,
        MesaController,
      ]);
      expect(roles).not.toContain(Cargo.GERENTE);
    });
  });

  // ── Regressão: ADMIN pode criar/editar (guard mockado como permitido) ─────

  describe('POST /mesas — ADMIN pode criar', () => {
    it('deve chamar mesaService.create com os dados fornecidos', async () => {
      const dto = { numero: 1, ambienteId: 'amb-id-1' } as any;
      const result = await controller.create(dto);
      expect(mockMesaService.create).toHaveBeenCalledWith(dto);
      expect(result).toHaveProperty('id');
    });
  });

  describe('PATCH /mesas/:id — ADMIN pode editar', () => {
    it('deve chamar mesaService.update com id e dados fornecidos', async () => {
      const dto = { numero: 2 } as any;
      const result = await controller.update('mesa-id-1', dto);
      expect(mockMesaService.update).toHaveBeenCalledWith('mesa-id-1', dto);
      expect(result).toHaveProperty('numero', 2);
    });
  });

  // ── Regressão: GERENTE preserva acesso ao mapa e listagem por ambiente ───

  describe('GET /mesas/mapa/visualizar — GERENTE continua com acesso', () => {
    it('roles devem conter Cargo.GERENTE (supervisão operacional)', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.getMapa,
        MesaController,
      ]);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('deve chamar mesaService.getMapa', async () => {
      const result = await controller.getMapa(undefined);
      expect(mockMesaService.getMapa).toHaveBeenCalledTimes(1);
      expect(result).toBeDefined();
    });
  });

  describe('GET /mesas/ambiente/:ambienteId — GERENTE continua com acesso', () => {
    it('roles devem conter Cargo.GERENTE', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.findByAmbiente,
        MesaController,
      ]);
      expect(roles).toContain(Cargo.GERENTE);
    });
  });
});
