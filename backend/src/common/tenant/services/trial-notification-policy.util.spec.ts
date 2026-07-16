import { LifecycleType, TenantStatus } from '../entities/tenant.entity';
import { evaluateTrialNotificationPolicy } from './trial-notification-policy.util';

const now = new Date('2026-07-16T12:00:00.000Z');
const input = (days: number | null, overrides: any = {}) => ({ tenantId: 'tenant-1', lifecycleType: LifecycleType.NORMAL, status: TenantStatus.TRIAL, trialEndsAt: days === null ? null : new Date(Date.UTC(2026, 6, 16 + days, 12)), now, ...overrides });
describe('evaluateTrialNotificationPolicy', () => {
  it.each([[7, 'TRIAL_ENDS_IN_7_DAYS'], [3, 'TRIAL_ENDS_IN_3_DAYS'], [1, 'TRIAL_ENDS_IN_1_DAY'], [0, 'TRIAL_EXPIRES_TODAY']])('classifies %i day windows deterministically', (days, type) => expect(evaluateTrialNotificationPolicy(input(days)).notificationType).toBe(type));
  it('blocks demo, missing dates, non-trial and expired trials without mutation', () => {
    expect(evaluateTrialNotificationPolicy(input(3, { lifecycleType: LifecycleType.DEMO_INTERNAL })).reason).toBe('LIFECYCLE_OVERRIDE');
    expect(evaluateTrialNotificationPolicy(input(null)).blockers).toEqual(['MANUAL_REVIEW_REQUIRED']);
    expect(evaluateTrialNotificationPolicy(input(3, { status: TenantStatus.ATIVO })).reason).toBe('NOT_TRIAL');
    expect(evaluateTrialNotificationPolicy(input(-1)).reason).toBe('TRIAL_EXPIRED');
  });
  it('keeps idempotency stable and changes it when the trial date changes', () => {
    expect(evaluateTrialNotificationPolicy(input(3)).idempotencyKey).toBe(evaluateTrialNotificationPolicy(input(3)).idempotencyKey);
    expect(evaluateTrialNotificationPolicy(input(3)).idempotencyKey).not.toBe(evaluateTrialNotificationPolicy(input(7)).idempotencyKey);
  });
});
