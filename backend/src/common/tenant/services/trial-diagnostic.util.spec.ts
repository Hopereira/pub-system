import { LifecycleType, TenantStatus } from '../entities/tenant.entity';
import { resolveTrialDiagnostic, TrialDiagnosticStatus } from './trial-diagnostic.util';

const NOW = new Date('2026-07-15T12:00:00.000Z');
const tenant = (overrides: Record<string, unknown> = {}) => ({
  status: TenantStatus.TRIAL,
  lifecycleType: LifecycleType.NORMAL,
  trialEndsAt: null,
  ...overrides,
});

describe('resolveTrialDiagnostic', () => {
  it.each([
    ['future trial', tenant({ trialEndsAt: new Date('2026-07-23T12:00:00.000Z') }), TrialDiagnosticStatus.ACTIVE],
    ['trial at now', tenant({ trialEndsAt: NOW }), TrialDiagnosticStatus.EXPIRED],
    ['past trial', tenant({ trialEndsAt: new Date('2026-07-14T12:00:00.000Z') }), TrialDiagnosticStatus.EXPIRED],
    ['missing trial end', tenant(), TrialDiagnosticStatus.MISSING_END_DATE],
    ['active outside trial', tenant({ status: TenantStatus.ATIVO, trialEndsAt: new Date('2026-07-23T12:00:00.000Z') }), TrialDiagnosticStatus.DATE_PRESENT_OUTSIDE_TRIAL],
    ['inactive outside trial', tenant({ status: TenantStatus.INATIVO, trialEndsAt: new Date('2026-07-14T12:00:00.000Z') }), TrialDiagnosticStatus.DATE_PRESENT_OUTSIDE_TRIAL],
    ['suspended outside trial', tenant({ status: TenantStatus.SUSPENSO, trialEndsAt: new Date('2026-07-14T12:00:00.000Z') }), TrialDiagnosticStatus.DATE_PRESENT_OUTSIDE_TRIAL],
    ['demo without date', tenant({ status: TenantStatus.ATIVO, lifecycleType: LifecycleType.DEMO_INTERNAL }), TrialDiagnosticStatus.NOT_APPLICABLE],
    ['demo future residual', tenant({ lifecycleType: LifecycleType.DEMO_INTERNAL, trialEndsAt: new Date('2026-07-23T12:00:00.000Z') }), TrialDiagnosticStatus.DEMO_WITH_RESIDUAL_TRIAL_DATE],
    ['demo past residual', tenant({ lifecycleType: LifecycleType.DEMO_INTERNAL, trialEndsAt: new Date('2026-07-14T12:00:00.000Z') }), TrialDiagnosticStatus.DEMO_WITH_RESIDUAL_TRIAL_DATE],
    ['invalid date', tenant({ trialEndsAt: new Date('invalid') }), TrialDiagnosticStatus.INVALID_DATE],
  ])('%s has the expected status', (_label, input, status) => {
    expect(resolveTrialDiagnostic(input, NOW).status).toBe(status);
  });

  it.each([
    ['eight days', NOW, '2026-07-23T12:00:00.000Z', 8],
    ['eleven days', NOW, '2026-07-26T12:00:00.000Z', 11],
    ['less than a day', NOW, '2026-07-15T12:00:01.000Z', 1],
    ['leap day', new Date('2028-02-28T12:00:00.000Z'), '2028-02-29T12:00:00.000Z', 1],
    ['month rollover', new Date('2026-07-31T12:00:00.000Z'), '2026-08-01T12:00:00.000Z', 1],
    ['year rollover', new Date('2026-12-31T12:00:00.000Z'), '2027-01-01T12:00:00.000Z', 1],
  ])('calculates %s with timestamp-based ceil', (_label, evaluatedAt, end, daysRemaining) => {
    expect(resolveTrialDiagnostic(tenant({ trialEndsAt: new Date(end) }), evaluatedAt)).toMatchObject({
      status: TrialDiagnosticStatus.ACTIVE,
      daysRemaining,
      evaluatedAt,
    });
  });

  it('returns zero for expired trials and keeps UTC Date values', () => {
    const result = resolveTrialDiagnostic(tenant({ trialEndsAt: NOW }), NOW);
    expect(result).toMatchObject({ isExpired: true, isActive: false, daysRemaining: 0 });
    expect(result.evaluatedAt.toISOString()).toBe('2026-07-15T12:00:00.000Z');
  });
});
