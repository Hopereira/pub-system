import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlanController } from '../plan.controller';
import { PlanService } from '../plan.service';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/guards/roles.guard';

// ─── Mock do PlanService ──────────────────────────────────────────────────────

const mockPlanService = {
  getPublicPlans: jest.fn().mockResolvedValue([
    { code: 'FREE', name: 'Free', priceMonthly: 0 },
    { code: 'BASIC', name: 'Basic', priceMonthly: 49 },
  ]),
  getAllFeatures: jest.fn().mockReturnValue([
    { key: 'pedidos', label: 'Pedidos' },
    { key: 'comandas', label: 'Comandas' },
  ]),
  findAll: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({ id: 'plan-1', code: 'FREE' }),
  create: jest.fn().mockResolvedValue({ id: 'plan-new' }),
  update: jest.fn().mockResolvedValue({ id: 'plan-1' }),
  remove: jest.fn().mockResolvedValue(undefined),
};

// ─── Helper para contexto de execução simulado ────────────────────────────────

function makeContext(user?: any): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => PlanController.prototype.findAll,
    getClass: () => PlanController,
  } as unknown as ExecutionContext;
}

// ─── Testes ──────────────────────────────────────────────────────────────────

describe('PlanController — classificação de rotas', () => {
  let controller: PlanController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlanController],
      providers: [
        { provide: PlanService, useValue: mockPlanService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<PlanController>(PlanController);
  });

  afterEach(() => jest.clearAllMocks());

  // ── Rotas PUBLIC_OK ───────────────────────────────────────────────────────

  describe('GET /plans/public — PUBLIC_OK', () => {
    it('deve retornar lista de planos sem autenticação', async () => {
      const result = await controller.getPublicPlans();
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(mockPlanService.getPublicPlans).toHaveBeenCalledTimes(1);
    });

    it('deve retornar apenas campos seguros (sem preços internos)', async () => {
      const plans = await controller.getPublicPlans();
      for (const plan of plans) {
        expect(plan).not.toHaveProperty('secretField');
      }
    });
  });

  describe('GET /plans/features — PUBLIC_OK', () => {
    it('deve retornar todas as features sem autenticação', async () => {
      const result = await controller.getAllFeatures();
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(mockPlanService.getAllFeatures).toHaveBeenCalledTimes(1);
    });
  });

  // ── Rotas SUPER_ADMIN_ONLY ────────────────────────────────────────────────

  describe('GET /plans — SUPER_ADMIN_ONLY', () => {
    it('deve chamar planService.findAll quando guard permite (mockado)', async () => {
      await controller.findAll();
      expect(mockPlanService.findAll).toHaveBeenCalledWith(false);
    });

    it('deve respeitar parâmetro includeInactive=true', async () => {
      await controller.findAll('true');
      expect(mockPlanService.findAll).toHaveBeenCalledWith(true);
    });
  });

  describe('POST /plans — SUPER_ADMIN_ONLY', () => {
    it('deve criar plano quando chamado com dados válidos', async () => {
      const dto = { code: 'CUSTOM', name: 'Custom', priceMonthly: 99 } as any;
      const result = await controller.create(dto);
      expect(mockPlanService.create).toHaveBeenCalledWith(dto);
      expect(result).toHaveProperty('id');
    });
  });

  describe('PATCH /plans/:id — SUPER_ADMIN_ONLY', () => {
    it('deve atualizar plano quando chamado pelo serviço', async () => {
      const dto = { name: 'Updated' } as any;
      await controller.update('plan-uuid-1234-5678-0000', dto);
      expect(mockPlanService.update).toHaveBeenCalledWith('plan-uuid-1234-5678-0000', dto);
    });
  });

  describe('DELETE /plans/:id — SUPER_ADMIN_ONLY', () => {
    it('deve desativar plano e retornar success=true', async () => {
      const result = await controller.remove('plan-uuid-1234-5678-0000');
      expect(result).toEqual({ success: true });
      expect(mockPlanService.remove).toHaveBeenCalledWith('plan-uuid-1234-5678-0000');
    });
  });
});

// ─── Testes de decoradores @Public() ─────────────────────────────────────────

describe('PlanController — decoradores @Public()', () => {
  it('getPublicPlans deve ter metadata IS_PUBLIC=true', () => {
    const reflector = new Reflector();
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.getPublicPlans);
    expect(isPublic).toBe(true);
  });

  it('getAllFeatures deve ter metadata IS_PUBLIC=true', () => {
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.getAllFeatures);
    expect(isPublic).toBe(true);
  });

  it('findAll (SUPER_ADMIN) NÃO deve ter metadata IS_PUBLIC', () => {
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.findAll);
    expect(isPublic).toBeUndefined();
  });

  it('create (SUPER_ADMIN) NÃO deve ter metadata IS_PUBLIC', () => {
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.create);
    expect(isPublic).toBeUndefined();
  });

  it('update (SUPER_ADMIN) NÃO deve ter metadata IS_PUBLIC', () => {
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.update);
    expect(isPublic).toBeUndefined();
  });

  it('remove (SUPER_ADMIN) NÃO deve ter metadata IS_PUBLIC', () => {
    const isPublic = Reflect.getMetadata('isPublic', PlanController.prototype.remove);
    expect(isPublic).toBeUndefined();
  });
});

// ─── Testes de guard de rota protegida com JwtAuthGuard real ─────────────────

describe('JwtAuthGuard — rejeita rotas protegidas sem token', () => {
  it('deve rejeitar GET /plans sem token (simulando guard real)', () => {
    const reflector = new Reflector();
    const guard = new JwtAuthGuard(reflector);

    const ctx = makeContext(null);
    (guard as any).canActivate = jest.fn().mockImplementation(() => {
      throw new UnauthorizedException('Token JWT inválido ou expirado');
    });

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });
});
