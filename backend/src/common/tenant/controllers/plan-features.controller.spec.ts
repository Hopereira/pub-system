import {
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PlanFeaturesController } from './plan-features.controller';
import { TenantPlano } from '../entities/tenant.entity';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
const OTHER_TENANT_ID = '550e8400-e29b-41d4-a716-446655440002';

function makePlanInfo(plano: string) {
  return {
    plano,
    features: { pedidos: true },
    limits: {
      maxMesas: 5,
      maxFuncionarios: 2,
      maxProdutos: 30,
      maxAmbientes: 1,
      maxEventos: 0,
      storageGB: 1,
    },
    allFeatures: ['pedidos'],
  };
}

function makeController(options?: {
  contextTenantId?: string | null;
  tenant?: { id?: string; plano: string; nome?: string; config?: Record<string, unknown> } | null;
}) {
  const tenantContext = {
    getTenantIdOrNull: jest.fn(() => options?.contextTenantId ?? null),
  };
  const resolvedTenant =
    options?.tenant === undefined
      ? { id: TENANT_ID, plano: TenantPlano.ENTERPRISE, nome: 'Tenant Teste', config: {} }
      : options.tenant
        ? { id: TENANT_ID, nome: 'Tenant Teste', config: {}, ...options.tenant }
        : null;
  const tenantRepository = {
    findOne: jest.fn().mockResolvedValue(resolvedTenant),
  };
  const planFeaturesService = {
    getPlanInfoFromDb: jest.fn((plano: string) => Promise.resolve(makePlanInfo(plano))),
    getFeaturesFromDb: jest.fn((plano: string) => Promise.resolve([`${plano}:feature`])),
  };

  const controller = new PlanFeaturesController(
    tenantContext as any,
    planFeaturesService as any,
    tenantRepository as any,
  );

  return { controller, tenantContext, tenantRepository, planFeaturesService };
}

function makeRequest(tenantId = TENANT_ID) {
  return {
    user: { id: 'user-1', tenantId, cargo: 'ADMIN' },
    headers: { 'x-tenant-id': OTHER_TENANT_ID },
  };
}

describe('PlanFeaturesController.comparePlans', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('usa TenantContext quando presente', async () => {
    const { controller, tenantRepository } = makeController({ contextTenantId: TENANT_ID });

    await controller.comparePlans(makeRequest(OTHER_TENANT_ID));

    expect(tenantRepository.findOne).toHaveBeenCalledWith({
      where: { id: TENANT_ID },
      select: ['plano'],
    });
  });

  it('usa request.user.tenantId quando TenantContext esta ausente', async () => {
    const { controller, tenantRepository } = makeController({ contextTenantId: null });

    await controller.comparePlans(makeRequest(TENANT_ID));

    expect(tenantRepository.findOne).toHaveBeenCalledWith({
      where: { id: TENANT_ID },
      select: ['plano'],
    });
  });

  it('nao permite que header substitua o tenantId do JWT', async () => {
    const { controller, tenantRepository } = makeController({ contextTenantId: null });

    await controller.comparePlans(makeRequest(TENANT_ID));

    expect(tenantRepository.findOne).not.toHaveBeenCalledWith({
      where: { id: OTHER_TENANT_ID },
      select: ['plano'],
    });
  });

  it('retorna TENANT_NOT_RESOLVED quando nenhum tenant pode ser resolvido', async () => {
    const { controller } = makeController({ contextTenantId: null });

    await expect(controller.comparePlans({ user: {} })).rejects.toMatchObject({
      constructor: UnauthorizedException,
      response: expect.objectContaining({ code: 'TENANT_NOT_RESOLVED' }),
    });
  });

  it('retorna TENANT_NOT_FOUND quando o tenant nao existe', async () => {
    const { controller } = makeController({ contextTenantId: null, tenant: null });

    await expect(controller.comparePlans(makeRequest())).rejects.toMatchObject({
      constructor: NotFoundException,
      response: expect.objectContaining({ code: 'TENANT_NOT_FOUND' }),
    });
  });

  it('marca ENTERPRISE como plano atual quando tenant e ENTERPRISE', async () => {
    const { controller } = makeController({
      contextTenantId: null,
      tenant: { plano: TenantPlano.ENTERPRISE },
    });

    const result = await controller.comparePlans(makeRequest());

    expect(result.currentPlano).toBe('ENTERPRISE');
    expect(result.planos.find((plan) => plan.plano === 'ENTERPRISE')?.isCurrent).toBe(true);
    expect(result.planos.filter((plan) => plan.isCurrent)).toHaveLength(1);
  });

  it('marca FREE somente quando o tenant esta explicitamente em FREE', async () => {
    const { controller } = makeController({
      contextTenantId: null,
      tenant: { plano: TenantPlano.FREE },
    });

    const result = await controller.comparePlans(makeRequest());

    expect(result.currentPlano).toBe('FREE');
    expect(result.planos.find((plan) => plan.plano === 'FREE')?.isCurrent).toBe(true);
  });

  it('plano invalido nao vira FREE', async () => {
    const { controller } = makeController({
      contextTenantId: null,
      tenant: { plano: 'CUSTOM' },
    });

    await expect(controller.comparePlans(makeRequest())).rejects.toMatchObject({
      constructor: InternalServerErrorException,
      response: expect.objectContaining({ code: 'TENANT_PLAN_INVALID' }),
    });
  });

  it('/plan/features continua retornando informacoes do plano por fallback do JWT', async () => {
    const { controller } = makeController({
      contextTenantId: null,
      tenant: { plano: TenantPlano.PRO },
    });

    const result = await controller.getFeatures(makeRequest()) as any;

    expect(result.plano).toBe('PRO');
    expect(result.tenantId).toBe(TENANT_ID);
  });
});
