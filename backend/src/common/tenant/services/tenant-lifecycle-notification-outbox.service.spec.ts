import { Repository } from 'typeorm';
import { TenantLifecycleNotificationOutbox } from '../entities/tenant-lifecycle-notification-outbox.entity';
import { TenantLifecycleNotificationDecision } from './tenant-lifecycle-notification-policy.util';
import {
  hashIdempotencyKey,
  shouldRecordDecision,
  snapshotDecision,
  TenantLifecycleNotificationOutboxService,
} from './tenant-lifecycle-notification-outbox.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';

function decision(overrides: Partial<TenantLifecycleNotificationDecision> = {}): TenantLifecycleNotificationDecision {
  return {
    mode: 'observe', shouldSend: false, tenantId: TENANT_ID, domain: 'TRIAL', type: 'TRIAL_ENDS_IN_3_DAYS',
    eligible: true, reason: 'TRIAL_NOTIFICATION_WINDOW', blockers: [], sourceEventType: null, sourceEventId: null,
    occurredAt: null, scheduledFor: new Date('2026-07-17T12:00:00.000Z'), recipientPolicy: 'PRIMARY_OWNER',
    idempotencyKey: 'trial-notification:tenant:TRIAL_ENDS_IN_3_DAYS:2026-07-20T00:00:00.000Z',
    communicationExists: false, deliveryMode: 'OBSERVE_ONLY', idempotencyPersisted: false,
    timelineBacked: false, recipientResolved: false, evaluatedAt: new Date('2026-07-17T12:00:00.000Z'),
    ...overrides,
  };
}

function repository(inserted = 1) {
  const execute = jest.fn().mockResolvedValue({ raw: Array.from({ length: inserted }, (_, index) => ({ id: `${index}` })) });
  const insert = jest.fn().mockReturnValue({ into: jest.fn().mockReturnValue({ values: jest.fn().mockReturnValue({ orIgnore: jest.fn().mockReturnValue({ returning: jest.fn().mockReturnValue({ execute }) }) }) }) });
  const repo = { createQueryBuilder: jest.fn().mockReturnValue({ insert }), find: jest.fn().mockResolvedValue(Array.from({ length: 1 }, () => ({ domain: 'TRIAL', type: 'TRIAL_ENDS_IN_3_DAYS', idempotencyKeyHash: 'a' }))) };
  return { repo: repo as unknown as Repository<TenantLifecycleNotificationOutbox>, execute };
}

describe('TenantLifecycleNotificationOutboxService', () => {
  it('hashes keys deterministically without retaining the key itself', () => {
    const hash = hashIdempotencyKey(decision().idempotencyKey!);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(hashIdempotencyKey(decision().idempotencyKey!));
    expect(hash).not.toContain('trial-notification');
  });

  it.each([
    [decision({ deliveryMode: 'DIRECT_LEGACY', communicationExists: true }), false],
    [decision({ eligible: false }), false],
    [decision({ blockers: ['SOURCE_EVENT_REQUIRED'] }), false],
    [decision({ idempotencyKey: null }), false],
    [decision({ recipientPolicy: 'RECIPIENT_POLICY_NOT_DEFINED' }), false],
    [decision(), true],
  ])('applies the observe-only eligibility policy', (input, expected) => {
    expect(shouldRecordDecision(input as TenantLifecycleNotificationDecision)).toBe(expected);
  });

  it('inserts the first decision and recovers an existing record on retry', async () => {
    const first = repository(1);
    first.repo.find = jest.fn().mockResolvedValue([{ domain: 'TRIAL' }]);
    const firstResult = await new TenantLifecycleNotificationOutboxService(first.repo).recordDecisions([decision()]);
    expect(firstResult).toMatchObject({ candidateCount: 1, insertedCount: 1, existingCount: 0, failedCount: 0 });

    const retry = repository(0);
    retry.repo.find = jest.fn().mockResolvedValue([{ domain: 'TRIAL' }]);
    const retryResult = await new TenantLifecycleNotificationOutboxService(retry.repo).recordDecisions([decision()]);
    expect(retryResult).toMatchObject({ insertedCount: 0, existingCount: 1, failedCount: 0 });
  });

  it('deduplicates a batch before its single insert and counts skip reasons', async () => {
    const { repo } = repository(1);
    const service = new TenantLifecycleNotificationOutboxService(repo);
    const result = await service.recordDecisions([
      decision(), decision(), decision({ deliveryMode: 'DIRECT_LEGACY', communicationExists: true }),
      decision({ eligible: false }), decision({ blockers: ['SOURCE_EVENT_REQUIRED'] }),
      decision({ idempotencyKey: null }), decision({ recipientPolicy: 'RECIPIENT_POLICY_NOT_DEFINED' }),
    ]);
    expect(repo.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ candidateCount: 7, insertedCount: 1, skippedLegacyCount: 1, skippedIneligibleCount: 1, skippedBlockedCount: 1, skippedMissingIdempotencyCount: 1, skippedRecipientPolicyCount: 1 });
  });

  it('builds an explicit PII-free whitelist snapshot', () => {
    const item = snapshotDecision(decision() as TenantLifecycleNotificationDecision & { email: string; metadata: unknown });
    expect(item).toEqual(expect.objectContaining({ domain: 'TRIAL', blockerCodes: [], deliveryMode: 'OBSERVE_ONLY' }));
    expect(item).not.toHaveProperty('email');
    expect(item).not.toHaveProperty('metadata');
    expect(JSON.stringify(item)).not.toContain('trial-notification:');
  });
});
