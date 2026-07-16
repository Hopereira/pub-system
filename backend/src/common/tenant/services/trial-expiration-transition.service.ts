import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { IsDefined, IsIn, IsInt, Min } from 'class-validator';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Tenant, LifecycleType, TenantPlano, TenantStatus } from '../entities/tenant.entity';
import { Plan } from '../../../modulos/plan/entities/plan.entity';
import { Subscription } from '../../../modulos/payment/entities/subscription.entity';
import { TenantTimelineEvent } from '../../../modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { FeatureGuard } from '../guards/feature.guard';
import { applyTenantStatusTransition } from './tenant-status-transition.util';
import { evaluateTrialExpirationPolicy, TrialPolicyDecision } from './trial-expiration-policy.util';

export const TRIAL_EXPIRATION_TRANSITION_CONFIRMATION = 'EXPIRE_TRIALS_TO_ACTIVE_FREE';
export class ExecuteTrialExpirationTransitionDto {
  @IsDefined()
  @IsIn([TRIAL_EXPIRATION_TRANSITION_CONFIRMATION])
  confirmation: string;

  @IsDefined()
  @IsInt()
  @Min(0)
  expectedCandidateCount: number;
}

export interface InternalTrialExpirationTransitionInput {
  tenantId: string;
  source: 'TRIAL_LIFECYCLE_JOB';
  now?: Date;
}

@Injectable()
export class TrialExpirationTransitionService {
  constructor(@InjectRepository(Tenant) private readonly tenants: Repository<Tenant>, @InjectDataSource() private readonly dataSource: DataSource) {}

  async preview() {
    const now = new Date(); const freePlan = await this.freePlan(this.dataSource.manager);
    const tenants = await this.tenants.find({ where: { lifecycleType: LifecycleType.NORMAL, status: TenantStatus.TRIAL }, order: { id: 'ASC' } });
    const subscriptions = await this.subscriptions(this.dataSource.manager, tenants.map((t) => t.id));
    const evaluated = tenants.map((tenant) => ({ tenant, policy: evaluateTrialExpirationPolicy(tenant, subscriptions.get(tenant.id) ?? [], now) }));
    const candidates = freePlan ? evaluated.filter(({ policy }) => policy.decision === TrialPolicyDecision.EXPIRE_TO_FREE && !policy.requiresManualReview) : [];
    return { mode: 'dry-run' as const, shouldEnforce: false, generatedAt: now, candidateCount: candidates.length, manualReviewCount: freePlan ? evaluated.filter(({ policy }) => policy.requiresManualReview).length : evaluated.length, freePlan: freePlan ? { id: freePlan.id, code: freePlan.code, isActive: freePlan.isActive } : null, blockers: freePlan ? [] : ['FREE_PLAN_NOT_AVAILABLE'], candidates: candidates.map(({ tenant, policy }) => ({ tenantId: tenant.id, tenantSlug: tenant.slug, currentStatus: tenant.status, currentPlan: tenant.plano, trialEndsAt: tenant.trialEndsAt, trialPolicyDecision: policy.decision, recommendedStatus: policy.recommendedStatus, recommendedPlan: policy.recommendedPlan })) };
  }

