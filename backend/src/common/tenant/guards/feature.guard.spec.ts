import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Feature, PlanFeaturesService } from '../services/plan-features.service';
import { FeatureGuard, REQUIRE_FEATURE_KEY } from './feature.guard';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';

function makeContext(): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        user: { id: 'user-1', tenantId: TENANT_ID, cargo: 'ADMIN' },
      }),
    }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as ExecutionContext;
}

function makeGuard(
  featuresMock: jest.Mock<Promise<Feature[]>, [string]>,
  requiredFeatures: Feature[] = [Feature.ANALYTICS],
  plano = 'PRO',
) {
  const reflector = {
    getAllAndOverride: jest.fn((key: string) => {
      if (key === REQUIRE_FEATURE_KEY) return requiredFeatures;
      return false;
    }),
  } as unknown as Reflector;

  const tenantContext = {
    getTenantIdOrNull: jest.fn(() => TENANT_ID),
  };

  const planFeaturesService = {
    getFeaturesFromDb: featuresMock,
  };

  const tenantRepository = {
    findOne: jest.fn().mockResolvedValue({
      id: TENANT_ID,
      plano,
      nome: 'Tenant Teste',
    }),
  };

  const empresaRepository = {
    findOne: jest.fn(),
  };

  const guard = new FeatureGuard(
    reflector,
    tenantContext as any,
    planFeaturesService as any,
    tenantRepository as any,
    empresaRepository as any,
  );

  return { guard, tenantRepository };
}

describe('FeatureGuard — cache dinamico de features', () => {
  beforeEach(() => {
    FeatureGuard.invalidateCache();
  });

  afterEach(() => {
    FeatureGuard.invalidateCache();
    jest.restoreAllMocks();
  });

  it('deve refletir feature removida apos invalidacao', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValueOnce([Feature.ANALYTICS])
      .mockResolvedValueOnce([]);
    const { guard } = makeGuard(getFeaturesFromDb);

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);

    FeatureGuard.invalidateCache(TENANT_ID);

    await expect(guard.canActivate(makeContext())).rejects.toThrow(ForbiddenException);
    expect(getFeaturesFromDb).toHaveBeenCalledTimes(2);
  });

  it('deve refletir feature adicionada apos invalidacao', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([Feature.ANALYTICS]);
    const { guard } = makeGuard(getFeaturesFromDb);

    await expect(guard.canActivate(makeContext())).rejects.toThrow(ForbiddenException);

    FeatureGuard.invalidateCache(TENANT_ID);

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
    expect(getFeaturesFromDb).toHaveBeenCalledTimes(2);
  });

  it('deve bloquear endpoint financeiro quando tenant nao tem caixa_avancado', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValue([Feature.ANALYTICS]);
    const { guard } = makeGuard(getFeaturesFromDb, [Feature.CAIXA_AVANCADO]);

    await expect(guard.canActivate(makeContext())).rejects.toThrow(ForbiddenException);
  });

  it('deve permitir endpoint financeiro quando tenant tem caixa_avancado', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValue([Feature.CAIXA_AVANCADO]);
    const { guard } = makeGuard(getFeaturesFromDb, [Feature.CAIXA_AVANCADO]);

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
  });

  it('deve permitir backup_export para plano customizado com a feature', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValue([Feature.BACKUP_EXPORT]);
    const { guard } = makeGuard(getFeaturesFromDb, [Feature.BACKUP_EXPORT], 'CUSTOM');

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
    expect(getFeaturesFromDb).toHaveBeenCalledWith('CUSTOM');
  });

  it('deve bloquear ENTERPRISE sem backup_export quando a lista dinamica nao contem a feature', async () => {
    const getFeaturesFromDb = jest
      .fn<Promise<Feature[]>, [string]>()
      .mockResolvedValue([Feature.ANALYTICS, Feature.MEDIA_MANAGER]);
    const { guard } = makeGuard(getFeaturesFromDb, [Feature.BACKUP_EXPORT], 'ENTERPRISE');

    await expect(guard.canActivate(makeContext())).rejects.toThrow(ForbiddenException);
    expect(getFeaturesFromDb).toHaveBeenCalledWith('ENTERPRISE');
  });
});

describe('PlanFeaturesService — fallback dinamico fail-closed', () => {
  it('nao deve liberar feature premium quando plans falha', async () => {
    const service = new PlanFeaturesService(
      {} as any,
      {
        findOne: jest.fn().mockRejectedValue(new Error('db down')),
      } as any,
    );

    const features = await service.getFeaturesFromDb('ENTERPRISE');

    expect(features).toEqual([]);
    expect(features).not.toContain(Feature.ANALYTICS);
    expect(features).not.toContain(Feature.MEDALHAS);
    expect(features).not.toContain(Feature.CAIXA_AVANCADO);
  });
});
