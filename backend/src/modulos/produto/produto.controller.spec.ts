import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ProdutoController } from './produto.controller';
import { ProdutoService } from './produto.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Feature, FeatureGuard, REQUIRE_FEATURE_KEY } from '../../common/tenant';
import { Cargo } from '../funcionario/enums/cargo.enum';

describe('ProdutoController', () => {
  let controller: ProdutoController;

  const mockProdutoService = {
    create: jest.fn().mockResolvedValue({ id: 'prod-id-1', nome: 'Produto Teste' }),
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    findAllNoPagination: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue({ id: 'prod-id-1' }),
    update: jest.fn().mockResolvedValue({ id: 'prod-id-1', nome: 'Produto Atualizado' }),
    remove: jest.fn().mockResolvedValue({ affected: 1 }),
    uploadImagem: jest.fn(),
    findAllPublic: jest.fn().mockResolvedValue({ data: [], total: 0 }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProdutoController],
      providers: [
        { provide: ProdutoService, useValue: mockProdutoService },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(FeatureGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ProdutoController>(ProdutoController);
  });

  afterEach(() => jest.clearAllMocks());

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // ── Metadados de roles (Sprint 1.5) ──────────────────────────────────────

  describe('POST /produtos — roles metadata', () => {
    it('deve permitir Cargo.ADMIN e Cargo.GERENTE', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.create,
        ProdutoController,
      ]);
      expect(roles).toEqual([Cargo.ADMIN, Cargo.GERENTE]);
      const features = reflector.getAllAndOverride<Feature[]>(REQUIRE_FEATURE_KEY, [
        controller.create,
        ProdutoController,
      ]);
      expect(features).toEqual([Feature.PRODUTOS]);
    });
  });

  describe('PATCH /produtos/:id — roles metadata', () => {
    it('deve permitir Cargo.ADMIN e Cargo.GERENTE', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.update,
        ProdutoController,
      ]);
      expect(roles).toEqual([Cargo.ADMIN, Cargo.GERENTE]);
      const features = reflector.getAllAndOverride<Feature[]>(REQUIRE_FEATURE_KEY, [
        controller.update,
        ProdutoController,
      ]);
      expect(features).toEqual([Feature.PRODUTOS]);
    });
  });

  describe('DELETE /produtos/:id — roles metadata', () => {
    it('deve permitir Cargo.ADMIN e Cargo.GERENTE', () => {
      const reflector = new Reflector();
      const roles: Cargo[] = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [
        controller.remove,
        ProdutoController,
      ]);
      expect(roles).toEqual([Cargo.ADMIN, Cargo.GERENTE]);
      const features = reflector.getAllAndOverride<Feature[]>(REQUIRE_FEATURE_KEY, [
        controller.remove,
        ProdutoController,
      ]);
      expect(features).toEqual([Feature.PRODUTOS]);
    });
  });

  // ── Regressão: ADMIN pode criar/editar (guard mockado como permitido) ─────

  describe('POST /produtos — ADMIN pode criar', () => {
    it('deve chamar produtoService.create com os dados fornecidos', async () => {
      const dto = { nome: 'Produto Teste', preco: 10 } as any;
      const result = await controller.create(undefined, dto);
      expect(mockProdutoService.create).toHaveBeenCalledWith(dto, undefined);
      expect(result).toHaveProperty('id');
    });
  });

  describe('PATCH /produtos/:id — ADMIN pode editar', () => {
    it('deve chamar produtoService.update com id e dados fornecidos', async () => {
      const dto = { nome: 'Produto Atualizado' } as any;
      const result = await controller.update('prod-id-1', dto, undefined);
      expect(mockProdutoService.update).toHaveBeenCalledWith('prod-id-1', dto, undefined);
      expect(result).toHaveProperty('nome', 'Produto Atualizado');
    });
  });

  // ── Regressão: rotas de leitura não têm restrição de cargo ───────────────

  describe('GET /produtos — leitura sem restrição de cargo', () => {
    it('deve chamar produtoService.findAll', async () => {
      await controller.findAll({} as any);
      expect(mockProdutoService.findAll).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /produtos/:id — leitura sem restrição de cargo', () => {
    it('deve chamar produtoService.findOne com o id correto', async () => {
      const result = await controller.findOne('prod-id-1');
      expect(mockProdutoService.findOne).toHaveBeenCalledWith('prod-id-1');
      expect(result).toHaveProperty('id');
    });
  });
});
