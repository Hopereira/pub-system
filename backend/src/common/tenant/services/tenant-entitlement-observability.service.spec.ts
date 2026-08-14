import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { TenantPlano, TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import {
  LifecycleOverrideType,
  LifecycleOverrideTrialState,
  TenantEntitlementResolverService,
  TenantEntitlementSource,
} from './tenant-entitlement-resolver.service';
import { TenantEntitlementObservabilityService } from './tenant-entitlement-observability.service';
import { TrialDiagnosticStatus } from './trial-diagnostic.util';
import { TrialPolicyDecision } from './trial-expiration-policy.util';

const TENANT_A = '550e8400-e29b-41d4-a716-446655440001';
const TENANT_B = '550e8400-e29b-41d4-a716-446655440002';
const TEST_NOW = new Date('2026-08-14T11:00:00.000Z');
const FUTURE = new Date('2026-08-14T12:00:00.000Z');
const PAST = new Date('2026-06-14T12:00:00.000Z');

function tenant(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    nome: `Tenant ${id.slice(-1)}`,
    slug: `tenant-${id.slice(-1)}`,
    plano: TenantPlano.PRO,
    status: TenantStatus.ATIVO,
    lifecycleType: LifecycleType.NORMAL,
    billingEnabled: true,
    trialEndsAt: null,
    createdAt: PAST,
    email: 'should-not-leak@example.com',
    cnpj: '00000000000100',
    ...overrides,
  };
}

function subscription(tenantId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `sub-${tenantId.slice(-1)}`,
    tenantId,
    plano: TenantPlano.PRO,
    status: SubscriptionStatus.ACTIVE,
    currentPeriodStart: PAST,
    currentPeriodEnd: FUTURE,
    createdAt: PAST,
    metadata: { raw: 'secret' },
    externalSubscriptionId: 'external-secret',
    ...overrides,
  };
}

function makeService(options?: {
  tenants?: any[];
  total?: number;
  subscriptions?: any[];
}) {
  const tenantRepository = {
    findAndCount: jest.fn().mockResolvedValue([
      options?.tenants ?? [tenant(TENANT_A)],
      options?.total ?? options?.tenants?.length ?? 1,
    ]),
    findOne: jest.fn().mockResolvedValue((options?.tenants ?? [tenant(TENANT_A)])[0] ?? null),
  };
  const subscriptionRepository = {
    find: jest.fn().mockResolvedValue(options?.subscriptions ?? []),
  };
  const resolver = new TenantEntitlementResolverService({} as any, {} as any);
  const service = new TenantEntitlementObservabilityService(
    tenantRepository as any,
    subscriptionRepository as any,
    resolver,
  );

  return { service, tenantRepository, subscriptionRepository, resolver };
}

