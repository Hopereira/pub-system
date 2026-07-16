import { TrialLifecycleOrchestratorService } from './trial-lifecycle-orchestrator.service';
import { LifecycleType, TenantPlano, TenantStatus } from '../../common/tenant/entities/tenant.entity';

const expired = {
  id: 'tenant-1', status: TenantStatus.TRIAL, plano: TenantPlano.BASIC,
  lifecycleType: LifecycleType.NORMAL, trialEndsAt: new Date('2020-01-01'),
};

function createService(options: { lock?: boolean; enabled?: string; tenants?: any[] } = {}) {
  const runner = { connect: jest.fn(), release: jest.fn(), query: jest.fn()
    .mockResolvedValueOnce([{ locked: options.lock ?? true }])
    .mockResolvedValue(undefined) };
  const tenantRepository = { find: jest.fn().mockResolvedValueOnce(options.tenants ?? [expired]).mockResolvedValueOnce([]) };
  const subscriptionRepository = { find: jest.fn().mockResolvedValue([]) };
  const transition = {
    assertFreePlanAvailable: jest.fn().mockResolvedValue(undefined),
    expireEligibleTrialToFreeInternally: jest.fn().mockResolvedValue({ updated: true }),
  };
  const service = new TrialLifecycleOrchestratorService(
    tenantRepository as any, subscriptionRepository as any,
    { createQueryRunner: jest.fn().mockReturnValue(runner) } as any, transition as any,
  );
  if (options.enabled === undefined) delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
  else process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = options.enabled;
  return { service, transition, tenantRepository, subscriptionRepository, runner };
}

describe('TrialLifecycleOrchestratorService', () => {
  const original = process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
  afterEach(() => {
    if (original === undefined) delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
    else process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = original;
  });

  it.each([undefined, 'false', '1', 'yes', 'TRUE'])('observes without transitions when the switch is %s', async (enabled) => {
    const { service, transition } = createService({ enabled });
    const result = await service.orchestrate();
    expect(result).toMatchObject({ mode: 'observe', shouldEnforce: false, scannedCount: 1 });
    expect(transition.expireEligibleTrialToFreeInternally).not.toHaveBeenCalled();
  });

  it('delegates EXPIRE_TO_FREE only when explicitly enabled', async () => {
    const { service, transition } = createService({ enabled: 'true' });
    const result = await service.orchestrate();
    expect(result).toMatchObject({ mode: 'enforce', shouldEnforce: true, expiredToFreeCount: 1 });
    expect(transition.expireEligibleTrialToFreeInternally).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1', source: 'TRIAL_LIFECYCLE_JOB' }));
  });

  it('skips immediately when the global lock is unavailable', async () => {
    const { service, transition, tenantRepository } = createService({ lock: false, enabled: 'true' });
    const result = await service.orchestrate();
    expect(result).toMatchObject({ skippedReason: 'LOCK_NOT_ACQUIRED', scannedCount: 0 });
    expect(tenantRepository.find).not.toHaveBeenCalled();
    expect(transition.expireEligibleTrialToFreeInternally).not.toHaveBeenCalled();
  });

  it('aborts globally before scanning when the FREE plan is unavailable', async () => {
    const { service, transition, tenantRepository, subscriptionRepository } = createService({ enabled: 'true' });
    transition.assertFreePlanAvailable.mockRejectedValueOnce(Object.assign(new Error('free unavailable'), { response: { code: 'FREE_PLAN_NOT_AVAILABLE' } }));
    await expect(service.orchestrate()).rejects.toMatchObject({ response: { code: 'FREE_PLAN_NOT_AVAILABLE' } });
    expect(tenantRepository.find).not.toHaveBeenCalled();
    expect(subscriptionRepository.find).not.toHaveBeenCalled();
    expect(transition.expireEligibleTrialToFreeInternally).not.toHaveBeenCalled();
  });

  it.each([0, 1, 50, 51])('processes %i tenants in deterministic batches without subscription N+1', async (count) => {
    const tenants = Array.from({ length: count }, (_, index) => ({ ...expired, id: `tenant-${String(index).padStart(3, '0')}` }));
    const runner = { connect: jest.fn(), release: jest.fn(), query: jest.fn()
      .mockResolvedValueOnce([{ locked: true }]).mockResolvedValue(undefined) };
    const tenantRepository = { find: jest.fn().mockImplementation(async ({ where }: any) => {
      const lastId = where?.id?._value;
      return tenants.filter((tenant) => !lastId || tenant.id > lastId).slice(0, 50);
    }) };
    const subscriptionRepository = { find: jest.fn().mockResolvedValue([]) };
    const transition = { assertFreePlanAvailable: jest.fn(), expireEligibleTrialToFreeInternally: jest.fn() };
    delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
    const result = await new TrialLifecycleOrchestratorService(
      tenantRepository as any, subscriptionRepository as any,
      { createQueryRunner: jest.fn().mockReturnValue(runner) } as any, transition as any,
    ).orchestrate();

    expect(result.scannedCount).toBe(count);
    expect(Object.values(result.byDecision).reduce((sum, value) => sum + value, 0)).toBe(count);
    expect(subscriptionRepository.find).toHaveBeenCalledTimes(Math.ceil(count / 50));
    expect(transition.expireEligibleTrialToFreeInternally).not.toHaveBeenCalled();
    const subscriptionTenantSets = subscriptionRepository.find.mock.calls.map(([input]: any[]) => input.where.tenantId._value);
    expect(subscriptionTenantSets.flat()).toEqual(tenants.map((tenant) => tenant.id));
  });
});
