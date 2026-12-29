import { TenantRecoveryPackageStatus } from '../enums/tenant-recovery-package.enum';
import { planTenantRecoveryRotation } from '../tenant-recovery-retention-policy';

const hash = 'a'.repeat(64);
const item = (id: string, sizeBytes: number, createdAt: number) => ({
  id,
  status: TenantRecoveryPackageStatus.COMPLETED,
  createdAt: new Date(createdAt),
  sizeBytes,
  checksumSha256: hash,
});

describe('planTenantRecoveryRotation', () => {
  it('validates the new point before suggesting rotation and preserves newest points within limits', () => {
    const result = planTenantRecoveryRotation(
      [item('old', 400, 1), item('newer', 400, 2)],
      item('candidate', 400, 3),
      { maxBytes: 800, maxRecoveryPoints: 2, maxAgeDays: 30 },
    );
    expect(result).toEqual({
      accepted: true,
      reason: 'accepted',
      candidateId: 'candidate',
      preserveIds: ['candidate', 'newer'],
      rotationCandidates: ['old'],
    });
  });

  it('rejects invalid candidate metadata without proposing deletion', () => {
    const result = planTenantRecoveryRotation(
      [item('last-valid', 100, 1)],
      { ...item('bad', 100, 2), checksumSha256: null },
      { maxBytes: 500, maxRecoveryPoints: 5, maxAgeDays: 30 },
    );
    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('invalid-candidate');
    expect(result.rotationCandidates).toEqual([]);
  });

  it('preserves an over-quota candidate and rotates older points while reporting the quota breach', () => {
    const result = planTenantRecoveryRotation(
      [item('last-valid', 400, 1)],
      item('candidate', 700, 2),
      { maxBytes: 500, maxRecoveryPoints: 2, maxAgeDays: 30 },
    );
    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('quota-exceeded');
    expect(result.preserveIds).toEqual(['candidate']);
    expect(result.rotationCandidates).toEqual(['last-valid']);
  });

  it('rotates points older than the contracted maximum age', () => {
    const now = 40 * 24 * 60 * 60 * 1000;
    const result = planTenantRecoveryRotation(
      [item('expired', 100, now - 31 * 24 * 60 * 60 * 1000), item('recent', 100, now - 2 * 24 * 60 * 60 * 1000)],
      item('candidate', 100, now),
      { maxBytes: 500, maxRecoveryPoints: 5, maxAgeDays: 30 },
    );
    expect(result.rotationCandidates).toEqual(['expired']);
  });
});
