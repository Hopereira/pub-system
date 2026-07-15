import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../entities/tenant.entity';
import {
  Subscription,
  SubscriptionStatus,
} from '../../../modulos/payment/entities/subscription.entity';

export enum TenantEntitlementSource {
  TENANT_FREE = 'TENANT_FREE',
  ACTIVE_SUBSCRIPTION = 'ACTIVE_SUBSCRIPTION',
  LEGACY_ACTIVE_SUBSCRIPTION = 'LEGACY_ACTIVE_SUBSCRIPTION',
  EXPIRED_SUBSCRIPTION = 'EXPIRED_SUBSCRIPTION',
  CANCELLED_BUT_PAID_PERIOD = 'CANCELLED_BUT_PAID_PERIOD',
  CANCELLED_PERIOD_ENDED = 'CANCELLED_PERIOD_ENDED',
  NO_SUBSCRIPTION = 'NO_SUBSCRIPTION',
  NO_SUBSCRIPTION_LEGACY = 'NO_SUBSCRIPTION_LEGACY',
  AMBIGUOUS_SUBSCRIPTION = 'AMBIGUOUS_SUBSCRIPTION',
  INVALID_STATE = 'INVALID_STATE',
  LIFECYCLE_OVERRIDE = 'LIFECYCLE_OVERRIDE',
}

export enum LifecycleOverrideType {
  DEMO_INTERNAL = 'DEMO_INTERNAL',
  TRIAL = 'TRIAL',
  BILLING_DISABLED = 'BILLING_DISABLED',
  MULTIPLE_OVERRIDE_REASONS = 'MULTIPLE_OVERRIDE_REASONS',
  OTHER = 'OTHER',
}

export enum LifecycleOverrideTrialState {
  ACTIVE = 'ACTIVE',
  EXPIRED = 'EXPIRED',
  MISSING_END = 'MISSING_END',
  ENDS_WITHOUT_TRIAL = 'ENDS_WITHOUT_TRIAL',
}

export interface LifecycleOverrideDiagnostic {
  overrideType: LifecycleOverrideType;
  overrideReason: string;
  lifecycle?: LifecycleType | string | null;
  billingEnabled?: boolean | null;
  trialEndsAt?: Date | null;
  trialState?: LifecycleOverrideTrialState | null;
  matchedConditions: LifecycleOverrideType[];
  requiresManualReview?: boolean;
  manualReviewReason?: string | null;
  warnings?: string[];
}

export interface TenantEntitlementResolution {
  tenantId: string;
  declaredPlan: TenantPlano | null;
  recommendedPlan: TenantPlano | null;
  effectivePlanForAuthorization: TenantPlano | null;
  source: TenantEntitlementSource;
  reason: string;
  shouldEnforce: false;
  mode: 'observe';
  isDivergent: boolean;
  subscriptionId?: string;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  lifecycleOverride?: LifecycleOverrideDiagnostic;
}

@Injectable()
export class TenantEntitlementResolverService {
  private readonly logger = new Logger(TenantEntitlementResolverService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
  ) {}

