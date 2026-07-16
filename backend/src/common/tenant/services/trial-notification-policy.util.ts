import { LifecycleType, TenantStatus } from '../entities/tenant.entity';

export type TrialNotificationType =
  | 'TRIAL_ENDS_IN_7_DAYS'
  | 'TRIAL_ENDS_IN_3_DAYS'
  | 'TRIAL_ENDS_IN_1_DAY'
  | 'TRIAL_EXPIRES_TODAY'
  | 'TRIAL_EXPIRED_TO_FREE';

export interface TrialNotificationPolicyInput {
  tenantId: string;
  lifecycleType: LifecycleType | string;
  status: TenantStatus | string;
  trialEndsAt: Date | null;
  now: Date;
}

export interface TrialNotificationDecision {
  mode: 'observe';
  shouldSend: false;
  notificationType: TrialNotificationType | null;
  scheduledFor: Date | null;
  idempotencyKey: string | null;
  eligible: boolean;
  reason: string;
  blockers: string[];
  evaluatedAt: Date;
}

const DAY_MS = 86_400_000;
const types: Record<number, TrialNotificationType> = {
  7: 'TRIAL_ENDS_IN_7_DAYS', 3: 'TRIAL_ENDS_IN_3_DAYS', 1: 'TRIAL_ENDS_IN_1_DAY', 0: 'TRIAL_EXPIRES_TODAY',
};

/**
 * Observe-only trial notification policy. Calendar boundaries are UTC because
 * Tenant has no reliable timezone field yet; delivery must not duplicate this.
 */
export function evaluateTrialNotificationPolicy(input: TrialNotificationPolicyInput): TrialNotificationDecision {
  const evaluatedAt = new Date(input.now.getTime());
  const blocked = (reason: string, blockers: string[] = []): TrialNotificationDecision => ({ mode: 'observe', shouldSend: false, notificationType: null, scheduledFor: null, idempotencyKey: null, eligible: false, reason, blockers, evaluatedAt });
  if (input.lifecycleType === LifecycleType.DEMO_INTERNAL) return blocked('LIFECYCLE_OVERRIDE');
  if (input.status !== TenantStatus.TRIAL) return blocked('NOT_TRIAL');
  if (!(input.trialEndsAt instanceof Date) || Number.isNaN(input.trialEndsAt.getTime())) return blocked('TRIAL_MISSING_END_DATE', ['MANUAL_REVIEW_REQUIRED']);
  const startOf = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const days = Math.round((startOf(input.trialEndsAt) - startOf(evaluatedAt)) / DAY_MS);
  const notificationType = types[days] ?? null;
  if (!notificationType) return blocked(days < 0 ? 'TRIAL_EXPIRED' : 'OUTSIDE_NOTIFICATION_WINDOW');
  const trialEndsAt = new Date(input.trialEndsAt.getTime());
  return { mode: 'observe', shouldSend: false, notificationType, scheduledFor: new Date(evaluatedAt.getTime()), idempotencyKey: `trial-notification:${input.tenantId}:${notificationType}:${trialEndsAt.toISOString()}`, eligible: true, reason: 'TRIAL_NOTIFICATION_WINDOW', blockers: [], evaluatedAt };
}
