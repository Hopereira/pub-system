import { getNextTenantBackupAt, isTenantBackupDue, resolveTenantBackupPolicy, tenantBackupScheduleSlot } from '../tenant-recovery-schedule';

describe('tenant backup schedule', () => {
  const policy = { frequencyHours: 360, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2 };
  it('resolves only the canonical tenant plan policy and fails closed when incomplete', () => {
    expect(resolveTenantBackupPolicy([{ tenantId: 'a', planCode: 'BASIC', limits: { backupPolicy: policy } }], 'a')).toEqual(policy);
    expect(resolveTenantBackupPolicy([{ tenantId: 'b', planCode: 'FREE', limits: { backupPolicy: null } }], 'b')).toBeNull();
  });
  it('calculates next due from last valid point and does not invent policy defaults', () => {
    const last = new Date('2026-12-01T00:00:00Z');
    expect(getNextTenantBackupAt(policy, last)?.toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(getNextTenantBackupAt(null, last)).toBeNull();
    expect(isTenantBackupDue(new Date('2026-12-01T00:00:00Z'), new Date('2026-12-02T00:00:00Z'))).toBe(true);
  });
  it('creates a stable idempotency key per tenant and slot', () => {
    const slot = new Date('2026-12-29T12:00:00Z');
    expect(tenantBackupScheduleSlot('a', slot)).toBe('a:2026-12-29T12:00:00.000Z');
    expect(tenantBackupScheduleSlot('', slot)).toBeNull();
  });
});
