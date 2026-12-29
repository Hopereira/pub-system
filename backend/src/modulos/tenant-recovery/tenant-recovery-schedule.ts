/** Pure, fail-closed tenant recovery schedule calculations. */
export type TenantBackupSchedulePolicy = Readonly<{
  frequencyHours: number | null;
  retentionDays: number | null;
  storageLimitGB: number | null;
  recoveryPointLimit: number | null;
}>;

export type TenantBackupScheduleState = Readonly<{
  lastAttemptAt: Date | null;
  nextScheduledAt: Date | null;
  executionStatus: 'IDLE' | 'DUE' | 'RUNNING' | 'READY' | 'FAILED' | 'UNCONFIGURED';
  lastErrorCode: string | null;
}>;

export function getNextTenantBackupAt(
  policy: TenantBackupSchedulePolicy | null | undefined,
  lastValidAt: Date | null,
): Date | null {
  if (!policy || !Number.isSafeInteger(policy.frequencyHours) || (policy.frequencyHours ?? 0) <= 0
    || !Number.isSafeInteger(policy.retentionDays) || (policy.retentionDays ?? 0) <= 0
    || !Number.isSafeInteger(policy.recoveryPointLimit) || (policy.recoveryPointLimit ?? 0) <= 0
    || typeof policy.storageLimitGB !== 'number' || policy.storageLimitGB < 0) return null;
  if (!lastValidAt || Number.isNaN(lastValidAt.getTime())) return new Date(0);
  return new Date(lastValidAt.getTime() + policy.frequencyHours * 60 * 60 * 1000);
}

export function isTenantBackupDue(nextScheduledAt: Date | null, now: Date): boolean {
  return !!nextScheduledAt && nextScheduledAt.getTime() <= now.getTime();
}

/** One scheduler claim per tenant and planned instant; callers persist with a unique key. */
export function tenantBackupScheduleSlot(tenantId: string, dueAt: Date): string | null {
  if (!tenantId || Number.isNaN(dueAt.getTime())) return null;
  return `${tenantId}:${dueAt.toISOString()}`;
}

export type TenantBackupPlanRow = Readonly<{ tenantId: string; planCode: string; limits: { backupPolicy?: TenantBackupSchedulePolicy | null } | null }>;

/** Resolve only by the tenant's persisted plan code and the canonical plans row. */
export function resolveTenantBackupPolicy(rows: readonly TenantBackupPlanRow[], tenantId: string): TenantBackupSchedulePolicy | null {
  const row = rows.find((candidate) => candidate.tenantId === tenantId);
  const policy = row?.limits?.backupPolicy;
  return getNextTenantBackupAt(policy, null) ? policy! : null;
}
