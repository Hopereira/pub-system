import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Tenant, TenantPlano } from '../entities/tenant.entity';
import { Subscription } from '../../../modulos/payment/entities/subscription.entity';
import {
  LifecycleOverrideType,
  TenantEntitlementResolution,
  TenantEntitlementResolverService,
  TenantEntitlementSource,
} from './tenant-entitlement-resolver.service';
import {
  resolveTrialDiagnostic,
  TrialDiagnosticStatus,
} from './trial-diagnostic.util';
import {
  evaluateTrialExpirationPolicy,
  TrialExpirationPolicyResult,
  TrialPolicyDecision,
} from './trial-expiration-policy.util';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export interface EntitlementObservabilityQuery {
  page?: string | number;
  limit?: string | number;
  source?: TenantEntitlementSource;
  isDivergent?: string | boolean;
  declaredPlan?: TenantPlano;
  recommendedPlan?: TenantPlano;
  tenantId?: string;
  overrideType?: LifecycleOverrideType;
  trialStatus?: TrialDiagnosticStatus;
  trialPolicyDecision?: TrialPolicyDecision;
}

export interface EntitlementDiagnosticItem {
  tenantId: string;
  tenantSlug: string;
  tenantNome: string;
  declaredPlan: TenantPlano | null;
  recommendedPlan: TenantPlano | null;
  effectivePlanForAuthorization: TenantPlano | null;
  source: TenantEntitlementSource;
  reason: string;
  isDivergent: boolean;
  shouldEnforce: false;
  mode: 'observe';
  subscriptionId?: string;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  overrideType?: LifecycleOverrideType;
  overrideReason?: string;
  matchedConditions?: LifecycleOverrideType[];
  lifecycle?: string | null;
  billingEnabled?: boolean | null;
  trialEndsAt?: string | null;
  trialState?: string | null;
  requiresManualReview?: boolean;
  manualReviewReason?: string | null;
  warnings?: string[];
  trialDiagnostic: {
    status: TrialDiagnosticStatus;
    trialEndsAt: string | null;
    evaluatedAt: string;
    daysRemaining: number | null;
    isActive: boolean;
    isExpired: boolean;
    requiresReview: boolean;
    reason: string;
  };
  trialPolicy: Omit<TrialExpirationPolicyResult, 'evaluatedAt' | 'currentPeriodEnd'> & {
    evaluatedAt: string;
    currentPeriodEnd: string | null;
  };
}

@Injectable()
export class TenantEntitlementObservabilityService {
  private readonly logger = new Logger(TenantEntitlementObservabilityService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    private readonly resolver: TenantEntitlementResolverService,
  ) {}

  async getSummary(query: EntitlementObservabilityQuery = {}, actor?: { id?: string; email?: string }) {
    const startedAt = Date.now();
    const result = await this.listTenantDiagnostics(query, actor);
    const counts = this.countBySource(result.items);
    const summary = {
      mode: 'observe' as const,
      summaryScope: 'PAGE' as const,
      generatedAt: new Date().toISOString(),
      page: result.page,
      limit: result.limit,
      totalTenantsMatchingBaseFilter: result.total,
      totalAnalyzed: result.totalAnalyzed,
      consistent: result.items.filter((item) => !item.isDivergent).length,
      divergent: result.items.filter((item) => item.isDivergent).length,
      legacy: this.countSources(result.items, [
        TenantEntitlementSource.LEGACY_ACTIVE_SUBSCRIPTION,
        TenantEntitlementSource.NO_SUBSCRIPTION_LEGACY,
      ]),
      expired: this.countSources(result.items, [
        TenantEntitlementSource.EXPIRED_SUBSCRIPTION,
        TenantEntitlementSource.CANCELLED_PERIOD_ENDED,
      ]),
      ambiguous: counts[TenantEntitlementSource.AMBIGUOUS_SUBSCRIPTION] ?? 0,
      invalid: counts[TenantEntitlementSource.INVALID_STATE] ?? 0,
      bySource: counts,
      byOverrideType: this.countByOverrideType(result.items),
      byTrialStatus: this.countByTrialStatus(result.items),
      byTrialPolicyDecision: this.countByTrialPolicyDecision(result.items),
    };

    this.logObservation('summary', summary.totalAnalyzed, summary.divergent, Date.now() - startedAt, actor, query);
    return summary;
  }

