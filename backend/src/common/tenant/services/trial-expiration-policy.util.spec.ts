import { SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { LifecycleType, TenantPlano, TenantStatus } from '../entities/tenant.entity';
import {
  evaluateTrialExpirationPolicy,
  TrialPolicyDecision,
} from './trial-expiration-policy.util';

const NOW = new Date('2026-07-15T12:00:00.000Z');
const PAST = new Date('2026-07-14T12:00:00.000Z');
const FUTURE = new Date('2026-07-23T12:00:00.000Z');

const tenant = (overrides: Record<string, unknown> = {}) => ({
  id: 'tenant-1',
  status: TenantStatus.TRIAL,
  plano: TenantPlano.PRO,
  lifecycleType: LifecycleType.NORMAL,
  trialEndsAt: PAST,
  ...overrides,
});

const subscription = (overrides: Record<string, unknown> = {}) => ({
  id: 'subscription-1',
  status: SubscriptionStatus.ACTIVE,
  plano: TenantPlano.PRO,
  currentPeriodStart: PAST,
  currentPeriodEnd: FUTURE,
  ...overrides,
});

describe('evaluateTrialExpirationPolicy', () => {
  it.each([
    ['active trial without subscription', tenant({ trialEndsAt: FUTURE }), [], TrialPolicyDecision.KEEP_TRIAL_ACTIVE],
    ['active trial with paid subscription', tenant({ trialEndsAt: FUTURE }), [subscription()], TrialPolicyDecision.KEEP_TRIAL_ACTIVE],
    ['expired trial without subscription', tenant(), [], TrialPolicyDecision.EXPIRE_TO_FREE],
    ['expired trial with expired subscription', tenant(), [subscription({ currentPeriodEnd: PAST })], TrialPolicyDecision.EXPIRE_TO_FREE],
    ['normal tenant without trial', tenant({ status: TenantStatus.ATIVO, trialEndsAt: null }), [], TrialPolicyDecision.NOT_APPLICABLE],
  ])('%s returns %s', (_label, input, subscriptions, decision) => {
    expect(evaluateTrialExpirationPolicy(input as any, subscriptions as any, NOW).decision).toBe(decision);
  });

  it('recommends paid activation only for an expired trial with a complete, current paid period', () => {
    const result = evaluateTrialExpirationPolicy(tenant() as any, [subscription()] as any, NOW);

    expect(result).toMatchObject({
      mode: 'observe',
      shouldEnforce: false,
      decision: TrialPolicyDecision.CONVERT_TO_ACTIVE_PAID,
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: TenantPlano.PRO,
      activeSubscriptionId: 'subscription-1',
      subscriptionPlan: TenantPlano.PRO,
      currentPeriodEnd: FUTURE,
    });
  });

  it('treats equality with now as expired and recommends ACTIVE + FREE without a paid period', () => {
    const result = evaluateTrialExpirationPolicy(tenant({ trialEndsAt: NOW }) as any, [], NOW);

    expect(result).toMatchObject({
      decision: TrialPolicyDecision.EXPIRE_TO_FREE,
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: TenantPlano.FREE,
    });
  });

  it('blocks legacy, ambiguous, invalid and missing-date states for manual review', () => {
    const legacy = evaluateTrialExpirationPolicy(
      tenant() as any,
      [subscription({ currentPeriodStart: null, currentPeriodEnd: null })] as any,
      NOW,
    );
    const multiple = evaluateTrialExpirationPolicy(
      tenant() as any,
      [subscription(), subscription({ id: 'subscription-2', plano: TenantPlano.BASIC })] as any,
      NOW,
    );
    const invalidPlan = evaluateTrialExpirationPolicy(
      tenant() as any,
      [subscription({ plano: 'INVALID' })] as any,
      NOW,
    );
    const missingDate = evaluateTrialExpirationPolicy(tenant({ trialEndsAt: null }) as any, [], NOW);
    const invalidPeriod = evaluateTrialExpirationPolicy(
      tenant() as any,
      [subscription({ currentPeriodStart: new Date('invalid') })] as any,
      NOW,
    );

    for (const result of [legacy, multiple, invalidPlan, missingDate, invalidPeriod]) {
      expect(result).toMatchObject({
        decision: TrialPolicyDecision.REQUIRES_MANUAL_REVIEW,
        requiresManualReview: true,
      });
    }
    expect(legacy.reason).toBe('TRIAL_EXPIRED_WITH_LEGACY_SUBSCRIPTION');
    expect(multiple.reason).toBe('MULTIPLE_RELEVANT_SUBSCRIPTIONS');
  });

  it('uses lifecycle override precedence for DEMO_INTERNAL and flags status/date mismatches', () => {
    const demo = evaluateTrialExpirationPolicy(
      tenant({ lifecycleType: LifecycleType.DEMO_INTERNAL, trialEndsAt: FUTURE }) as any,
      [],
      NOW,
    );
    const mismatch = evaluateTrialExpirationPolicy(
      tenant({ status: TenantStatus.ATIVO, trialEndsAt: FUTURE }) as any,
      [],
      NOW,
    );

    expect(demo).toMatchObject({
      decision: TrialPolicyDecision.KEEP_LIFECYCLE_OVERRIDE,
      recommendedStatus: TenantStatus.ATIVO,
      recommendedPlan: TenantPlano.PRO,
    });
    expect(mismatch).toMatchObject({
      decision: TrialPolicyDecision.REQUIRES_MANUAL_REVIEW,
      reason: 'STATUS_DATE_MISMATCH',
    });
  });

  it('does not mutate tenant, subscriptions, or the supplied evaluation instant', () => {
    const inputTenant = tenant();
    const inputSubscriptions = [subscription()];
    const before = JSON.stringify({ inputTenant, inputSubscriptions, now: NOW.toISOString() });

    const result = evaluateTrialExpirationPolicy(inputTenant as any, inputSubscriptions as any, NOW);

    expect(JSON.stringify({ inputTenant, inputSubscriptions, now: NOW.toISOString() })).toBe(before);
    expect(result.evaluatedAt).not.toBe(NOW);
    expect(result.evaluatedAt.toISOString()).toBe(NOW.toISOString());
  });
});
