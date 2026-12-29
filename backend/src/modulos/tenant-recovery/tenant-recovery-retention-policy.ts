import { TenantRecoveryPackageStatus } from './enums/tenant-recovery-package.enum';

export type RetentionPackage = Readonly<{
  id: string;
  status: TenantRecoveryPackageStatus;
  createdAt: Date;
  sizeBytes: number;
  checksumSha256: string | null;
}>;

export type RetentionPlan = Readonly<{
  maxBytes: number;
  maxRecoveryPoints: number;
  maxAgeDays: number;
}>;

export type RetentionDecision = Readonly<{
  accepted: boolean;
  reason: 'accepted' | 'invalid-candidate' | 'quota-exceeded';
  candidateId: string;
  preserveIds: readonly string[];
  rotationCandidates: readonly string[];
}>;

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

/**
 * Calculates an eviction plan only after a complete, checksummed candidate exists.
 * This function never deletes artifacts; callers must verify candidate durability
 * and retain the newest valid point even when limits cannot be satisfied.
 */
export function planTenantRecoveryRotation(
  existing: readonly RetentionPackage[],
  candidate: RetentionPackage,
  plan: RetentionPlan,
): RetentionDecision {
  const validLimits = Number.isSafeInteger(plan.maxBytes) && plan.maxBytes > 0 &&
    Number.isSafeInteger(plan.maxRecoveryPoints) && plan.maxRecoveryPoints > 0 &&
    Number.isSafeInteger(plan.maxAgeDays) && plan.maxAgeDays > 0;
  const validCandidate = validLimits && candidate.status === TenantRecoveryPackageStatus.COMPLETED &&
    Number.isSafeInteger(candidate.sizeBytes) && candidate.sizeBytes > 0 &&
    !Number.isNaN(candidate.createdAt.getTime()) &&
    SHA256_PATTERN.test(candidate.checksumSha256 ?? '');

  if (!validCandidate) {
    return { accepted: false, reason: 'invalid-candidate', candidateId: candidate.id, preserveIds: [], rotationCandidates: [] };
  }

  const validExisting = existing
    .filter((item) => item.status === TenantRecoveryPackageStatus.COMPLETED &&
      Number.isSafeInteger(item.sizeBytes) && item.sizeBytes > 0 && !Number.isNaN(item.createdAt.getTime()) && SHA256_PATTERN.test(item.checksumSha256 ?? ''))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const expiresBefore = candidate.createdAt.getTime() - plan.maxAgeDays * 24 * 60 * 60 * 1000;
  const all = [candidate, ...validExisting].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const kept: RetentionPackage[] = [];
  let bytes = 0;
  for (const item of all) {
    if (item.createdAt.getTime() >= expiresBefore && kept.length < plan.maxRecoveryPoints && bytes + item.sizeBytes <= plan.maxBytes) {
      kept.push(item);
      bytes += item.sizeBytes;
    }
  }

  // Never rotate away the new valid backup. If it alone exceeds quota, keep it
  // and report the quota breach so the caller can alert without losing recovery.
  if (!kept.some((item) => item.id === candidate.id)) {
    const preserveIds = [candidate.id];
    return { accepted: false, reason: 'quota-exceeded', candidateId: candidate.id, preserveIds, rotationCandidates: validExisting.map((item) => item.id) };
  }

  const preserve = new Set(kept.map((item) => item.id));
  return {
    accepted: true,
    reason: 'accepted',
    candidateId: candidate.id,
    preserveIds: [...preserve],
    rotationCandidates: validExisting.filter((item) => !preserve.has(item.id)).map((item) => item.id),
  };
}