  async listTenantDiagnostics(query: EntitlementObservabilityQuery = {}, actor?: { id?: string; email?: string }) {
    const startedAt = Date.now();
    const { page, limit } = this.normalizePagination(query.page, query.limit);
    const where = this.buildTenantWhere(query);

    const [tenants, total] = await this.tenantRepository.findAndCount({
      where,
      select: ['id', 'nome', 'slug', 'plano', 'status', 'lifecycleType', 'billingEnabled', 'trialEndsAt', 'createdAt'],
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const subscriptionsByTenant = await this.loadSubscriptionsByTenant(tenants.map((tenant) => tenant.id));
    const evaluatedAt = new Date();
    const allItems = tenants.map((tenant) =>
      this.toDiagnosticItem(
        tenant,
        this.resolver.resolveFromData(
          tenant.id,
          tenant,
          subscriptionsByTenant.get(tenant.id) ?? [],
          evaluatedAt,
          { emitDivergenceLog: false },
        ),
        evaluatedAt,
        subscriptionsByTenant.get(tenant.id) ?? [],
      ),
    );
    const items = this.applyResolutionFilters(allItems, query);

    this.logObservation('list', allItems.length, items.filter((item) => item.isDivergent).length, Date.now() - startedAt, actor, query);

    return {
      mode: 'observe' as const,
      summaryScope: 'PAGE' as const,
      filterScope: 'PAGE' as const,
      items,
      page,
      limit,
      total,
      totalScope: 'BASE_FILTER' as const,
      totalAnalyzed: allItems.length,
      filteredCount: items.length,
    };
  }

  async getTenantDiagnostic(tenantId: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['id', 'nome', 'slug', 'plano', 'status', 'lifecycleType', 'billingEnabled', 'trialEndsAt', 'createdAt'],
    });

    if (!tenant) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant não encontrado.',
      });
    }

    const subscriptionsByTenant = await this.loadSubscriptionsByTenant([tenantId]);
    const evaluatedAt = new Date();
    return this.toDiagnosticItem(
      tenant,
      this.resolver.resolveFromData(
        tenant.id,
        tenant,
        subscriptionsByTenant.get(tenant.id) ?? [],
        evaluatedAt,
        { emitDivergenceLog: false },
      ),
      evaluatedAt,
      subscriptionsByTenant.get(tenant.id) ?? [],
    );
  }

  private buildTenantWhere(query: EntitlementObservabilityQuery) {
    const where: Record<string, unknown> = {};
    if (query.tenantId) where.id = query.tenantId;
    if (query.declaredPlan) {
      if (!Object.values(TenantPlano).includes(query.declaredPlan)) {
        throw new BadRequestException({
          code: 'INVALID_DECLARED_PLAN_FILTER',
          message: 'Filtro declaredPlan inválido.',
        });
      }
      where.plano = query.declaredPlan;
    }
    return where;
  }

  private normalizePagination(pageInput?: string | number, limitInput?: string | number) {
    const page = Number(pageInput ?? 1);
    const limit = Number(limitInput ?? DEFAULT_LIMIT);

    if (!Number.isInteger(page) || page < 1) {
      throw new BadRequestException({ code: 'INVALID_PAGE', message: 'page deve ser inteiro positivo.' });
    }
    if (!Number.isInteger(limit) || limit < 1) {
      throw new BadRequestException({ code: 'INVALID_LIMIT', message: 'limit deve ser inteiro positivo.' });
    }

    return { page, limit: Math.min(limit, MAX_LIMIT) };
  }

  private async loadSubscriptionsByTenant(tenantIds: string[]) {
    const grouped = new Map<string, Subscription[]>();
    if (tenantIds.length === 0) return grouped;

    const subscriptions = await this.subscriptionRepository.find({
      where: { tenantId: In(tenantIds) },
      order: { tenantId: 'ASC', currentPeriodEnd: 'DESC', createdAt: 'DESC', id: 'DESC' },
    });

    for (const subscription of subscriptions) {
      const list = grouped.get(subscription.tenantId) ?? [];
      list.push(subscription);
      grouped.set(subscription.tenantId, list);
    }

    return grouped;
  }

  private applyResolutionFilters(
    items: EntitlementDiagnosticItem[],
    query: EntitlementObservabilityQuery,
  ) {
    return items.filter((item) => {
      if (query.source && item.source !== query.source) return false;
      const divergent = this.parseBoolean(query.isDivergent);
      if (divergent !== null && item.isDivergent !== divergent) return false;
      if (query.recommendedPlan) {
        if (!Object.values(TenantPlano).includes(query.recommendedPlan)) {
          throw new BadRequestException({
            code: 'INVALID_RECOMMENDED_PLAN_FILTER',
            message: 'Filtro recommendedPlan inválido.',
          });
        }
        if (item.recommendedPlan !== query.recommendedPlan) return false;
      }
      if (query.overrideType) {
        if (!Object.values(LifecycleOverrideType).includes(query.overrideType)) {
          throw new BadRequestException({
            code: 'INVALID_OVERRIDE_TYPE_FILTER',
            message: 'Filtro overrideType inválido.',
          });
        }
        if (item.overrideType !== query.overrideType) return false;
      }
      if (query.trialStatus) {
        if (!Object.values(TrialDiagnosticStatus).includes(query.trialStatus)) {
          throw new BadRequestException({
            code: 'INVALID_TRIAL_STATUS_FILTER',
            message: 'Filtro trialStatus inválido.',
          });
        }
        if (item.trialDiagnostic.status !== query.trialStatus) return false;
      }
      if (query.trialPolicyDecision) {
        if (!Object.values(TrialPolicyDecision).includes(query.trialPolicyDecision)) {
          throw new BadRequestException({
            code: 'INVALID_TRIAL_POLICY_DECISION_FILTER',
            message: 'Filtro trialPolicyDecision inválido.',
          });
        }
        if (item.trialPolicy.decision !== query.trialPolicyDecision) return false;
      }
      return true;
    });
  }

  private parseBoolean(value?: string | boolean): boolean | null {
    if (value === undefined || value === null || value === '') return null;
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    throw new BadRequestException({
      code: 'INVALID_IS_DIVERGENT_FILTER',
      message: 'Filtro isDivergent deve ser true ou false.',
    });
  }

  private toDiagnosticItem(
    tenant: Tenant,
    resolution: TenantEntitlementResolution,
    evaluatedAt: Date,
    subscriptions: Subscription[],
  ): EntitlementDiagnosticItem {
    const trialDiagnostic = resolveTrialDiagnostic(tenant, evaluatedAt);
    const policy = evaluateTrialExpirationPolicy(tenant, subscriptions, evaluatedAt);
    const item: EntitlementDiagnosticItem = {
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      tenantNome: tenant.nome,
      declaredPlan: resolution.declaredPlan,
      recommendedPlan: resolution.recommendedPlan,
      effectivePlanForAuthorization: resolution.effectivePlanForAuthorization,
      source: resolution.source,
      reason: resolution.reason,
      isDivergent: resolution.isDivergent,
      shouldEnforce: resolution.shouldEnforce,
      mode: resolution.mode,
      subscriptionId: resolution.subscriptionId,
      currentPeriodStart: resolution.currentPeriodStart?.toISOString() ?? null,
      currentPeriodEnd: resolution.currentPeriodEnd?.toISOString() ?? null,
      trialDiagnostic: {
        ...trialDiagnostic,
        trialEndsAt: trialDiagnostic.trialEndsAt?.toISOString() ?? null,
        evaluatedAt: trialDiagnostic.evaluatedAt.toISOString(),
      },
      trialPolicy: {
        ...policy,
        evaluatedAt: policy.evaluatedAt.toISOString(),
        currentPeriodEnd: policy.currentPeriodEnd?.toISOString() ?? null,
      },
    };

    if (resolution.lifecycleOverride) {
      item.overrideType = resolution.lifecycleOverride.overrideType;
      item.overrideReason = resolution.lifecycleOverride.overrideReason;
      item.matchedConditions = resolution.lifecycleOverride.matchedConditions;
      item.lifecycle = resolution.lifecycleOverride.lifecycle ?? null;
      item.billingEnabled = resolution.lifecycleOverride.billingEnabled ?? null;
      item.trialEndsAt = resolution.lifecycleOverride.trialEndsAt?.toISOString() ?? null;
      item.trialState = resolution.lifecycleOverride.trialState ?? null;
      item.requiresManualReview = resolution.lifecycleOverride.requiresManualReview ?? false;
      item.manualReviewReason = resolution.lifecycleOverride.manualReviewReason ?? null;
      item.warnings = resolution.lifecycleOverride.warnings ?? [];
    }

    return item;
  }

  private countBySource(items: EntitlementDiagnosticItem[]) {
    return items.reduce<Record<string, number>>((acc, item) => {
      acc[item.source] = (acc[item.source] ?? 0) + 1;
      return acc;
    }, {});
  }

  private countSources(items: EntitlementDiagnosticItem[], sources: TenantEntitlementSource[]) {
    return items.filter((item) => sources.includes(item.source)).length;
  }

  private countByOverrideType(items: EntitlementDiagnosticItem[]) {
    return items.reduce<Record<string, number>>((acc, item) => {
      if (!item.overrideType) return acc;
      acc[item.overrideType] = (acc[item.overrideType] ?? 0) + 1;
      return acc;
    }, {});
  }

  private countByTrialStatus(items: EntitlementDiagnosticItem[]) {
    return items.reduce<Record<string, number>>((acc, item) => {
      acc[item.trialDiagnostic.status] = (acc[item.trialDiagnostic.status] ?? 0) + 1;
      return acc;
    }, {});
  }

  private countByTrialPolicyDecision(items: EntitlementDiagnosticItem[]) {
    return items.reduce<Record<string, number>>((acc, item) => {
      acc[item.trialPolicy.decision] = (acc[item.trialPolicy.decision] ?? 0) + 1;
      return acc;
    }, {});
  }

  private logObservation(
    action: 'summary' | 'list',
    totalAnalyzed: number,
    divergent: number,
    durationMs: number,
    actor: { id?: string; email?: string } | undefined,
    query: EntitlementObservabilityQuery,
  ) {
    this.logger.log({
      event: 'TENANT_ENTITLEMENT_OBSERVABILITY_QUERY',
      action,
      mode: 'observe',
      actorId: actor?.id,
      filters: {
        source: query.source,
        isDivergent: query.isDivergent,
        declaredPlan: query.declaredPlan,
        recommendedPlan: query.recommendedPlan,
        tenantId: query.tenantId,
        overrideType: query.overrideType,
        trialStatus: query.trialStatus,
        trialPolicyDecision: query.trialPolicyDecision,
      },
      totalAnalyzed,
      divergent,
      durationMs,
    });
  }
}
