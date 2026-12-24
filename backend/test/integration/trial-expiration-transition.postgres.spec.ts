import { randomUUID } from 'crypto';
import { ConflictException } from '@nestjs/common';
import { FeatureGuard } from '../../src/common/tenant/guards/feature.guard';
import {
  LifecycleType,
  Tenant,
  TenantPlano,
  TenantStatus,
} from '../../src/common/tenant/entities/tenant.entity';
import {
  TRIAL_EXPIRATION_TRANSITION_CONFIRMATION,
  TrialExpirationTransitionService,
} from '../../src/common/tenant/services/trial-expiration-transition.service';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import {
  BillingCycle,
  Subscription,
  SubscriptionStatus,
} from '../../src/modulos/payment/entities/subscription.entity';
import { TenantTimelineEvent } from '../../src/modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

type Fixture = {
  tenant: Tenant;
  trialPlan: Plan;
  freePlan: Plan;
  paidPlan: Plan;
  createdPlanIds: string[];
};

const executeDto = {
  confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION,
  expectedCandidateCount: 1,
};

describe('TrialExpirationTransitionService (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  let cacheSpy: jest.SpyInstance | undefined;
  let fixture!: Fixture;
  let fixtureCreated = false;
  let createdPlanIds: string[] = [];
  let temporarilyActivatedPlanStates = new Map<string, boolean>();
  let expectedCatalogPlanAfterCleanup: Plan | undefined;
  let serviceA: TrialExpirationTransitionService;
  let serviceB: TrialExpirationTransitionService;
  let cleanupStatements: string[];

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });

  beforeEach(async () => {
    cacheSpy = jest
      .spyOn(FeatureGuard, 'invalidateCache')
      .mockImplementation(() => undefined);
    cleanupStatements = [];
    fixtureCreated = false;
    createdPlanIds = [];
    temporarilyActivatedPlanStates = new Map();
    expectedCatalogPlanAfterCleanup = undefined;
    fixture = await createFixture();
    fixtureCreated = true;
    serviceA = new TrialExpirationTransitionService(
      context.dataSourceA.getRepository(Tenant),
      context.dataSourceA,
    );
    serviceB = new TrialExpirationTransitionService(
      context.dataSourceB.getRepository(Tenant),
      context.dataSourceB,
    );
  });

  afterEach(async () => {
    try {
      for (const statement of cleanupStatements) {
        await context.observer.query(statement);
      }
      if (fixtureCreated) {
        await context.observer
          .getRepository(TenantTimelineEvent)
          .delete({ tenantId: fixture.tenant.id });
        await context.observer
          .getRepository(Subscription)
          .delete({ tenantId: fixture.tenant.id });
        await context.observer
          .getRepository(Tenant)
          .delete({ id: fixture.tenant.id });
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
        cacheSpy?.mockRestore();
        fixtureCreated = false;
        createdPlanIds = [];
      }
    }
  });

  afterAll(async () => {
    if (context) await context.cleanup();
  });

  it('rolls back the tenant transition when the mandatory timeline insert fails, then retries safely', async () => {
    const names = temporaryNames('timeline');
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.type = 'trial_expired_to_free' THEN
          RAISE EXCEPTION 'forced timeline failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE INSERT ON tenant_timeline_events
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(
      `DROP TRIGGER IF EXISTS ${names.triggerName} ON tenant_timeline_events;`,
    );
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);

    await expect(serviceA.execute(executeDto, {})).rejects.toThrow(
      'forced timeline failure',
    );
    await expectPersistedTrial();
    expect(await timelineCount()).toBe(0);
    expect(cacheSpy).not.toHaveBeenCalled();

    await context.observer.query(
      `DROP TRIGGER ${names.triggerName} ON tenant_timeline_events;`,
    );
    cleanupStatements = cleanupStatements.filter(
      (statement) => !statement.includes('DROP TRIGGER'),
    );

    const result = await serviceA.execute(executeDto, {});
    expect(result).toMatchObject({ updatedCount: 1, alreadyClean: false });
    await expectPersistedFree();
    expect(await timelineCount()).toBe(1);
    expect(cacheSpy).toHaveBeenCalledTimes(1);
    expect(cacheSpy).toHaveBeenCalledWith(fixture.tenant.id);
  });

  it('rolls back the whole transaction when persisting the tenant fails', async () => {
    const names = temporaryNames('tenant');
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.id = '${fixture.tenant.id}'::uuid THEN
          RAISE EXCEPTION 'forced tenant failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE UPDATE ON tenants
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(
      `DROP TRIGGER IF EXISTS ${names.triggerName} ON tenants;`,
    );
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);

    await expect(serviceA.execute(executeDto, {})).rejects.toThrow(
      'forced tenant failure',
    );
    await expectPersistedTrial();
    expect(await timelineCount()).toBe(0);
    expect(cacheSpy).not.toHaveBeenCalled();
  });

  it('does not overwrite a paid activation that commits while the administrative execute waits on the tenant row', async () => {
    const paidRunner = context.dataSourceA.createQueryRunner();
    await paidRunner.connect();
    await paidRunner.startTransaction();
    try {
      await paidRunner.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`payment:activate-plan:${fixture.tenant.id}`],
      );
      await paidRunner.manager.getRepository(Subscription).save({
        tenantId: fixture.tenant.id,
        plano: TenantPlano.PRO,
        status: SubscriptionStatus.ACTIVE,
        billingCycle: BillingCycle.MONTHLY,
        price: 100,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      });
      const paidTenant = await paidRunner.manager
        .getRepository(Tenant)
        .findOneByOrFail({ id: fixture.tenant.id });
      paidTenant.status = TenantStatus.ATIVO;
      paidTenant.plano = TenantPlano.PRO;
      paidTenant.trialEndsAt = null;
      await paidRunner.manager.getRepository(Tenant).save(paidTenant);

      const execute = serviceB.execute(executeDto, {});
      await waitForAdministrativeLockWait();
      await paidRunner.commitTransaction();
      await expect(execute).rejects.toBeInstanceOf(ConflictException);
    } finally {
      if (paidRunner.isTransactionActive) {
        await paidRunner.rollbackTransaction();
      }
      await paidRunner.release();
    }

    const tenant = await context.observer
      .getRepository(Tenant)
      .findOneByOrFail({ id: fixture.tenant.id });
    expect(tenant).toMatchObject({
      status: TenantStatus.ATIVO,
      plano: TenantPlano.PRO,
      trialEndsAt: null,
    });
    expect(await timelineCount()).toBe(0);
    expect(cacheSpy).not.toHaveBeenCalled();
  });

  it('serializes two concurrent executes and records one timeline event', async () => {
    const results = await Promise.allSettled([
      serviceA.execute(executeDto, {}),
      serviceB.execute(executeDto, {}),
    ]);

    const fulfilled = results.filter(
      (
        result,
      ): result is PromiseFulfilledResult<
        Awaited<ReturnType<typeof serviceA.execute>>
      > => result.status === 'fulfilled',
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0].value.updatedCount).toBe(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    await expectPersistedFree();
    expect(await timelineCount()).toBe(1);
    expect(cacheSpy).toHaveBeenCalledTimes(1);
  });

  it('is idempotent after a successful execution and invalidates cache only for the real transition', async () => {
    const first = await serviceA.execute(executeDto, {});
    expect(first).toMatchObject({ updatedCount: 1, alreadyClean: false });
    expect((await serviceB.preview()).candidateCount).toBe(0);

    const second = await serviceB.execute(
      { ...executeDto, expectedCandidateCount: 0 },
      {},
    );
    expect(second).toMatchObject({ updatedCount: 0, alreadyClean: true });
    await expectPersistedFree();
    expect(await timelineCount()).toBe(1);
    expect(cacheSpy).toHaveBeenCalledTimes(1);
  });

  it('temporarily activates and restores a pre-existing disabled FREE plan, including partial fixture setup failure', async () => {
    const plans = context.observer.getRepository(Plan);
    const hadPreviousPlanState = temporarilyActivatedPlanStates.has(
      fixture.freePlan.id,
    );
    const previousPlanState = temporarilyActivatedPlanStates.get(
      fixture.freePlan.id,
    );
    const catalogOriginal = {
      ...fixture.freePlan,
      isActive: previousPlanState ?? fixture.freePlan.isActive,
    };
    const original = { ...fixture.freePlan, isActive: false };
    const { updatedAt: _updatedAt, ...originalFunctionalConfiguration } =
      original;
    expectedCatalogPlanAfterCleanup = catalogOriginal;

    try {
      await plans.update(fixture.freePlan.id, { isActive: false });

      await expect(createFixture(true)).rejects.toThrow(
        'forced fixture setup failure',
      );
      expect(
        await plans.findOneByOrFail({ id: fixture.freePlan.id }),
      ).toMatchObject({
        id: fixture.freePlan.id,
        code: TenantPlano.FREE,
        isActive: true,
      });
      await expect(serviceA.execute(executeDto, {})).resolves.toMatchObject({
        updatedCount: 1,
      });

      await restoreTemporarilyActivatedPlans();
      const restored = await plans.findOneByOrFail({ id: fixture.freePlan.id });
      expect(restored).toMatchObject(originalFunctionalConfiguration);
      expect(restored.updatedAt).toBeInstanceOf(Date);
    } finally {
      await plans.update(fixture.freePlan.id, {
        isActive: fixture.freePlan.isActive,
      });
      if (hadPreviousPlanState) {
        temporarilyActivatedPlanStates.set(
          fixture.freePlan.id,
          previousPlanState!,
        );
      } else {
        temporarilyActivatedPlanStates.delete(fixture.freePlan.id);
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

  async function createFixture(
    failAfterFreePlanActivation = false,
  ): Promise<Fixture> {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
    const plans = context.observer.getRepository(Plan);
    const ensurePlan = async (
      code: TenantPlano,
      name: string,
    ): Promise<Plan> => {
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
    };
    const trialPlan = await ensurePlan(
      TenantPlano.BASIC,
      `TEST_TRIAL_${suffix}`,
    );
    const freePlan = await ensurePlan(TenantPlano.FREE, `FREE_${suffix}`);
    const paidPlan = await ensurePlan(TenantPlano.PRO, `TEST_PAID_${suffix}`);
    if (failAfterFreePlanActivation)
      throw new Error('forced fixture setup failure');
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: `Integration ${suffix}`,
      slug: `integration-${suffix.toLowerCase()}`,
      status: TenantStatus.TRIAL,
      plano: TenantPlano.BASIC,
      lifecycleType: LifecycleType.NORMAL,
      trialEndsAt: new Date(Date.now() - 60_000),
    });
    return { tenant, trialPlan, freePlan, paidPlan, createdPlanIds };
  }

  async function restoreTemporarilyActivatedPlans(): Promise<void> {
    if (!context) return;
    const plans = context.observer.getRepository(Plan);
    for (const [id, isActive] of temporarilyActivatedPlanStates) {
      await plans.update(id, { isActive });
    }
    temporarilyActivatedPlanStates.clear();
  }

  async function timelineCount(): Promise<number> {
    return context.observer.getRepository(TenantTimelineEvent).countBy({
      tenantId: fixture.tenant.id,
      type: 'trial_expired_to_free',
    });
  }

  async function expectPersistedTrial(): Promise<void> {
    const tenant = await context.observer
      .getRepository(Tenant)
      .findOneByOrFail({ id: fixture.tenant.id });
    expect(tenant.status).toBe(TenantStatus.TRIAL);
    expect(tenant.plano).toBe(TenantPlano.BASIC);
    expect(tenant.trialEndsAt).toBeInstanceOf(Date);
  }

  async function expectPersistedFree(): Promise<void> {
    const tenant = await context.observer
      .getRepository(Tenant)
      .findOneByOrFail({ id: fixture.tenant.id });
    expect(tenant).toMatchObject({
      status: TenantStatus.ATIVO,
      plano: TenantPlano.FREE,
      trialEndsAt: null,
    });
  }

  async function waitForAdministrativeLockWait(): Promise<void> {
    const timeoutAt = Date.now() + 10_000;
    while (Date.now() < timeoutAt) {
      const rows = await context.observer.query(`
        SELECT 1
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE 'SELECT "tenant".%'
      `);
      if (rows.length) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(
      'administrative execute did not wait for the paid tenant row lock',
    );
  }
});

function temporaryNames(prefix: string): {
  functionName: string;
  triggerName: string;
} {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  return {
    functionName: `integration_${prefix}_fn_${suffix}`,
    triggerName: `integration_${prefix}_trigger_${suffix}`,
  };
}