describe('TenantEntitlementObservabilityService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(TEST_NOW);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('usa paginacao default e limite maximo', async () => {
    const { service, tenantRepository } = makeService();

    await service.listTenantDiagnostics({ page: '2', limit: '100000' });

    expect(tenantRepository.findAndCount).toHaveBeenCalledWith(expect.objectContaining({
      skip: 100,
      take: 100,
    }));
  });

  it('usa duas queries por pagina: tenants e assinaturas em lote', async () => {
    const { service, tenantRepository, subscriptionRepository } = makeService({
      tenants: [tenant(TENANT_A), tenant(TENANT_B)],
      subscriptions: [subscription(TENANT_A), subscription(TENANT_B)],
    });

    await service.listTenantDiagnostics();

    expect(tenantRepository.findAndCount).toHaveBeenCalledTimes(1);
    expect(subscriptionRepository.find).toHaveBeenCalledTimes(1);
    expect(subscriptionRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: expect.any(Object),
      }),
    }));
  });

  it('filtra por source e isDivergent na pagina analisada', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { plano: TenantPlano.PRO }),
        tenant(TENANT_B, { plano: TenantPlano.PRO }),
      ],
      subscriptions: [
        subscription(TENANT_A, { currentPeriodEnd: FUTURE }),
        subscription(TENANT_B, { currentPeriodEnd: PAST }),
      ],
    });

    const result = await service.listTenantDiagnostics({
      source: TenantEntitlementSource.EXPIRED_SUBSCRIPTION,
      isDivergent: 'true',
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].tenantId).toBe(TENANT_B);
    expect(result.items[0].recommendedPlan).toBe(TenantPlano.FREE);
  });

  it('filtra por plano declarado e recomendado', async () => {
    const { service, tenantRepository } = makeService({
      tenants: [
        tenant(TENANT_A, { plano: TenantPlano.BASIC }),
        tenant(TENANT_B, { plano: TenantPlano.PRO }),
      ],
      subscriptions: [
        subscription(TENANT_A, { plano: TenantPlano.PRO }),
        subscription(TENANT_B, { plano: TenantPlano.PRO }),
      ],
    });

    const result = await service.listTenantDiagnostics({
      declaredPlan: TenantPlano.BASIC,
      recommendedPlan: TenantPlano.PRO,
    });

    expect(tenantRepository.findAndCount).toHaveBeenCalledWith(expect.objectContaining({
      where: { plano: TenantPlano.BASIC },
    }));
    expect(result.items.every((item) => item.recommendedPlan === TenantPlano.PRO)).toBe(true);
  });

  it('retorna resposta sanitizada sem PII ou payload financeiro bruto', async () => {
    const { service } = makeService({
      tenants: [tenant(TENANT_A)],
      subscriptions: [subscription(TENANT_A)],
    });

    const result = await service.listTenantDiagnostics();
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain('should-not-leak@example.com');
    expect(serialized).not.toContain('00000000000100');
    expect(serialized).not.toContain('external-secret');
    expect(serialized).not.toContain('metadata');
    expect(result.items[0]).toMatchObject({
      tenantId: TENANT_A,
      tenantSlug: 'tenant-1',
      declaredPlan: TenantPlano.PRO,
      effectivePlanForAuthorization: TenantPlano.PRO,
      shouldEnforce: false,
      mode: 'observe',
    });
    expect(serialized).not.toContain('externalSubscriptionId');
  });

  it('resumo informa escopo PAGE e contagens da pagina', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { plano: TenantPlano.PRO }),
        tenant(TENANT_B, { plano: TenantPlano.PRO }),
      ],
      subscriptions: [
        subscription(TENANT_A, { currentPeriodEnd: FUTURE }),
        subscription(TENANT_B, { currentPeriodEnd: PAST }),
      ],
    });

    const summary = await service.getSummary();

    expect(summary.summaryScope).toBe('PAGE');
    expect(summary.totalAnalyzed).toBe(2);
    expect(summary.consistent).toBe(1);
    expect(summary.divergent).toBe(1);
    expect(summary.expired).toBe(1);
    expect(summary.bySource[TenantEntitlementSource.ACTIVE_SUBSCRIPTION]).toBe(1);
    expect(summary.byOverrideType).toEqual({});
  });

  it('lida com lista vazia', async () => {
    const { service } = makeService({ tenants: [], total: 0, subscriptions: [] });

    const result = await service.listTenantDiagnostics();
    const summary = await service.getSummary();

    expect(result.items).toEqual([]);
    expect(result.totalAnalyzed).toBe(0);
    expect(summary.totalAnalyzed).toBe(0);
  });

  it('identifica lifecycle especial e ambiguidade', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { lifecycleType: LifecycleType.DEMO_INTERNAL }),
        tenant(TENANT_B),
      ],
      subscriptions: [
        subscription(TENANT_B, { id: 'sub-1' }),
        subscription(TENANT_B, { id: 'sub-2', plano: TenantPlano.ENTERPRISE }),
      ],
    });

    const result = await service.listTenantDiagnostics();

    expect(result.items.find((item) => item.tenantId === TENANT_A)?.source).toBe(
      TenantEntitlementSource.LIFECYCLE_OVERRIDE,
    );
    expect(result.items.find((item) => item.tenantId === TENANT_A)).toMatchObject({
      overrideType: LifecycleOverrideType.DEMO_INTERNAL,
      overrideReason: 'LIFECYCLE_OVERRIDE_DEMO_INTERNAL',
      matchedConditions: [LifecycleOverrideType.DEMO_INTERNAL],
      lifecycle: LifecycleType.DEMO_INTERNAL,
      billingEnabled: true,
      requiresManualReview: false,
      warnings: [],
    });
    expect(result.items.find((item) => item.tenantId === TENANT_B)?.source).toBe(
      TenantEntitlementSource.AMBIGUOUS_SUBSCRIPTION,
    );
  });

  it('detalhe retorna diagnostico de lifecycle override sanitizado', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, {
          status: TenantStatus.TRIAL,
          billingEnabled: false,
          trialEndsAt: FUTURE,
        }),
      ],
    });

    const result = await service.getTenantDiagnostic(TENANT_A);

    expect(result).toMatchObject({
      tenantId: TENANT_A,
      source: TenantEntitlementSource.LIFECYCLE_OVERRIDE,
      overrideType: LifecycleOverrideType.MULTIPLE_OVERRIDE_REASONS,
      overrideReason: 'MULTIPLE_LIFECYCLE_OVERRIDE_REASONS',
      matchedConditions: [
        LifecycleOverrideType.TRIAL,
        LifecycleOverrideType.BILLING_DISABLED,
      ],
      billingEnabled: false,
      trialEndsAt: FUTURE.toISOString(),
      trialState: LifecycleOverrideTrialState.ACTIVE,
      requiresManualReview: true,
      manualReviewReason: 'PAID_PLAN_WITH_BILLING_DISABLED',
      warnings: ['PAID_PLAN_WITH_BILLING_DISABLED'],
      shouldEnforce: false,
      mode: 'observe',
    });
    expect(JSON.stringify(result)).not.toContain('should-not-leak@example.com');
  });

  it('summary agrega byOverrideType no escopo PAGE', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { lifecycleType: LifecycleType.DEMO_INTERNAL }),
        tenant(TENANT_B, { billingEnabled: false }),
      ],
    });

    const summary = await service.getSummary();

    expect(summary.summaryScope).toBe('PAGE');
    expect(summary.totalAnalyzed).toBe(2);
    expect(summary.byOverrideType).toEqual({
      [LifecycleOverrideType.DEMO_INTERNAL]: 1,
      [LifecycleOverrideType.BILLING_DISABLED]: 1,
    });
  });

  it('filtra por overrideType quando informado', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { lifecycleType: LifecycleType.DEMO_INTERNAL }),
        tenant(TENANT_B, { billingEnabled: false }),
      ],
    });

    const result = await service.listTenantDiagnostics({
      source: TenantEntitlementSource.LIFECYCLE_OVERRIDE,
      overrideType: LifecycleOverrideType.BILLING_DISABLED,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      tenantId: TENANT_B,
      overrideType: LifecycleOverrideType.BILLING_DISABLED,
    });
  });

  it('retorna e filtra trialDiagnostic no escopo PAGE sem escrita', async () => {
    const { service, tenantRepository, subscriptionRepository } = makeService({
      tenants: [
        tenant(TENANT_A, { status: TenantStatus.TRIAL, trialEndsAt: FUTURE }),
        tenant(TENANT_B, { status: TenantStatus.TRIAL, trialEndsAt: PAST }),
      ],
    });

    const result = await service.listTenantDiagnostics({ trialStatus: TrialDiagnosticStatus.ACTIVE });
    const summary = await service.getSummary();

    expect(result).toMatchObject({
      total: 2,
      totalScope: 'BASE_FILTER',
      totalAnalyzed: 2,
      filteredCount: 1,
      filterScope: 'PAGE',
    });
    expect(result.items[0].trialDiagnostic).toMatchObject({
      status: TrialDiagnosticStatus.ACTIVE,
      isActive: true,
      isExpired: false,
    });
    expect(summary.summaryScope).toBe('PAGE');
    expect(summary.byTrialStatus).toMatchObject({
      [TrialDiagnosticStatus.ACTIVE]: 1,
      [TrialDiagnosticStatus.EXPIRED]: 1,
    });
    expect((tenantRepository as any).save).toBeUndefined();
    expect((tenantRepository as any).update).toBeUndefined();
    expect((subscriptionRepository as any).save).toBeUndefined();
  });

  it('retorna, filtra e agrega trialPolicy no escopo PAGE sem alterar entitlement', async () => {
    const { service, tenantRepository, subscriptionRepository } = makeService({
      tenants: [
        tenant(TENANT_A, { status: TenantStatus.TRIAL, trialEndsAt: FUTURE }),
        tenant(TENANT_B, { status: TenantStatus.TRIAL, trialEndsAt: PAST }),
      ],
    });

    const result = await service.listTenantDiagnostics({
      trialPolicyDecision: TrialPolicyDecision.KEEP_TRIAL_ACTIVE,
    });
    const summary = await service.getSummary();

    expect(result).toMatchObject({ filterScope: 'PAGE', total: 2, filteredCount: 1 });
    expect(result.items[0].trialPolicy).toMatchObject({
      mode: 'observe',
      shouldEnforce: false,
      decision: TrialPolicyDecision.KEEP_TRIAL_ACTIVE,
      recommendedStatus: TenantStatus.TRIAL,
      recommendedPlan: TenantPlano.PRO,
    });
    expect(summary.byTrialPolicyDecision).toMatchObject({
      [TrialPolicyDecision.KEEP_TRIAL_ACTIVE]: 1,
      [TrialPolicyDecision.EXPIRE_TO_FREE]: 1,
    });
    expect((tenantRepository as any).save).toBeUndefined();
    expect((subscriptionRepository as any).save).toBeUndefined();
  });

  it('sempre expõe trialDiagnostic, inclusive com assinatura ativa', async () => {
    const trialTenant = tenant('550e8400-e29b-41d4-a716-446655440004', {
      status: TenantStatus.TRIAL,
      trialEndsAt: FUTURE,
    });
    const { service, tenantRepository } = makeService({
      tenants: [
        tenant(TENANT_A),
        tenant(TENANT_B, { lifecycleType: LifecycleType.DEMO_INTERNAL }),
        tenant('550e8400-e29b-41d4-a716-446655440003', {
          lifecycleType: LifecycleType.DEMO_INTERNAL,
          trialEndsAt: FUTURE,
        }),
        trialTenant,
      ],
      subscriptions: [subscription('550e8400-e29b-41d4-a716-446655440004')],
    });
    tenantRepository.findOne.mockResolvedValue(trialTenant);

    const result = await service.listTenantDiagnostics();
    const detail = await service.getTenantDiagnostic('550e8400-e29b-41d4-a716-446655440004');

    expect(result.items.map((item) => item.trialDiagnostic.status)).toEqual([
      TrialDiagnosticStatus.NOT_APPLICABLE,
      TrialDiagnosticStatus.NOT_APPLICABLE,
      TrialDiagnosticStatus.DEMO_WITH_RESIDUAL_TRIAL_DATE,
      TrialDiagnosticStatus.ACTIVE,
    ]);
    expect(detail.trialDiagnostic.status).toBe(TrialDiagnosticStatus.ACTIVE);
    expect(detail.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
  });

  it('reutiliza o mesmo evaluatedAt para toda a pagina e no detalhe', async () => {
    const { service } = makeService({
      tenants: [
        tenant(TENANT_A, { status: TenantStatus.TRIAL, trialEndsAt: FUTURE }),
        tenant(TENANT_B, { status: TenantStatus.TRIAL, trialEndsAt: PAST }),
      ],
    });

    const page = await service.listTenantDiagnostics();
    const detail = await service.getTenantDiagnostic(TENANT_A);

    expect(page.items[0].trialDiagnostic.evaluatedAt).toBe(page.items[1].trialDiagnostic.evaluatedAt);
    expect(page.items[0].trialPolicy.evaluatedAt).toBe(page.items[1].trialPolicy.evaluatedAt);
    expect(detail.trialDiagnostic).toMatchObject({
      status: TrialDiagnosticStatus.ACTIVE,
      evaluatedAt: expect.any(String),
    });
  });

  it('detalhe retorna tenant especifico e 404 para inexistente', async () => {
    const { service, tenantRepository } = makeService({
      tenants: [tenant(TENANT_A)],
      subscriptions: [subscription(TENANT_A)],
    });

    await expect(service.getTenantDiagnostic(TENANT_A)).resolves.toMatchObject({
      tenantId: TENANT_A,
      shouldEnforce: false,
    });

    tenantRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.getTenantDiagnostic(TENANT_A)).rejects.toThrow(NotFoundException);
  });

  it('rejeita filtros invalidos', async () => {
    const { service } = makeService();

    await expect(service.listTenantDiagnostics({ page: '0' })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ limit: '-1' })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ isDivergent: 'yes' })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ declaredPlan: 'CUSTOM' as TenantPlano })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ recommendedPlan: 'CUSTOM' as TenantPlano })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ overrideType: 'CUSTOM' as LifecycleOverrideType })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ trialStatus: 'CUSTOM' as TrialDiagnosticStatus })).rejects.toThrow(BadRequestException);
    await expect(service.listTenantDiagnostics({ trialPolicyDecision: 'CUSTOM' as TrialPolicyDecision })).rejects.toThrow(BadRequestException);
  });

  it('nao chama FeatureGuard nem altera tenants ou assinaturas', async () => {
    const { service, tenantRepository, subscriptionRepository } = makeService({
      tenants: [tenant(TENANT_A)],
      subscriptions: [subscription(TENANT_A, { currentPeriodEnd: PAST })],
    });

    const result = await service.listTenantDiagnostics();

    expect(result.items[0]).toMatchObject({
      declaredPlan: TenantPlano.PRO,
      recommendedPlan: TenantPlano.FREE,
      effectivePlanForAuthorization: TenantPlano.PRO,
      shouldEnforce: false,
    });
    expect((tenantRepository as any).save).toBeUndefined();
    expect((subscriptionRepository as any).save).toBeUndefined();
  });
});
