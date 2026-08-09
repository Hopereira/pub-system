import {
  canonicalizeTenantManifest,
  computeTenantManifestSha256,
  BackupCoverageCoordinatorService,
} from '../backup-coverage-coordinator.service';

const idA = '11111111-1111-4111-8111-111111111111';
const idB = '22222222-2222-4222-8222-222222222222';

function makeService(batchRepo: any, membershipRepo: any): BackupCoverageCoordinatorService {
  return new BackupCoverageCoordinatorService(
    batchRepo as any,
    membershipRepo as any,
    { findOne: jest.fn(), create: jest.fn((v) => v), save: jest.fn() } as any,
    { create: jest.fn((v) => v), save: jest.fn() } as any,
    { createQueryRunner: jest.fn() } as any,
  );
}

function verifiedBatch(overrides: Record<string, unknown> = {}) {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    backupRunId: '44444444-4444-4444-8444-444444444444',
    backupRecordId: '55555555-5555-4555-8555-555555555555',
    status: 'verified',
    source: 'backup_snapshot',
    tenantCount: 1,
    persistedMembershipCount: 1,
    manifestHashVersion: 1,
    manifestHashSha256: computeTenantManifestSha256([idA]),
    artifactChecksumSha256: 'a'.repeat(64),
    membershipCapturedAt: new Date('2026-08-09T10:00:00Z'),
    verifiedAt: new Date('2026-08-09T10:05:00Z'),
    ...overrides,
  };
}

describe('BackupCoverageCoordinatorService manifest', () => {
  it('canonicalizes UUIDs lower-case in deterministic lexical order with trailing LF', () => {
    expect(canonicalizeTenantManifest([idB.toUpperCase(), idA])).toBe(
      `pubsystem.backupCoverageManifest.v1\n${idA}\n${idB}\n`,
    );
  });

  it('hashes the same set identically independent of input order', () => {
    expect(computeTenantManifestSha256([idB, idA])).toBe(computeTenantManifestSha256([idA, idB]));
  });

  it('changes SHA-256 when membership changes', () => {
    expect(computeTenantManifestSha256([idA])).not.toBe(computeTenantManifestSha256([idA, idB]));
  });

  it('rejects duplicate tenant membership in a manifest', () => {
    expect(() => canonicalizeTenantManifest([idA, idA.toUpperCase()])).toThrow('Duplicate tenant UUID');
  });
});

describe('BackupCoverageCoordinatorService coverage query', () => {
  it('returns PROVEN only for a membership row in a verified complete batch', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue({ coverageBatchId: 'batch-1', tenantIdSnapshot: idA }) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('PROVEN');
    expect(result.blockingReasons).toEqual([]);
  });

  it('returns NOT_COVERED only when a verified complete batch has no membership row', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idB, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('NOT_COVERED');
  });

  it('does not derive NOT_COVERED from a missing row when batch completeness is invalid', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch({ persistedMembershipCount: 0 })) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idB, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('INCONSISTENT');
    expect(result.blockingReasons).toContain('BATCH_COMPLETENESS_INVALID');
  });

  it('keeps historical backups without C3 evidence UNKNOWN', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const membershipRepo = { findOne: jest.fn() };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('UNKNOWN');
    expect(membershipRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns UNAVAILABLE on repository/source failure', async () => {
    const batchRepo = { findOne: jest.fn().mockRejectedValue(new Error('db unavailable')) };
    const service = makeService(batchRepo, { findOne: jest.fn() });

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('UNAVAILABLE');
  });

  it('blocks mutation of verified batch material fields through service guard', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const service = makeService(batchRepo, { findOne: jest.fn() });

    await expect(service.assertCanMutateVerifiedBatch('33333333-3333-4333-8333-333333333333')).rejects.toThrow(
      'Verified coverage batch is immutable',
    );
  });
});
