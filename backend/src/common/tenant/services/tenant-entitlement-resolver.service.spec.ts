import { Logger } from '@nestjs/common';
import { TenantPlano, TenantStatus, LifecycleType } from '../entities/tenant.entity';
import {
  SubscriptionStatus,
  Subscription,
} from '../../../modulos/payment/entities/subscription.entity';
import {
  LifecycleOverrideType,
  LifecycleOverrideTrialState,
  TenantEntitlementResolverService,
  TenantEntitlementSource,
} from './tenant-entitlement-resolver.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
const OTHER_TENANT_ID = '550e8400-e29b-41d4-a716-446655440002';
const NOW = new Date('2026-07-14T12:00:00.000Z');
const FUTURE = new Date('2026-08-14T12:00:00.000Z');
const PAST = new Date('2026-06-14T12:00:00.000Z');

function makeTenant(overrides: Record<string, unknown> = {}) {
  return {
    id: TENANT_ID,
    plano: TenantPlano.PRO,
    status: TenantStatus.ATIVO,
    lifecycleType: LifecycleType.NORMAL,
    billingEnabled: true,
    ...overrides,
  };
}

function makeSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1',
    tenantId: TENANT_ID,
    plano: TenantPlano.PRO,
    status: SubscriptionStatus.ACTIVE,
    currentPeriodStart: PAST,
    currentPeriodEnd: FUTURE,
    createdAt: PAST,
    ...overrides,
  } as Subscription;
}

function makeResolver(options?: {
  tenant?: Record<string, unknown> | null;
  subscriptions?: Subscription[];
}) {
  const tenant = options?.tenant === undefined ? makeTenant() : options.tenant;
  const tenantRepository = {
    findOne: jest.fn().mockResolvedValue(tenant),
  };
  const subscriptionRepository = {
    find: jest.fn().mockResolvedValue(options?.subscriptions ?? []),
  };
  const resolver = new TenantEntitlementResolverService(
    tenantRepository as any,
    subscriptionRepository as any,
  );

  return { resolver, tenantRepository, subscriptionRepository };
}

