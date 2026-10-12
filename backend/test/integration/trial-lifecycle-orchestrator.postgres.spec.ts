import { randomUUID } from 'crypto';
import { FeatureGuard } from '../../src/common/tenant/guards/feature.guard';
import {
  LifecycleType,
  Tenant,
  TenantPlano,
  TenantStatus,
} from '../../src/common/tenant/entities/tenant.entity';
import { TrialExpirationTransitionService } from '../../src/common/tenant/services/trial-expiration-transition.service';
import { TrialLifecycleOrchestratorService } from '../../src/jobs/services/trial-lifecycle-orchestrator.service';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import { Subscription } from '../../src/modulos/payment/entities/subscription.entity';
import { SubscriptionStatus } from '../../src/modulos/payment/entities/subscription.entity';
import { TenantTimelineEvent } from '../../src/modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

describe('TrialLifecycleOrchestratorService (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  let tenant!: Tenant;
  let tenantCreated = false;
  let createdPlanIds: string[] = [];
  let temporarilyActivatedPlanStates = new Map<string, boolean>();
  let expectedCatalogPlanAfterCleanup: Plan | undefined;
  let cache: jest.SpyInstance | undefined;
  const original = process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });
  beforeEach(async () => {
    process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = 'true';
    cache = jest
      .spyOn(FeatureGuard, 'invalidateCache')
      .mockImplementation(() => undefined);
    createdPlanIds = [];
    tenantCreated = false;
    temporarilyActivatedPlanStates = new Map();
    expectedCatalogPlanAfterCleanup = undefined;
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    await ensurePlan(TenantPlano.BASIC, `Trial ${suffix}`);
    await ensurePlan(TenantPlano.FREE, `Free ${suffix}`);
    tenant = await context.observer.getRepository(Tenant).save({
      nome: `Lifecycle ${suffix}`,
      slug: `lifecycle-${suffix}`,
      lifecycleType: LifecycleType.NORMAL,
      status: TenantStatus.TRIAL,
      plano: TenantPlano.BASIC,
      trialEndsAt: new Date(Date.now() - 60_000),
    });
    tenantCreated = true;
  });
  afterEach(async () => {
    try {
      if (tenantCreated) {
        await context.observer
          .getRepository(TenantTimelineEvent)
          .delete({ tenantId: tenant.id });
        await context.observer
          .getRepository(Subscription)
          .delete({ tenantId: tenant.id });
        await context.observer.getRepository(Tenant).delete({ id: tenant.id });
      }
    } finally {
      try {
        await restoreTemporarilyActivatedPlans();
        if (expectedCatalogPlanAfterCleanup) {
          const restored = await context.observer
            .getRepository(Plan)
            .findOneByOrFail({ id: expectedCatalogPlanAfterCleanup.id });
          const { updatedAt: _updatedAt, ...expectedFunctionalConfiguration } =
            expectedCatalogPlanAfterCleanup;
          expect(restored).toMatchObject(expectedFunctionalConfiguration);
          expect(restored.updatedAt).toBeInstanceOf(Date);
        }
      } finally {
        expectedCatalogPlanAfterCleanup = undefined;
        if (createdPlanIds.length) {
          await context.observer.getRepository(Plan).delete(createdPlanIds);
        }
        cache?.mockRestore();
        tenantCreated = false;
        createdPlanIds = [];
      }
    }
  });
  afterAll(async () => {
    if (original === undefined)
      delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
    else process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = original;
    if (context) await context.cleanup();
  });

  it('serializes two instances and remains idempotent after the committed transition', async () => {
    const first = orchestrator(context.dataSourceA);
    const second = orchestrator(context.dataSourceB);
    const results = await Promise.all([
      first.orchestrate(),
      second.orchestrate(),
    ]);
    expect(
      results.filter((result) => result.expiredToFreeCount === 1),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.skippedReason === 'LOCK_NOT_ACQUIRED'),
    ).toHaveLength(1);
    expect(
      await context.observer
        .getRepository(TenantTimelineEvent)
        .countBy({ tenantId: tenant.id, type: 'trial_expired_to_free' }),
    ).toBe(1);
    expect(cache).toHaveBeenCalledTimes(1);

    const retry = await first.orchestrate();
    expect(retry.expiredToFreeCount).toBe(0);
    expect(
      await context.observer
        .getRepository(TenantTimelineEvent)
        .countBy({ tenantId: tenant.id, type: 'trial_expired_to_free' }),
    ).toBe(1);
    expect(cache).toHaveBeenCalledTimes(1);
  });

  it('revalidates after a concurrent paid activation and never overwrites PRO with FREE', async () => {
    const expiration = new TrialExpirationTransitionService(
      context.dataSourceA.getRepository(Tenant),
      context.dataSourceA,
    );
    const service = new TrialLifecycleOrchestratorService(
      context.dataSourceA.getRepository(Tenant),
      context.dataSourceA.getRepository(Subscription),
      context.dataSourceA,
      expiration,
    );
    const original =
      expiration.expireEligibleTrialToFreeInternally.bind(expiration);
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    let reachedBarrier!: () => void;
    const reached = new Promise<void>((resolve) => {
      reachedBarrier = resolve;
    });
    jest
      .spyOn(expiration, 'expireEligibleTrialToFreeInternally')
      .mockImplementationOnce(async (input) => {
        reachedBarrier();
        await barrier;
        return original(input);
      });

    const running = service.orchestrate();
    await reached; // A classified EXPIRE_TO_FREE, but has not entered its per-tenant transaction.
    await context.dataSourceB.transaction(async (manager) => {
      const paidTenant = await manager
        .getRepository(Tenant)
        .findOneByOrFail({ id: tenant.id });
      paidTenant.status = TenantStatus.ATIVO;
      paidTenant.plano = TenantPlano.PRO;
      paidTenant.trialEndsAt = null;
      await manager.getRepository(Tenant).save(paidTenant);
      await manager.getRepository(Subscription).save({
        tenantId: tenant.id,
        plano: TenantPlano.PRO,
        status: SubscriptionStatus.ACTIVE,
        price: 10,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      });
      await manager.getRepository(TenantTimelineEvent).save({
        tenantId: tenant.id,
        type: 'paid_subscription_activated',
        severity: 'success',
        title: 'Paid subscription activated',
      });
    });
    releaseBarrier();
    const result = await running;

    const observed = await context.observer
      .getRepository(Tenant)
      .findOneByOrFail({ id: tenant.id });
    expect(result).toMatchObject({ expiredToFreeCount: 0, skippedCount: 1 });
    expect(observed).toMatchObject({
      status: TenantStatus.ATIVO,
      plano: TenantPlano.PRO,
      trialEndsAt: null,
    });
    expect(
      await context.observer
        .getRepository(Subscription)
        .countBy({ tenantId: tenant.id, status: SubscriptionStatus.ACTIVE }),
    ).toBe(1);
    expect(
      await context.observer
        .getRepository(TenantTimelineEvent)
        .countBy({ tenantId: tenant.id, type: 'paid_subscription_activated' }),
    ).toBe(1);
    expect(
      await context.observer
        .getRepository(TenantTimelineEvent)
        .countBy({ tenantId: tenant.id, type: 'trial_expired_to_free' }),
    ).toBe(0);
    expect(cache).not.toHaveBeenCalled();
  });

  it('rolls back a failed tenant and continues the batch with the next tenant', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const tenantB = await context.observer.getRepository(Tenant).save({
      nome: `Lifecycle B ${suffix}`,
      slug: `lifecycle-b-${suffix}`,
      lifecycleType: LifecycleType.NORMAL,
      status: TenantStatus.TRIAL,
      plano: TenantPlano.BASIC,
      trialEndsAt: new Date(Date.now() - 60_000),
    });
    const triggerName = `fail_trial_expired_${suffix}`;
    const functionName = `${triggerName}_fn`;
    try {
      await context.observer.query(
        `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.tenant_id::text = '${tenant.id}' THEN RAISE EXCEPTION 'tenant A forced failure'; END IF; RETURN NEW; END; $$`,
      );
      await context.observer.query(
        `CREATE TRIGGER ${triggerName} BEFORE INSERT ON tenant_timeline_events FOR EACH ROW WHEN (NEW.type = 'trial_expired_to_free') EXECUTE FUNCTION ${functionName}()`,
      );

      const result = await orchestrator(context.dataSourceA).orchestrate();
      const [a, b] = await Promise.all([
        context.observer
          .getRepository(Tenant)
          .findOneByOrFail({ id: tenant.id }),
        context.observer
          .getRepository(Tenant)
          .findOneByOrFail({ id: tenantB.id }),
      ]);
      expect(result).toMatchObject({
        scannedCount: 2,
        expiredToFreeCount: 1,
        failedCount: 1,
      });
      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            tenantId: tenant.id,
            decision: 'EXPIRE_TO_FREE',
            code: expect.any(String),
          }),
        ]),
      );
      expect(a).toMatchObject({
        status: TenantStatus.TRIAL,
        plano: TenantPlano.BASIC,
      });
      expect(a.trialEndsAt).not.toBeNull();
      expect(b).toMatchObject({
        status: TenantStatus.ATIVO,
        plano: TenantPlano.FREE,
        trialEndsAt: null,
      });
      expect(
        await context.observer
          .getRepository(TenantTimelineEvent)
          .countBy({ tenantId: tenant.id, type: 'trial_expired_to_free' }),
      ).toBe(0);
      expect(
        await context.observer
          .getRepository(TenantTimelineEvent)
          .countBy({ tenantId: tenantB.id, type: 'trial_expired_to_free' }),
      ).toBe(1);
      expect(cache).toHaveBeenCalledTimes(1);
    } finally {
      await context.observer.query(
        `DROP TRIGGER IF EXISTS ${triggerName} ON tenant_timeline_events`,
      );
      await context.observer.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await context.observer
        .getRepository(TenantTimelineEvent)
        .delete({ tenantId: tenantB.id });
      await context.observer
        .getRepository(Subscription)
        .delete({ tenantId: tenantB.id });
      await context.observer.getRepository(Tenant).delete({ id: tenantB.id });
    }
  });

  it('temporarily activates and restores a pre-existing disabled FREE plan after fixture setup starts', async () => {
    const plans = context.observer.getRepository(Plan);
    const freePlan = await plans.findOneByOrFail({ code: TenantPlano.FREE });
    const hadPreviousPlanState = temporarilyActivatedPlanStates.has(
      freePlan.id,
    );
    const previousPlanState = temporarilyActivatedPlanStates.get(freePlan.id);
    const catalogOriginal = {
      ...freePlan,
      isActive: previousPlanState ?? freePlan.isActive,
    };
    const original = { ...freePlan, isActive: false };
    const { updatedAt: _updatedAt, ...originalFunctionalConfiguration } =
      original;
    expectedCatalogPlanAfterCleanup = catalogOriginal;

    try {
      await plans.update(freePlan.id, { isActive: false });

      await ensurePlan(TenantPlano.FREE, 'unused');
      expect(await plans.findOneByOrFail({ id: freePlan.id })).toMatchObject({
        isActive: true,
      });
      await expect(
        orchestrator(context.dataSourceA).orchestrate(),
      ).resolves.toMatchObject({ expiredToFreeCount: 1 });

      await restoreTemporarilyActivatedPlans();
      const restored = await plans.findOneByOrFail({ id: freePlan.id });
      expect(restored).toMatchObject(originalFunctionalConfiguration);
      expect(restored.updatedAt).toBeInstanceOf(Date);
    } finally {
      await plans.update(freePlan.id, { isActive: freePlan.isActive });
      if (hadPreviousPlanState) {
        temporarilyActivatedPlanStates.set(freePlan.id, previousPlanState!);
      } else {
        temporarilyActivatedPlanStates.delete(freePlan.id);
      }
    }
  });

  it('keeps the FREE plan available to the next fixture after catalog restoration', async () => {
    expect(
      await context.observer
        .getRepository(Plan)
        .findOneByOrFail({ code: TenantPlano.FREE }),
    ).toMatchObject({ isActive: true });
  });

  function orchestrator(dataSource: any) {
    const expiration = new TrialExpirationTransitionService(
      dataSource.getRepository(Tenant),
      dataSource,
    );
    return new TrialLifecycleOrchestratorService(
      dataSource.getRepository(Tenant),
      dataSource.getRepository(Subscription),
      dataSource,
      expiration,
    );
  }

  async function ensurePlan(code: TenantPlano, name: string): Promise<Plan> {
    const plans = context.observer.getRepository(Plan);
    const existing = await plans.findOneBy({ code });
    if (existing) {
      if (code === TenantPlano.FREE && !existing.isActive) {
        temporarilyActivatedPlanStates.set(existing.id, existing.isActive);
        existing.isActive = true;
        return plans.save(existing);
      }
      return existing;
    }

    const created = await plans.save({ code, name, isActive: true });
    createdPlanIds.push(created.id);
    return created;
  }

  async function restoreTemporarilyActivatedPlans(): Promise<void> {
    if (!context) return;
    const plans = context.observer.getRepository(Plan);
    for (const [id, isActive] of temporarilyActivatedPlanStates) {
      await plans.update(id, { isActive });
    }
    temporarilyActivatedPlanStates.clear();
  }
});
