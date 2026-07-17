import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import {
  LifecycleNotificationDecisionSnapshot,
  LifecycleNotificationOutboxStatus,
  TenantLifecycleNotificationOutbox,
} from '../entities/tenant-lifecycle-notification-outbox.entity';
import {
  RecipientPolicy,
  TenantLifecycleNotificationDecision,
  TenantLifecycleNotificationDomain,
} from './tenant-lifecycle-notification-policy.util';

export interface OutboxBatchResult {
  candidateCount: number;
  insertedCount: number;
  existingCount: number;
  skippedLegacyCount: number;
  skippedIneligibleCount: number;
  skippedBlockedCount: number;
  skippedMissingIdempotencyCount: number;
  skippedRecipientPolicyCount: number;
  failedCount: number;
}

export interface LifecycleNotificationOutboxPreviewFilters {
  domain?: string;
  type?: string;
  status?: string;
  tenantId?: string;
  sourceEventType?: string;
  createdFrom?: string;
  createdTo?: string;
}

const domains: TenantLifecycleNotificationDomain[] = [
  'TRIAL', 'SUBSCRIPTION', 'PAYMENT', 'TENANT_STATUS', 'DELETION', 'SECURITY_ACCESS',
];
const recipientPolicies: RecipientPolicy[] = [
  'PRIMARY_OWNER', 'ALL_ACTIVE_ADMINS', 'BILLING_CONTACT', 'SECURITY_CONTACT', 'ADMIN_LOOKUP_LEGACY',
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type AcceptedDecision = { decision: TenantLifecycleNotificationDecision; hash: string };

export function shouldRecordDecision(decision: TenantLifecycleNotificationDecision): boolean {
  return decision.eligible
    && decision.blockers.length === 0
    && !decision.communicationExists
    && decision.deliveryMode === 'OBSERVE_ONLY'
    && !!decision.idempotencyKey
    && recipientPolicies.includes(decision.recipientPolicy);
}

@Injectable()
export class TenantLifecycleNotificationOutboxService {
  private readonly logger = new Logger(TenantLifecycleNotificationOutboxService.name);

  constructor(
    @InjectRepository(TenantLifecycleNotificationOutbox)
    private readonly outbox: Repository<TenantLifecycleNotificationOutbox>,
  ) {}

  async recordDecisions(decisions: TenantLifecycleNotificationDecision[]): Promise<OutboxBatchResult> {
    const result: OutboxBatchResult = {
      candidateCount: decisions.length, insertedCount: 0, existingCount: 0,
      skippedLegacyCount: 0, skippedIneligibleCount: 0, skippedBlockedCount: 0,
      skippedMissingIdempotencyCount: 0, skippedRecipientPolicyCount: 0, failedCount: 0,
    };
    const accepted: AcceptedDecision[] = [];

    for (const decision of decisions) {
      const skip = this.skipReason(decision);
      if (skip) {
        result[skip]++;
        continue;
      }
      accepted.push({ decision, hash: hashIdempotencyKey(decision.idempotencyKey!) });
    }

    const unique = [...new Map(accepted.map((item) => [this.uniqueKey(item), item])).values()];
    if (unique.length) {
      try {
        const insert = await this.outbox.createQueryBuilder()
          .insert()
          .into(TenantLifecycleNotificationOutbox)
          .values(unique.map(({ decision, hash }) => this.toRow(decision, hash)))
          .orIgnore()
          .returning(['id', 'domain', 'type', 'idempotency_key_hash'])
          .execute();
        result.insertedCount = insert.raw.length;

        // One batched read verifies that every non-inserted key is an existing durable record.
        const existing = await this.outbox.find({
          select: { domain: true, type: true, idempotencyKeyHash: true },
          where: unique.map(({ decision, hash }) => ({ domain: decision.domain, type: decision.type, idempotencyKeyHash: hash })),
        });
        result.existingCount = existing.length - result.insertedCount;
      } catch {
        result.failedCount = unique.length;
      }
    }

    this.logger.log(JSON.stringify({ event: 'lifecycle_notification_outbox_batch_completed', ...result, byDomain: countBy(unique, (item) => item.decision.domain), byType: countBy(unique, (item) => item.decision.type) }));
    return result;
  }

  async preview(filters: LifecycleNotificationOutboxPreviewFilters = {}) {
    this.validateFilters(filters);
    const query = this.outbox.createQueryBuilder('outbox').orderBy('outbox.createdAt', 'DESC');
    if (filters.domain) query.andWhere('outbox.domain = :domain', { domain: filters.domain });
    if (filters.type) query.andWhere('outbox.type = :type', { type: filters.type });
    if (filters.status) query.andWhere('outbox.status = :status', { status: filters.status });
    if (filters.tenantId) query.andWhere('outbox.tenantIdSnapshot = :tenantId', { tenantId: filters.tenantId });
    if (filters.sourceEventType) query.andWhere('outbox.sourceEventType = :sourceEventType', { sourceEventType: filters.sourceEventType });
    if (filters.createdFrom) query.andWhere('outbox.createdAt >= :createdFrom', { createdFrom: new Date(filters.createdFrom) });
    if (filters.createdTo) query.andWhere('outbox.createdAt <= :createdTo', { createdTo: new Date(filters.createdTo) });
    const rows = await query.getMany();
    const byStatus = countBy(rows, (row) => row.status);
    return {
      summaryScope: 'PAGE' as const,
      summary: {
        total: rows.length,
        byStatus,
        byDomain: countBy(rows, (row) => row.domain),
        byType: countBy(rows, (row) => row.type),
        oldestPendingAt: rows.filter((row) => row.status === LifecycleNotificationOutboxStatus.PENDING_OBSERVE).reduce<Date | null>((oldest, row) => !oldest || row.createdAt < oldest ? row.createdAt : oldest, null),
      },
      items: rows.map((row) => ({
        id: row.id, tenantIdSnapshot: row.tenantIdSnapshot, domain: row.domain, type: row.type,
        status: row.status, sourceEventType: row.sourceEventType, sourceEventId: row.sourceEventId,
        idempotencyKeyHash: row.idempotencyKeyHash, recipientPolicy: row.recipientPolicy,
        scheduledFor: row.scheduledFor, occurredAt: row.occurredAt, createdAt: row.createdAt,
      })),
    };
  }

  private skipReason(decision: TenantLifecycleNotificationDecision): keyof OutboxBatchResult | null {
    if (decision.deliveryMode === 'DIRECT_LEGACY' || decision.communicationExists) return 'skippedLegacyCount';
    if (!decision.eligible) return 'skippedIneligibleCount';
    if (decision.blockers.length) return 'skippedBlockedCount';
    if (!decision.idempotencyKey) return 'skippedMissingIdempotencyCount';
    if (!recipientPolicies.includes(decision.recipientPolicy)) return 'skippedRecipientPolicyCount';
    return null;
  }

  private toRow(decision: TenantLifecycleNotificationDecision, hash: string): Partial<TenantLifecycleNotificationOutbox> {
    return {
      tenantId: decision.tenantId, tenantIdSnapshot: decision.tenantId, tenantSlugSnapshot: null,
      domain: decision.domain, type: decision.type, sourceEventType: decision.sourceEventType,
      sourceEventId: decision.sourceEventId, idempotencyKeyHash: hash,
      status: LifecycleNotificationOutboxStatus.PENDING_OBSERVE, recipientPolicy: decision.recipientPolicy,
      scheduledFor: decision.scheduledFor, occurredAt: decision.occurredAt, lastErrorCode: null,
      decisionSnapshot: snapshotDecision(decision),
    };
  }

  private uniqueKey(item: AcceptedDecision): string {
    return `${item.decision.domain}:${item.decision.type}:${item.hash}`;
  }

  private validateFilters(filters: LifecycleNotificationOutboxPreviewFilters): void {
    if (filters.domain && !domains.includes(filters.domain as TenantLifecycleNotificationDomain)) throw new BadRequestException('domain invalid');
    if (filters.status && filters.status !== LifecycleNotificationOutboxStatus.PENDING_OBSERVE) throw new BadRequestException('status invalid');
    if (filters.tenantId && !uuid.test(filters.tenantId)) throw new BadRequestException('tenantId invalid');
    for (const value of [filters.type, filters.sourceEventType]) if (value && value.length > 100) throw new BadRequestException('filter invalid');
    for (const value of [filters.createdFrom, filters.createdTo]) if (value && Number.isNaN(new Date(value).getTime())) throw new BadRequestException('date invalid');
  }
}

export function hashIdempotencyKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

export function snapshotDecision(decision: TenantLifecycleNotificationDecision): LifecycleNotificationDecisionSnapshot {
  return {
    domain: decision.domain, type: decision.type, reason: decision.reason, blockerCodes: [...decision.blockers],
    sourceEventType: decision.sourceEventType, sourceEventId: decision.sourceEventId,
    scheduledFor: decision.scheduledFor?.toISOString() ?? null, occurredAt: decision.occurredAt?.toISOString() ?? null,
    recipientPolicy: decision.recipientPolicy, deliveryMode: decision.deliveryMode,
    communicationExists: decision.communicationExists, timelineBacked: decision.timelineBacked,
    evaluatedAt: decision.evaluatedAt.toISOString(),
  };
}

function countBy<T>(items: T[], getKey: (item: T) => string): Record<string, number> {
  return items.reduce<Record<string, number>>((counts, item) => ({ ...counts, [getKey(item)]: (counts[getKey(item)] ?? 0) + 1 }), {});
}
