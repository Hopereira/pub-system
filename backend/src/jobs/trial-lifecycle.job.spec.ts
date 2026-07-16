import { TrialLifecycleJob } from './trial-lifecycle.job';
import { TenantStatus, LifecycleType } from '../common/tenant/entities/tenant.entity';

const NOW = new Date('2026-07-15T12:00:00.000Z');

function queryBuilder(result: unknown[]) {
  const builder: Record<string, jest.Mock> = {
    where: jest.fn(),
    andWhere: jest.fn(),
    getMany: jest.fn().mockResolvedValue(result),
  };
  builder.where.mockReturnValue(builder);
  builder.andWhere.mockReturnValue(builder);
  return builder;
}

function makeJob(candidates: unknown[]) {
  const builder = queryBuilder(candidates);
  const tenantRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(builder),
    save: jest.fn(),
    update: jest.fn(),
  };
  const funcionarioRepository = { findOne: jest.fn().mockResolvedValue(null) };
  const auditService = { log: jest.fn() };
  const timeline = { recordEvent: jest.fn() };
  const email = {
    sendTrialExpiringEmail: jest.fn(),
    sendTrialSuspendedEmail: jest.fn(),
    sendScheduledDeletionWarningEmail: jest.fn(),
  };
  const alertService = { alert: jest.fn().mockResolvedValue(undefined) };
  const job = new TrialLifecycleJob(
    tenantRepository as any,
    funcionarioRepository as any,
    auditService as any,
    timeline as any,
    email as any,
    alertService as any,
  );

  return { job, tenantRepository, auditService, timeline, email, alertService };
}

describe('TrialLifecycleJob automation kill switch', () => {
  const originalValue = process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;

  beforeEach(() => {
    delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
    jest.useFakeTimers().setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    if (originalValue === undefined) {
      delete process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED;
    } else {
      process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = originalValue;
    }
  });

  it.each([
    ['missing', undefined],
    ['explicit false', 'false'],
    ['invalid', 'enabled'],
    ['uppercase true', 'TRUE'],
    ['numeric true', '1'],
    ['affirmative word', 'yes'],
    ['surrounded true', ' true '],
  ])('suppresses every side effect when the switch is %s', async (_label, value) => {
    if (value !== undefined) process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = value;
    const candidate = {
      id: 'tenant-1',
      slug: 'tenant-1',
      status: TenantStatus.TRIAL,
      lifecycleType: LifecycleType.NORMAL,
      trialEndsAt: NOW,
      config: {},
    };
    const { job, tenantRepository, auditService, timeline, email, alertService } = makeJob([candidate]);

    await job.sendTrialExpirationWarnings();
    await job.autoSuspendExpiredTrials();
    await job.scheduleDeletionForLongSuspended();

    expect(tenantRepository.createQueryBuilder).toHaveBeenCalledTimes(3);
    expect(tenantRepository.save).not.toHaveBeenCalled();
    expect(tenantRepository.update).not.toHaveBeenCalled();
    expect(auditService.log).not.toHaveBeenCalled();
    expect(timeline.recordEvent).not.toHaveBeenCalled();
    expect(email.sendTrialExpiringEmail).not.toHaveBeenCalled();
    expect(email.sendTrialSuspendedEmail).not.toHaveBeenCalled();
    expect(email.sendScheduledDeletionWarningEmail).not.toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('keeps automation opt-in when explicitly enabled', async () => {
    process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED = 'true';
    const trialEndsAt = new Date(NOW.getTime() - 1);
    const candidate = {
      id: 'tenant-1',
      slug: 'tenant-1',
      status: TenantStatus.TRIAL,
      lifecycleType: LifecycleType.NORMAL,
      trialEndsAt,
      config: {},
    };
    const { job, tenantRepository, auditService, timeline, email, alertService } = makeJob([candidate]);

    await job.autoSuspendExpiredTrials();

    expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: TenantStatus.SUSPENSO,
      trialEndsAt: null,
    }));
    expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      oldData: expect.objectContaining({ trialEndsAt }),
      newData: expect.objectContaining({ trialEndDateCleared: true }),
    }));
    expect(timeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        previousTrialEndsAt: trialEndsAt,
        trialEndDateCleared: true,
      }),
    }));
    expect(email.sendTrialSuspendedEmail).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