describe('TenantEntitlementResolverService', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('recomenda FREE para tenant FREE sem assinatura', async () => {
    const { resolver } = makeResolver({ tenant: makeTenant({ plano: TenantPlano.FREE }) });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.declaredPlan).toBe(TenantPlano.FREE);
    expect(result.recommendedPlan).toBe(TenantPlano.FREE);
    expect(result.source).toBe(TenantEntitlementSource.NO_SUBSCRIPTION);
    expect(result.shouldEnforce).toBe(false);
    expect(result.isDivergent).toBe(false);
  });

  it('detecta divergencia quando tenant FREE possui assinatura paga ACTIVE futura', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.FREE }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.declaredPlan).toBe(TenantPlano.FREE);
    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.ACTIVE_SUBSCRIPTION);
    expect(result.isDivergent).toBe(true);
    expect(result.shouldEnforce).toBe(false);
  });

  it('recomenda PRO para assinatura ACTIVE com periodo futuro', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.PRO }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.ACTIVE_SUBSCRIPTION);
    expect(result.isDivergent).toBe(false);
  });

  it('prioriza assinatura ACTIVE valida sobre PENDING mais recente', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.PRO }),
      subscriptions: [
        makeSubscription({
          id: 'sub-pending',
          status: SubscriptionStatus.PENDING,
          plano: TenantPlano.ENTERPRISE,
          currentPeriodEnd: new Date('2026-09-14T12:00:00.000Z'),
          createdAt: new Date('2026-07-14T13:00:00.000Z'),
        }),
        makeSubscription({
          id: 'sub-active',
          status: SubscriptionStatus.ACTIVE,
          plano: TenantPlano.PRO,
          currentPeriodEnd: FUTURE,
          createdAt: PAST,
        }),
      ],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.subscriptionId).toBe('sub-active');
    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.ACTIVE_SUBSCRIPTION);
  });

  it('recomenda ENTERPRISE para assinatura ACTIVE futura', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.ENTERPRISE }),
      subscriptions: [makeSubscription({ plano: TenantPlano.ENTERPRISE })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.ENTERPRISE);
    expect(result.source).toBe(TenantEntitlementSource.ACTIVE_SUBSCRIPTION);
  });

  it('marca divergencia quando plano declarado difere da assinatura ativa', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.BASIC }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.declaredPlan).toBe(TenantPlano.BASIC);
    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.isDivergent).toBe(true);
  });

  it('preserva ACTIVE legado sem currentPeriodStart', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ currentPeriodStart: null as any })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.LEGACY_ACTIVE_SUBSCRIPTION);
    expect(result.shouldEnforce).toBe(false);
  });

  it('preserva ACTIVE legado sem currentPeriodEnd', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ currentPeriodEnd: null as any })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.LEGACY_ACTIVE_SUBSCRIPTION);
  });

  it('preserva tenant pago sem assinatura como legado', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.ENTERPRISE }),
      subscriptions: [],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.ENTERPRISE);
    expect(result.source).toBe(TenantEntitlementSource.NO_SUBSCRIPTION_LEGACY);
    expect(result.isDivergent).toBe(true);
  });

  it('preserva tenant DEMO_INTERNAL por lifecycle override', async () => {
    const { resolver, subscriptionRepository } = makeResolver({
      tenant: makeTenant({
        plano: TenantPlano.ENTERPRISE,
        lifecycleType: LifecycleType.DEMO_INTERNAL,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.ENTERPRISE);
    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.reason).toBe('TENANT_LIFECYCLE_OVERRIDE');
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.DEMO_INTERNAL,
      overrideReason: 'LIFECYCLE_OVERRIDE_DEMO_INTERNAL',
      lifecycle: LifecycleType.DEMO_INTERNAL,
      billingEnabled: true,
      matchedConditions: [LifecycleOverrideType.DEMO_INTERNAL],
    });
    expect(subscriptionRepository.find).not.toHaveBeenCalled();
  });

  it('preserva tenant TRIAL por lifecycle override', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({
        plano: TenantPlano.BASIC,
        status: TenantStatus.TRIAL,
        trialEndsAt: FUTURE,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.BASIC);
    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.TRIAL,
      overrideReason: 'LIFECYCLE_OVERRIDE_TRIAL',
      matchedConditions: [LifecycleOverrideType.TRIAL],
      trialEndsAt: FUTURE,
      trialState: LifecycleOverrideTrialState.ACTIVE,
      requiresManualReview: false,
    });
  });

  it('diagnostica TRIAL vencido sem tratar como trial saudavel', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({
        status: TenantStatus.TRIAL,
        trialEndsAt: PAST,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.recommendedPlan).toBe(result.declaredPlan);
    expect(result.shouldEnforce).toBe(false);
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.TRIAL,
      trialState: LifecycleOverrideTrialState.EXPIRED,
      requiresManualReview: true,
      manualReviewReason: 'TRIAL_PERIOD_EXPIRED',
      warnings: ['TRIAL_PERIOD_EXPIRED'],
    });
  });

  it('diagnostica TRIAL sem trialEndsAt como revisao manual', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({
        status: TenantStatus.TRIAL,
        trialEndsAt: null,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.TRIAL,
      trialState: LifecycleOverrideTrialState.MISSING_END,
      requiresManualReview: true,
      manualReviewReason: 'TRIAL_WITHOUT_END_DATE',
      warnings: ['TRIAL_WITHOUT_END_DATE'],
    });
  });

  it('preserva tenant com billing desabilitado por lifecycle override', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ billingEnabled: false }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.effectivePlanForAuthorization).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.shouldEnforce).toBe(false);
    expect(result.mode).toBe('observe');
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.BILLING_DISABLED,
      overrideReason: 'LIFECYCLE_OVERRIDE_BILLING_DISABLED',
      billingEnabled: false,
      matchedConditions: [LifecycleOverrideType.BILLING_DISABLED],
      requiresManualReview: true,
      manualReviewReason: 'PAID_PLAN_WITH_BILLING_DISABLED',
      warnings: ['PAID_PLAN_WITH_BILLING_DISABLED'],
    });
  });

  it('diagnostica trialEndsAt futuro fora de TRIAL quando ha override por billing', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({
        status: TenantStatus.ATIVO,
        billingEnabled: false,
        trialEndsAt: FUTURE,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.BILLING_DISABLED,
      trialState: LifecycleOverrideTrialState.ENDS_WITHOUT_TRIAL,
      requiresManualReview: true,
      warnings: [
        'TRIAL_ENDS_AT_WITHOUT_TRIAL_STATUS',
        'PAID_PLAN_WITH_BILLING_DISABLED',
      ],
    });
  });

  it('reporta multiplas causas de lifecycle override sem escolher silenciosamente', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({
        lifecycleType: LifecycleType.DEMO_INTERNAL,
        status: TenantStatus.TRIAL,
        billingEnabled: false,
        trialEndsAt: FUTURE,
      }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.LIFECYCLE_OVERRIDE);
    expect(result.recommendedPlan).toBe(result.declaredPlan);
    expect(result.effectivePlanForAuthorization).toBe(result.declaredPlan);
    expect(result.shouldEnforce).toBe(false);
    expect(result.mode).toBe('observe');
    expect(result.lifecycleOverride).toMatchObject({
      overrideType: LifecycleOverrideType.MULTIPLE_OVERRIDE_REASONS,
      overrideReason: 'MULTIPLE_LIFECYCLE_OVERRIDE_REASONS',
      matchedConditions: [
        LifecycleOverrideType.DEMO_INTERNAL,
        LifecycleOverrideType.TRIAL,
        LifecycleOverrideType.BILLING_DISABLED,
      ],
      requiresManualReview: true,
      warnings: ['PAID_PLAN_WITH_BILLING_DISABLED'],
    });
  });

  it('nao anexa lifecycleOverride em ACTIVE_SUBSCRIPTION', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription()],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.ACTIVE_SUBSCRIPTION);
    expect(result.lifecycleOverride).toBeUndefined();
  });

  it('nao anexa lifecycleOverride em NO_SUBSCRIPTION', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.FREE }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.NO_SUBSCRIPTION);
    expect(result.lifecycleOverride).toBeUndefined();
  });

  it('lifecycle invalido nao vira override silencioso', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ lifecycleType: 'CUSTOM' }),
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.NO_SUBSCRIPTION_LEGACY);
    expect(result.lifecycleOverride).toBeUndefined();
  });

  it('assinatura ACTIVE com fim exatamente igual a now recomenda FREE', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ currentPeriodEnd: NOW })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.FREE);
    expect(result.source).toBe(TenantEntitlementSource.EXPIRED_SUBSCRIPTION);
  });

  it('assinatura ACTIVE com fim anterior recomenda FREE', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ currentPeriodEnd: PAST })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.FREE);
    expect(result.source).toBe(TenantEntitlementSource.EXPIRED_SUBSCRIPTION);
  });

  it('assinatura EXPIRED recomenda FREE', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ status: SubscriptionStatus.EXPIRED })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.FREE);
    expect(result.source).toBe(TenantEntitlementSource.EXPIRED_SUBSCRIPTION);
  });

  it('CANCELLED com periodo futuro preserva plano ate o fim pago', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ status: SubscriptionStatus.CANCELLED })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.CANCELLED_BUT_PAID_PERIOD);
  });

  it('CANCELLED com periodo encerrado recomenda FREE', async () => {
    const { resolver } = makeResolver({
      subscriptions: [
        makeSubscription({ status: SubscriptionStatus.CANCELLED, currentPeriodEnd: PAST }),
      ],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.FREE);
    expect(result.source).toBe(TenantEntitlementSource.CANCELLED_PERIOD_ENDED);
  });

  it('duas assinaturas ACTIVE geram ambiguidade sem enforcement', async () => {
    const { resolver } = makeResolver({
      subscriptions: [
        makeSubscription({ id: 'sub-1', plano: TenantPlano.PRO }),
        makeSubscription({ id: 'sub-2', plano: TenantPlano.ENTERPRISE }),
      ],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.AMBIGUOUS_SUBSCRIPTION);
    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.shouldEnforce).toBe(false);
  });

  it('plano invalido na assinatura nao vira FREE', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ plano: 'CUSTOM' as TenantPlano })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.INVALID_STATE);
    expect(result.isDivergent).toBe(true);
  });

  it('status invalido nao aplica enforcement', async () => {
    const { resolver } = makeResolver({
      subscriptions: [makeSubscription({ status: 'past_due' as SubscriptionStatus })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.recommendedPlan).toBe(TenantPlano.PRO);
    expect(result.source).toBe(TenantEntitlementSource.INVALID_STATE);
    expect(result.shouldEnforce).toBe(false);
  });

  it('tenant inexistente retorna estado invalido observavel', async () => {
    const { resolver } = makeResolver({ tenant: null });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.source).toBe(TenantEntitlementSource.INVALID_STATE);
    expect(result.reason).toBe('TENANT_NOT_FOUND');
    expect(result.shouldEnforce).toBe(false);
  });

  it('todas as queries sao tenant-scoped', async () => {
    const { resolver, tenantRepository, subscriptionRepository } = makeResolver({
      subscriptions: [makeSubscription({ tenantId: OTHER_TENANT_ID })],
    });

    await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(tenantRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: TENANT_ID },
    }));
    expect(subscriptionRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: TENANT_ID },
    }));
  });

  it('divergencia gera log sanitizado em modo observe', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.BASIC }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(warnSpy).toHaveBeenCalledWith(expect.objectContaining({
      event: 'TENANT_ENTITLEMENT_DIVERGENCE',
      tenantId: TENANT_ID,
      declaredPlan: TenantPlano.BASIC,
      recommendedPlan: TenantPlano.PRO,
      source: TenantEntitlementSource.ACTIVE_SUBSCRIPTION,
      mode: 'observe',
    }));
    expect(JSON.stringify(warnSpy.mock.calls[0][0])).not.toContain('email');
    expect(JSON.stringify(warnSpy.mock.calls[0][0])).not.toContain('gateway');
  });

  it('caso normal nao gera warning', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.PRO }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('mantem Tenant.plano como plano efetivo de autorizacao', async () => {
    const { resolver } = makeResolver({
      tenant: makeTenant({ plano: TenantPlano.BASIC }),
      subscriptions: [makeSubscription({ plano: TenantPlano.PRO })],
    });

    const result = await resolver.resolveForTenant(TENANT_ID, NOW);

    expect(result.effectivePlanForAuthorization).toBe(TenantPlano.BASIC);
    expect(result.shouldEnforce).toBe(false);
  });
});