  async resolveForTenant(
    tenantId: string,
    now: Date = new Date(),
  ): Promise<TenantEntitlementResolution> {
    const resolutionNow = new Date(now.getTime());
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['id', 'plano', 'status', 'lifecycleType', 'billingEnabled', 'trialEndsAt'],
    });

    const shouldLoadSubscriptions =
      tenant &&
      this.normalizePlan(tenant.plano) &&
      !this.hasLifecycleOverride(tenant);

    const subscriptions = shouldLoadSubscriptions
      ? await this.subscriptionRepository.find({
          where: { tenantId },
          order: {
            currentPeriodEnd: 'DESC',
            createdAt: 'DESC',
            id: 'DESC',
          },
          take: 10,
        })
      : [];

    return this.resolveFromData(tenantId, tenant, subscriptions, resolutionNow, {
      emitDivergenceLog: true,
    });
  }

  resolveFromData(
    tenantId: string,
    tenant: Tenant | null,
    subscriptions: Subscription[],
    now: Date = new Date(),
    options: { emitDivergenceLog?: boolean } = {},
  ): TenantEntitlementResolution {
    const resolutionNow = new Date(now.getTime());

    if (!tenant) {
      return this.buildResolution({
        tenantId,
        declaredPlan: null,
        recommendedPlan: null,
        source: TenantEntitlementSource.INVALID_STATE,
        reason: 'TENANT_NOT_FOUND',
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    const declaredPlan = this.normalizePlan(tenant.plano);
    if (!declaredPlan) {
      return this.buildResolution({
        tenantId,
        declaredPlan: null,
        recommendedPlan: null,
        source: TenantEntitlementSource.INVALID_STATE,
        reason: 'TENANT_PLAN_INVALID',
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    const lifecycleOverride = this.getLifecycleOverrideDiagnostic(tenant, declaredPlan, resolutionNow);
    if (lifecycleOverride) {
      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: declaredPlan,
        source: TenantEntitlementSource.LIFECYCLE_OVERRIDE,
        reason: 'TENANT_LIFECYCLE_OVERRIDE',
        lifecycleOverride,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    if (this.hasAmbiguousSubscriptions(subscriptions, resolutionNow)) {
      const chosen = subscriptions[0];
      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: declaredPlan,
        source: TenantEntitlementSource.AMBIGUOUS_SUBSCRIPTION,
        reason: 'MULTIPLE_ACTIVE_OR_OVERLAPPING_SUBSCRIPTIONS',
        subscription: chosen,
        forceDivergent: true,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    const subscription = this.chooseRelevantSubscription(subscriptions);
    if (!subscription) {
      const source =
        declaredPlan === TenantPlano.FREE
          ? TenantEntitlementSource.NO_SUBSCRIPTION
          : TenantEntitlementSource.NO_SUBSCRIPTION_LEGACY;
      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: declaredPlan,
        source,
        reason:
          declaredPlan === TenantPlano.FREE
            ? 'FREE_TENANT_WITHOUT_SUBSCRIPTION'
            : 'PAID_TENANT_WITHOUT_SUBSCRIPTION_COMPATIBLE',
        forceDivergent: declaredPlan !== TenantPlano.FREE,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    const subscriptionPlan = this.normalizePlan(subscription.plano);
    if (!subscriptionPlan) {
      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: declaredPlan,
        source: TenantEntitlementSource.INVALID_STATE,
        reason: 'SUBSCRIPTION_PLAN_INVALID',
        subscription,
        forceDivergent: true,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    if (subscription.status === SubscriptionStatus.ACTIVE) {
      if (!subscription.currentPeriodStart || !subscription.currentPeriodEnd) {
        return this.buildResolution({
          tenantId,
          declaredPlan,
          recommendedPlan: declaredPlan,
          source: TenantEntitlementSource.LEGACY_ACTIVE_SUBSCRIPTION,
          reason: 'ACTIVE_SUBSCRIPTION_WITHOUT_RELIABLE_PERIOD',
          subscription,
          emitDivergenceLog: options.emitDivergenceLog,
        });
      }

      if (subscription.currentPeriodEnd > resolutionNow) {
        return this.buildResolution({
          tenantId,
          declaredPlan,
          recommendedPlan: subscriptionPlan,
          source: TenantEntitlementSource.ACTIVE_SUBSCRIPTION,
          reason: 'ACTIVE_SUBSCRIPTION_WITH_VALID_PERIOD',
          subscription,
          emitDivergenceLog: options.emitDivergenceLog,
        });
      }

      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: TenantPlano.FREE,
        source: TenantEntitlementSource.EXPIRED_SUBSCRIPTION,
        reason: 'ACTIVE_SUBSCRIPTION_PERIOD_ENDED',
        subscription,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    if (subscription.status === SubscriptionStatus.EXPIRED) {
      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: TenantPlano.FREE,
        source: TenantEntitlementSource.EXPIRED_SUBSCRIPTION,
        reason: 'SUBSCRIPTION_STATUS_EXPIRED',
        subscription,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    if (subscription.status === SubscriptionStatus.CANCELLED) {
      if (subscription.currentPeriodEnd && subscription.currentPeriodEnd > resolutionNow) {
        return this.buildResolution({
          tenantId,
          declaredPlan,
          recommendedPlan: subscriptionPlan,
          source: TenantEntitlementSource.CANCELLED_BUT_PAID_PERIOD,
          reason: 'CANCELLED_SUBSCRIPTION_WITH_PAID_PERIOD',
          subscription,
          emitDivergenceLog: options.emitDivergenceLog,
        });
      }

      return this.buildResolution({
        tenantId,
        declaredPlan,
        recommendedPlan: TenantPlano.FREE,
        source: TenantEntitlementSource.CANCELLED_PERIOD_ENDED,
        reason: 'CANCELLED_SUBSCRIPTION_PERIOD_ENDED',
        subscription,
        emitDivergenceLog: options.emitDivergenceLog,
      });
    }

    return this.buildResolution({
      tenantId,
      declaredPlan,
      recommendedPlan: declaredPlan,
      source: TenantEntitlementSource.INVALID_STATE,
      reason: 'SUBSCRIPTION_STATUS_NOT_RESOLVABLE',
      subscription,
      forceDivergent: true,
      emitDivergenceLog: options.emitDivergenceLog,
    });
  }

  private normalizePlan(value: unknown): TenantPlano | null {
    return typeof value === 'string' && Object.values(TenantPlano).includes(value as TenantPlano)
      ? (value as TenantPlano)
      : null;
  }

  private hasLifecycleOverride(tenant: Tenant): boolean {
    return this.getLifecycleOverrideDiagnostic(tenant) !== null;
  }

  private getLifecycleOverrideDiagnostic(
    tenant: Tenant,
    declaredPlan?: TenantPlano | null,
    now: Date = new Date(),
  ): LifecycleOverrideDiagnostic | null {
    const matchedConditions: LifecycleOverrideType[] = [];
    const warnings: string[] = [];

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      matchedConditions.push(LifecycleOverrideType.DEMO_INTERNAL);
    }
    if (tenant.status === TenantStatus.TRIAL) {
      matchedConditions.push(LifecycleOverrideType.TRIAL);
    }
    if (tenant.billingEnabled === false) {
      matchedConditions.push(LifecycleOverrideType.BILLING_DISABLED);
    }

    if (matchedConditions.length === 0) return null;

    const trialState = this.getTrialState(tenant, now);
    if (trialState === LifecycleOverrideTrialState.EXPIRED) {
      warnings.push('TRIAL_PERIOD_EXPIRED');
    }
    if (trialState === LifecycleOverrideTrialState.MISSING_END) {
      warnings.push('TRIAL_WITHOUT_END_DATE');
    }
    if (trialState === LifecycleOverrideTrialState.ENDS_WITHOUT_TRIAL) {
      warnings.push('TRIAL_ENDS_AT_WITHOUT_TRIAL_STATUS');
    }
    if (
      tenant.billingEnabled === false &&
      declaredPlan &&
      declaredPlan !== TenantPlano.FREE
    ) {
      warnings.push('PAID_PLAN_WITH_BILLING_DISABLED');
    }

    const overrideType =
      matchedConditions.length > 1
        ? LifecycleOverrideType.MULTIPLE_OVERRIDE_REASONS
        : matchedConditions[0] ?? LifecycleOverrideType.OTHER;

    return {
      overrideType,
      overrideReason:
        overrideType === LifecycleOverrideType.MULTIPLE_OVERRIDE_REASONS
          ? 'MULTIPLE_LIFECYCLE_OVERRIDE_REASONS'
          : `LIFECYCLE_OVERRIDE_${overrideType}`,
      lifecycle: tenant.lifecycleType ?? null,
      billingEnabled:
        typeof tenant.billingEnabled === 'boolean' ? tenant.billingEnabled : null,
      trialEndsAt: tenant.trialEndsAt ?? null,
      trialState,
      matchedConditions,
      requiresManualReview: warnings.length > 0,
      manualReviewReason: warnings.length > 0 ? warnings.join('|') : null,
      warnings,
    };
  }

  private getTrialState(
    tenant: Tenant,
    now: Date,
  ): LifecycleOverrideTrialState | null {
    if (tenant.status === TenantStatus.TRIAL) {
      if (!tenant.trialEndsAt) return LifecycleOverrideTrialState.MISSING_END;
      return tenant.trialEndsAt > now
        ? LifecycleOverrideTrialState.ACTIVE
        : LifecycleOverrideTrialState.EXPIRED;
    }

    if (tenant.trialEndsAt && tenant.trialEndsAt > now) {
      return LifecycleOverrideTrialState.ENDS_WITHOUT_TRIAL;
    }

    return null;
  }

  private chooseRelevantSubscription(subscriptions: Subscription[]): Subscription | null {
    return [...subscriptions].sort((left, right) => {
      const statusDiff = this.statusPriority(left.status) - this.statusPriority(right.status);
      if (statusDiff !== 0) return statusDiff;

      const periodDiff =
        this.dateTime(right.currentPeriodEnd) - this.dateTime(left.currentPeriodEnd);
      if (periodDiff !== 0) return periodDiff;

      const createdDiff = this.dateTime(right.createdAt) - this.dateTime(left.createdAt);
      if (createdDiff !== 0) return createdDiff;

      return String(right.id).localeCompare(String(left.id));
    })[0] ?? null;
  }

  private statusPriority(status: SubscriptionStatus): number {
    switch (status) {
      case SubscriptionStatus.ACTIVE:
        return 0;
      case SubscriptionStatus.CANCELLED:
        return 1;
      case SubscriptionStatus.EXPIRED:
        return 2;
      case SubscriptionStatus.TRIAL:
        return 3;
      case SubscriptionStatus.PENDING:
        return 4;
      default:
        return 5;
    }
  }

  private dateTime(value?: Date | null): number {
    return value instanceof Date ? value.getTime() : 0;
  }

  private hasAmbiguousSubscriptions(subscriptions: Subscription[], now: Date): boolean {
    const potentiallyActive = subscriptions.filter((subscription) => {
      if (subscription.status !== SubscriptionStatus.ACTIVE) return false;
      return !subscription.currentPeriodEnd || subscription.currentPeriodEnd > now;
    });

    if (potentiallyActive.length > 1) return true;

    const boundedActive = subscriptions.filter(
      (subscription) =>
        subscription.status === SubscriptionStatus.ACTIVE &&
        subscription.currentPeriodStart &&
        subscription.currentPeriodEnd &&
        subscription.currentPeriodEnd > now,
    );

    for (let i = 0; i < boundedActive.length; i += 1) {
      for (let j = i + 1; j < boundedActive.length; j += 1) {
        const left = boundedActive[i];
        const right = boundedActive[j];
        if (
          left.currentPeriodStart < right.currentPeriodEnd &&
          right.currentPeriodStart < left.currentPeriodEnd
        ) {
          return true;
        }
      }
    }

    return false;
  }

  private buildResolution(params: {
    tenantId: string;
    declaredPlan: TenantPlano | null;
    recommendedPlan: TenantPlano | null;
    source: TenantEntitlementSource;
    reason: string;
    subscription?: Subscription;
    lifecycleOverride?: LifecycleOverrideDiagnostic;
    forceDivergent?: boolean;
    emitDivergenceLog?: boolean;
  }): TenantEntitlementResolution {
    const isDivergent =
      params.forceDivergent === true || params.declaredPlan !== params.recommendedPlan;
    const resolution: TenantEntitlementResolution = {
      tenantId: params.tenantId,
      declaredPlan: params.declaredPlan,
      recommendedPlan: params.recommendedPlan,
      effectivePlanForAuthorization: params.declaredPlan,
      source: params.source,
      reason: params.reason,
      shouldEnforce: false,
      mode: 'observe',
      isDivergent,
      subscriptionId: params.subscription?.id,
      currentPeriodStart: params.subscription?.currentPeriodStart ?? null,
      currentPeriodEnd: params.subscription?.currentPeriodEnd ?? null,
      lifecycleOverride: params.lifecycleOverride,
    };

    if (isDivergent && params.emitDivergenceLog !== false) {
      this.logger.warn({
        event: 'TENANT_ENTITLEMENT_DIVERGENCE',
        tenantId: resolution.tenantId,
        declaredPlan: resolution.declaredPlan,
        recommendedPlan: resolution.recommendedPlan,
        source: resolution.source,
        subscriptionId: resolution.subscriptionId,
        currentPeriodEnd: resolution.currentPeriodEnd?.toISOString(),
        mode: resolution.mode,
      });
    }

    return resolution;
  }
}
