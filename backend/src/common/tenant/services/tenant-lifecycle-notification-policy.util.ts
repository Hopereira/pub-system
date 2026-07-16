import { evaluateTrialNotificationPolicy, TrialNotificationPolicyInput } from './trial-notification-policy.util';

export type TenantLifecycleNotificationDomain = 'TRIAL' | 'SUBSCRIPTION' | 'PAYMENT' | 'TENANT_STATUS' | 'DELETION' | 'SECURITY_ACCESS';
export type RecipientPolicy = 'PRIMARY_OWNER' | 'ALL_ACTIVE_ADMINS' | 'BILLING_CONTACT' | 'SECURITY_CONTACT' | 'RECIPIENT_POLICY_NOT_DEFINED' | 'ADMIN_LOOKUP_LEGACY';
export type DeliveryMode = 'NONE' | 'DIRECT_LEGACY' | 'OBSERVE_ONLY' | 'FUTURE_OUTBOX';
export interface TenantLifecycleNotificationInput { tenantId: string; domain: TenantLifecycleNotificationDomain; type: string; sourceEventType?: string | null; sourceEventId?: string | null; occurredAt?: Date | null; scheduledFor?: Date | null; trial?: TrialNotificationPolicyInput; }
export interface TenantLifecycleNotificationDecision { mode: 'observe'; shouldSend: false; tenantId: string; domain: TenantLifecycleNotificationDomain; type: string; eligible: boolean; reason: string; blockers: string[]; sourceEventType: string | null; sourceEventId: string | null; occurredAt: Date | null; scheduledFor: Date | null; recipientPolicy: RecipientPolicy; idempotencyKey: string | null; communicationExists: boolean; deliveryMode: DeliveryMode; idempotencyPersisted: false; timelineBacked: boolean; recipientResolved: false; evaluatedAt: Date; }

const legacy = new Set(['TENANT_SUSPENDED', 'TENANT_DEACTIVATED', 'TENANT_SCHEDULED_DELETION', 'WELCOME_EMAIL', 'PASSWORD_RESET']);
export function evaluateTenantLifecycleNotification(input: TenantLifecycleNotificationInput, now: Date): TenantLifecycleNotificationDecision {
  if (input.domain === 'TRIAL' && input.trial) {
    const trial = evaluateTrialNotificationPolicy(input.trial);
    return base(input, now, { type: trial.notificationType ?? input.type, eligible: trial.eligible, reason: trial.reason, blockers: trial.blockers, scheduledFor: trial.scheduledFor, idempotencyKey: trial.idempotencyKey, deliveryMode: trial.eligible ? 'OBSERVE_ONLY' : 'NONE' });
  }
  const isLegacy = legacy.has(input.type);
  const eventBacked = input.sourceEventType === 'paid_subscription_activated' || input.sourceEventType === 'trial_expired_to_free' || input.sourceEventType?.startsWith('tenant_');
  const hardDelete = input.type === 'TENANT_HARD_DELETE_COMPLETED' || input.type === 'TENANT_PRE_HARD_DELETE';
  const requiredEvent = input.type === 'TRIAL_EXPIRED_TO_FREE' ? 'trial_expired_to_free' : input.type === 'TRIAL_CONVERTED_TO_PAID' ? 'paid_subscription_activated' : null;
  const blockers = requiredEvent && input.sourceEventType !== requiredEvent ? ['SOURCE_EVENT_REQUIRED'] : hardDelete ? ['RECIPIENT_SNAPSHOT_REQUIRED'] : [];
  const key = input.sourceEventId ? `${input.domain.toLowerCase()}:${input.tenantId}:${input.sourceEventId}:${input.type}` : input.scheduledFor ? `deletion:${input.tenantId}:${input.scheduledFor.toISOString()}:${input.type}` : null;
  return base(input, now, { eligible: !blockers.length, reason: blockers.length ? blockers[0] : isLegacy ? 'EXISTING_DIRECT_COMMUNICATION' : 'COMMUNICATION_GAP', blockers, idempotencyKey: key, deliveryMode: isLegacy ? 'DIRECT_LEGACY' : 'FUTURE_OUTBOX', communicationExists: isLegacy, timelineBacked: eventBacked });
}
function base(input: TenantLifecycleNotificationInput, now: Date, overrides: Partial<TenantLifecycleNotificationDecision>): TenantLifecycleNotificationDecision { return { mode: 'observe', shouldSend: false, tenantId: input.tenantId, domain: input.domain, type: input.type, eligible: false, reason: 'COMMUNICATION_GAP', blockers: [], sourceEventType: input.sourceEventType ?? null, sourceEventId: input.sourceEventId ?? null, occurredAt: input.occurredAt ? new Date(input.occurredAt) : null, scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null, recipientPolicy: legacy.has(input.type) ? 'ADMIN_LOOKUP_LEGACY' : 'RECIPIENT_POLICY_NOT_DEFINED', idempotencyKey: null, communicationExists: false, deliveryMode: 'FUTURE_OUTBOX', idempotencyPersisted: false, timelineBacked: false, recipientResolved: false, evaluatedAt: new Date(now), ...overrides }; }