  async execute(dto: ExecuteTrialExpirationTransitionDto, actor: { id?: string }) {
    if (dto?.confirmation !== TRIAL_EXPIRATION_TRANSITION_CONFIRMATION) throw new BadRequestException({ code: 'TRIAL_EXPIRATION_TRANSITION_CONFIRMATION_INVALID' });
    if (!Number.isInteger(dto.expectedCandidateCount) || dto.expectedCandidateCount < 0) throw new BadRequestException({ code: 'TRIAL_EXPIRATION_TRANSITION_EXPECTED_COUNT_INVALID' });
    const updated = await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['trial-expiration-controlled-free-transition']);
      const now = new Date(); const freePlan = await this.freePlan(manager);
      if (!freePlan) throw new ConflictException({ code: 'FREE_PLAN_NOT_AVAILABLE' });
      const tenants = await manager.getRepository(Tenant).createQueryBuilder('tenant').setLock('pessimistic_write').where('tenant.lifecycleType = :lifecycleType', { lifecycleType: LifecycleType.NORMAL }).andWhere('tenant.status = :status', { status: TenantStatus.TRIAL }).andWhere('tenant.trialEndsAt IS NOT NULL').andWhere('tenant.trialEndsAt <= :now', { now }).getMany();
      const subscriptions = await this.subscriptions(manager, tenants.map((t) => t.id));
      const candidates = tenants.filter((tenant) => { const p = evaluateTrialExpirationPolicy(tenant, subscriptions.get(tenant.id) ?? [], now); return p.decision === TrialPolicyDecision.EXPIRE_TO_FREE && !p.requiresManualReview; });
      if (candidates.length !== dto.expectedCandidateCount) throw new ConflictException({ code: 'TRIAL_EXPIRATION_TRANSITION_CANDIDATE_COUNT_MISMATCH', expectedCandidateCount: dto.expectedCandidateCount, currentCandidateCount: candidates.length });
      if (!candidates.length) return [] as string[];
      for (const tenant of candidates) {
        await this.persistExpiredTrialTransition(manager, tenant, freePlan, now, 'SUPER_ADMIN_CONTROLLED_TRANSITION', actor.id);
      }
      return candidates.map((t) => t.id);
    });
    updated.forEach((id) => FeatureGuard.invalidateCache(id));
    return { mode: 'executed' as const, shouldEnforce: false, expectedCandidateCount: dto.expectedCandidateCount, updatedCount: updated.length, alreadyClean: updated.length === 0, operationId: null, executedAt: new Date() };
  }

  /** Fails before a batch starts when the mandatory FREE plan is unavailable. */
  async assertFreePlanAvailable(): Promise<void> {
    if (!await this.freePlan(this.dataSource.manager)) {
      throw new ConflictException({ code: 'FREE_PLAN_NOT_AVAILABLE' });
    }
  }

  /** Internal-only entry point for the lifecycle job; no HTTP confirmation is involved. */
  async expireEligibleTrialToFreeInternally(input: InternalTrialExpirationTransitionInput): Promise<{ updated: boolean; reason?: string }> {
    const updated = await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['trial-expiration-controlled-free-transition']);
      const now = input.now ? new Date(input.now.getTime()) : new Date();
      const freePlan = await this.freePlan(manager);
      if (!freePlan) throw new ConflictException({ code: 'FREE_PLAN_NOT_AVAILABLE' });
      const tenant = await manager.getRepository(Tenant).createQueryBuilder('tenant').setLock('pessimistic_write').where('tenant.id = :tenantId', { tenantId: input.tenantId }).getOne();
      if (!tenant) return false;
      const subscriptions = await this.subscriptions(manager, [tenant.id]);
      const policy = evaluateTrialExpirationPolicy(tenant, subscriptions.get(tenant.id) ?? [], now);
      if (policy.decision !== TrialPolicyDecision.EXPIRE_TO_FREE || policy.requiresManualReview) return false;
      await this.persistExpiredTrialTransition(manager, tenant, freePlan, now, input.source);
      return true;
    });
    if (updated) FeatureGuard.invalidateCache(input.tenantId);
    return updated ? { updated: true } : { updated: false, reason: 'NO_LONGER_ELIGIBLE' };
  }

  private async persistExpiredTrialTransition(
    manager: EntityManager,
    tenant: Tenant,
    freePlan: Plan,
    now: Date,
    source: 'SUPER_ADMIN_CONTROLLED_TRANSITION' | 'TRIAL_LIFECYCLE_JOB',
    actorId?: string,
  ): Promise<void> {
    const operationId = randomUUID();
    const previousPlanCode = tenant.plano;
    const previousTrialEndsAt = tenant.trialEndsAt;
    const transition = applyTenantStatusTransition(tenant, TenantStatus.ATIVO);
    tenant.plano = TenantPlano.FREE;
    await manager.getRepository(Tenant).save(tenant);
    const timeline = manager.getRepository(TenantTimelineEvent);
    await timeline.save(timeline.create({
      tenantId: tenant.id,
      type: 'trial_expired_to_free',
      severity: 'info',
      title: 'Trial vencido convertido para plano FREE',
      actorType: source === 'TRIAL_LIFECYCLE_JOB' ? 'system' : 'super_admin',
      actorId: actorId ?? null,
      source,
      sourceId: operationId,
      metadata: {
        operationId, tenantId: tenant.id, source,
        previousStatus: transition.previousStatus, newStatus: TenantStatus.ATIVO,
        previousPlanCode, newPlanId: freePlan.id, newPlanCode: freePlan.code,
        previousTrialEndsAt: previousTrialEndsAt?.toISOString() ?? null,
        newTrialEndsAt: null, evaluatedAt: now.toISOString(), executedAt: now.toISOString(),
        actorId: actorId ?? null,
      },
    }));
  }

  private async freePlan(manager: EntityManager) { return manager.getRepository(Plan).findOne({ where: { code: TenantPlano.FREE, isActive: true } }); }
  private async subscriptions(manager: EntityManager, ids: string[]) { const rows = ids.length ? await manager.getRepository(Subscription).find({ where: { tenantId: In(ids) } }) : []; return rows.reduce((map, row) => { const list = map.get(row.tenantId) ?? []; list.push(row); map.set(row.tenantId, list); return map; }, new Map<string, Subscription[]>()); }
}
