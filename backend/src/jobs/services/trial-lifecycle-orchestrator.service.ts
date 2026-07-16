import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThan, Repository } from 'typeorm';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { Subscription } from '../../modulos/payment/entities/subscription.entity';
import {
  TrialExpirationTransitionService,
} from '../../common/tenant/services/trial-expiration-transition.service';
import {
  evaluateTrialExpirationPolicy,
  TrialPolicyDecision,
} from '../../common/tenant/services/trial-expiration-policy.util';

const ORCHESTRATOR_LOCK_KEY = 'trial-lifecycle-orchestrator';
const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 500;

export interface TrialLifecycleOrchestrationResult {
  mode: 'observe' | 'enforce';
  shouldEnforce: boolean;
  evaluatedAt: Date;
  scannedCount: number;
  byDecision: Record<TrialPolicyDecision, number>;
  convertedToPaidCount: number;
  paidReconciliationRequiredCount: number;
  expiredToFreeCount: number;
  manualReviewCount: number;
  skippedCount: number;
  failedCount: number;
  errors: Array<{ tenantId: string; decision: TrialPolicyDecision; code: string }>;
  skippedReason?: 'LOCK_NOT_ACQUIRED';
}

@Injectable()
export class TrialLifecycleOrchestratorService {
  private readonly logger = new Logger(TrialLifecycleOrchestratorService.name);

  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(Subscription) private readonly subscriptions: Repository<Subscription>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly expirationTransition: TrialExpirationTransitionService,
  ) {}

  async orchestrate(): Promise<TrialLifecycleOrchestrationResult> {
    const evaluatedAt = new Date();
    const mode = this.isAutomationEnabled() ? 'enforce' : 'observe';
    const batchSize = this.batchSize();
    const result = this.emptyResult(mode, evaluatedAt);
    const startedAt = Date.now();
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    let lockAcquired = false;

    try {
      const [lock] = await runner.query(
        'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked',
        [ORCHESTRATOR_LOCK_KEY],
      );
      lockAcquired = lock?.locked === true || lock?.locked === 't';
      if (!lockAcquired) {
        result.skippedReason = 'LOCK_NOT_ACQUIRED';
        result.skippedCount = 1;
        this.logger.log({ event: 'trial_lifecycle_orchestration_skipped', reason: 'LOCK_NOT_ACQUIRED' });
        return result;
      }

      this.logger.log({ event: 'trial_lifecycle_orchestration_started', mode, batchSize, evaluatedAt: evaluatedAt.toISOString() });
      // This is structural configuration, not a tenant-specific failure. Do it
      // before reading candidates so an invalid catalog cannot yield a partial batch.
      if (mode === 'enforce') await this.expirationTransition.assertFreePlanAvailable();
      let lastTenantId: string | undefined;
      while (true) {
        const tenants = await this.tenants.find({
          where: lastTenantId ? { id: MoreThan(lastTenantId) } : {},
          order: { id: 'ASC' },
          take: batchSize,
        });
        if (!tenants.length) break;
        lastTenantId = tenants[tenants.length - 1].id;
        const subscriptions = await this.subscriptions.find({ where: { tenantId: In(tenants.map((tenant) => tenant.id)) } });
        const grouped = subscriptions.reduce((map, subscription) => {
          const current = map.get(subscription.tenantId) ?? [];
          current.push(subscription);
          map.set(subscription.tenantId, current);
          return map;
        }, new Map<string, Subscription[]>());

        for (const tenant of tenants) {
          const policy = evaluateTrialExpirationPolicy(tenant, grouped.get(tenant.id) ?? [], evaluatedAt);
          result.scannedCount++;
          result.byDecision[policy.decision]++;
          if (policy.requiresManualReview) result.manualReviewCount++;
          if (mode === 'observe') continue;
          await this.applyDecision(result, tenant.id, policy.decision, evaluatedAt);
        }
      }

      this.logger.log({
        event: 'trial_lifecycle_orchestration_completed', mode,
        durationMs: Date.now() - startedAt, scannedCount: result.scannedCount,
        byDecision: result.byDecision, convertedToPaidCount: result.convertedToPaidCount,
        expiredToFreeCount: result.expiredToFreeCount, manualReviewCount: result.manualReviewCount,
        failedCount: result.failedCount,
      });
      return result;
    } finally {
      if (lockAcquired) {
        await runner.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [ORCHESTRATOR_LOCK_KEY]);
      }
      await runner.release();
    }
  }

  private async applyDecision(
    result: TrialLifecycleOrchestrationResult,
    tenantId: string,
    decision: TrialPolicyDecision,
    evaluatedAt: Date,
  ): Promise<void> {
    switch (decision) {
      case TrialPolicyDecision.EXPIRE_TO_FREE:
        try {
          const transition = await this.expirationTransition.expireEligibleTrialToFreeInternally({
            tenantId, source: 'TRIAL_LIFECYCLE_JOB', now: evaluatedAt,
          });
          if (transition.updated) result.expiredToFreeCount++;
          else result.skippedCount++;
        } catch (error) {
          const code = this.errorCode(error);
          result.failedCount++;
          result.errors.push({ tenantId, decision, code });
          this.logger.warn({ event: 'trial_lifecycle_tenant_failed', tenantId, decision, errorCode: code });
        }
        return;
      case TrialPolicyDecision.CONVERT_TO_ACTIVE_PAID:
        // Paid conversion is authoritative in the payment webhook. The job never
        // fabricates a webhook or mutates PaymentTransaction for reconciliation.
        result.manualReviewCount++;
        result.paidReconciliationRequiredCount++;
        result.errors.push({ tenantId, decision, code: 'PAID_RECONCILIATION_REQUIRED' });
        this.logger.warn({ event: 'trial_lifecycle_paid_reconciliation_required', tenantId });
        return;
      case TrialPolicyDecision.KEEP_TRIAL_ACTIVE:
      case TrialPolicyDecision.REQUIRES_MANUAL_REVIEW:
      case TrialPolicyDecision.KEEP_LIFECYCLE_OVERRIDE:
      case TrialPolicyDecision.NOT_APPLICABLE:
        result.skippedCount++;
        return;
      default:
        result.failedCount++;
        result.errors.push({ tenantId, decision, code: 'UNKNOWN_POLICY_DECISION' });
    }
  }

  private isAutomationEnabled(): boolean {
    return process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED === 'true';
  }

  private batchSize(): number {
    const raw = process.env.TRIAL_LIFECYCLE_BATCH_SIZE;
    const value = Number(raw);
    if (!raw) return DEFAULT_BATCH_SIZE;
    if (Number.isInteger(value) && value >= 1 && value <= MAX_BATCH_SIZE) return value;
    this.logger.warn({ event: 'trial_lifecycle_batch_size_invalid', value: raw, fallback: DEFAULT_BATCH_SIZE });
    return DEFAULT_BATCH_SIZE;
  }

  private emptyResult(mode: 'observe' | 'enforce', evaluatedAt: Date): TrialLifecycleOrchestrationResult {
    const byDecision = Object.values(TrialPolicyDecision).reduce((counts, decision) => {
      counts[decision] = 0;
      return counts;
    }, {} as Record<TrialPolicyDecision, number>);
    return { mode, shouldEnforce: mode === 'enforce', evaluatedAt, scannedCount: 0, byDecision, convertedToPaidCount: 0, paidReconciliationRequiredCount: 0, expiredToFreeCount: 0, manualReviewCount: 0, skippedCount: 0, failedCount: 0, errors: [] };
  }

  private errorCode(error: unknown): string {
    const response = (error as { response?: { code?: string } })?.response;
    return response?.code ?? (error instanceof Error ? error.name : 'UNKNOWN_ERROR');
  }
}
