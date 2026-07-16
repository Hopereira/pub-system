import { Subscription, SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../entities/tenant.entity';

export enum TrialPolicyDecision {
  KEEP_TRIAL_ACTIVE = 'KEEP_TRIAL_ACTIVE',
  CONVERT_TO_ACTIVE_PAID = 'CONVERT_TO_ACTIVE_PAID',
  EXPIRE_TO_FREE = 'EXPIRE_TO_FREE',
  KEEP_LIFECYCLE_OVERRIDE = 'KEEP_LIFECYCLE_OVERRIDE',
  REQUIRES_MANUAL_REVIEW = 'REQUIRES_MANUAL_REVIEW',
  NOT_APPLICABLE = 'NOT_APPLICABLE',
}

const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());

export type TrialExpirationPolicyResult = {
  mode: 'observe';
  shouldEnforce: false;
  tenantId: string;
  currentStatus: TenantStatus;
  currentPlan: TenantPlano;
  decision: TrialPolicyDecision;
  reason: string;
  recommendedStatus: TenantStatus | null;
  recommendedPlan: TenantPlano | null;
  activeSubscriptionId: string | null;
  subscriptionPlan: TenantPlano | null;
  currentPeriodEnd: Date | null;
  requiresManualReview: boolean;
  blockers: string[];
  evaluatedAt: Date;
};

const result = (
  tenant: Tenant,
  now: Date,
  decision: TrialPolicyDecision,
  reason: string,
  overrides: Partial<TrialExpirationPolicyResult> = {},
): TrialExpirationPolicyResult => ({
  mode: 'observe',
  shouldEnforce: false,
  tenantId: tenant.id,
  currentStatus: tenant.status,
  currentPlan: tenant.plano,
  decision,
  reason,
  recommendedStatus: null,
  recommendedPlan: null,
  activeSubscriptionId: null,
  subscriptionPlan: null,
  currentPeriodEnd: null,
  requiresManualReview: false,
  blockers: [],
  evaluatedAt: new Date(now.getTime()),
  ...overrides,
});

export function evaluateTrialExpirationPolicy(
  tenant: Tenant,
  subscriptions: Subscription[],
  now: Date,
): TrialExpirationPolicyResult {
  const evaluatedAt = new Date(now.getTime());
  if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.KEEP_LIFECYCLE_OVERRIDE, 'DEMO_INTERNAL', {
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: tenant.plano,
    });
  }
  if (tenant.status !== TenantStatus.TRIAL) {
    return tenant.trialEndsAt
      ? result(tenant, evaluatedAt, TrialPolicyDecision.REQUIRES_MANUAL_REVIEW, 'STATUS_DATE_MISMATCH', {
          requiresManualReview: true,
          blockers: ['STATUS_DATE_MISMATCH'],
        })
      : result(tenant, evaluatedAt, TrialPolicyDecision.NOT_APPLICABLE, 'NOT_TRIAL');
  }
  if (!(tenant.trialEndsAt instanceof Date) || Number.isNaN(tenant.trialEndsAt.getTime())) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.REQUIRES_MANUAL_REVIEW, 'TRIAL_MISSING_END_DATE', {
      requiresManualReview: true,
      blockers: ['TRIAL_MISSING_END_DATE'],
    });
  }
  if (tenant.trialEndsAt > evaluatedAt) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.KEEP_TRIAL_ACTIVE, 'TRIAL_END_DATE_IN_FUTURE', {
      recommendedStatus: TenantStatus.TRIAL,
      recommendedPlan: tenant.plano,
    });
  }

  const potentiallyActive = subscriptions.filter((subscription) => {
    if (subscription.status !== SubscriptionStatus.ACTIVE) return false;
    return (
      !subscription.currentPeriodEnd ||
      !isValidDate(subscription.currentPeriodEnd) ||
      subscription.currentPeriodEnd > evaluatedAt
    );
  });
  if (potentiallyActive.length > 1) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.REQUIRES_MANUAL_REVIEW, 'MULTIPLE_RELEVANT_SUBSCRIPTIONS', {
      requiresManualReview: true,
      blockers: ['MULTIPLE_RELEVANT_SUBSCRIPTIONS'],
    });
  }
  const subscription = potentiallyActive[0];
  if (!subscription) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.EXPIRE_TO_FREE, 'TRIAL_EXPIRED_WITHOUT_PAID_SUBSCRIPTION', {
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: TenantPlano.FREE,
    });
  }
  const plan = Object.values(TenantPlano).includes(subscription.plano) ? subscription.plano : null;
  if (!plan) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.REQUIRES_MANUAL_REVIEW, 'INVALID_SUBSCRIPTION_PLAN', {
      requiresManualReview: true,
      blockers: ['INVALID_SUBSCRIPTION_PLAN'],
      activeSubscriptionId: subscription.id,
    });
  }
  if (
    !isValidDate(subscription.currentPeriodStart) ||
    !isValidDate(subscription.currentPeriodEnd)
  ) {
    return result(tenant, evaluatedAt, TrialPolicyDecision.REQUIRES_MANUAL_REVIEW, 'TRIAL_EXPIRED_WITH_LEGACY_SUBSCRIPTION', {
      requiresManualReview: true,
      blockers: ['ACTIVE_SUBSCRIPTION_WITHOUT_RELIABLE_PERIOD'],
      activeSubscriptionId: subscription.id,
      subscriptionPlan: plan,
    });
  }
  return result(
    tenant,
    evaluatedAt,
    TrialPolicyDecision.CONVERT_TO_ACTIVE_PAID,
    'TRIAL_EXPIRED_WITH_ACTIVE_PAID_SUBSCRIPTION',
    {
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: plan,
      activeSubscriptionId: subscription.id,
      subscriptionPlan: plan,
      currentPeriodEnd: new Date(subscription.currentPeriodEnd.getTime()),
    },
  );
}
