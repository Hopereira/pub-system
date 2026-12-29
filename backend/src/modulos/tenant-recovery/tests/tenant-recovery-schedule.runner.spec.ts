import { TenantRecoveryScheduleRunner } from '../tenant-recovery-schedule.runner';

describe('TenantRecoveryScheduleRunner', () => {
  const claim = { tenantId: 'tenant-a', slotAt: new Date('2026-12-01T00:00:00Z'), planCode: 'BASIC', policy: { frequencyHours: 360, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2 }, nextScheduledAt: new Date('2026-12-16T00:00:00Z') };
  const captureResult = { packageId: 'package-a', manifestChecksumSha256: 'a'.repeat(64), handle: { abort: jest.fn().mockResolvedValue(undefined), dispose: jest.fn().mockResolvedValue(undefined) } };
  function setup() {
    const schedules = { claimDue: jest.fn().mockResolvedValue([claim]), finish: jest.fn().mockResolvedValue(undefined) };
    const capture = { capture: jest.fn().mockResolvedValue(captureResult) };
    const points = { getCurrentSchemaVersion: jest.fn().mockResolvedValue('schema-v1'), createPreRestorePoint: jest.fn().mockResolvedValue({ id: 'rp-a', state: 'READY' }), applyPlanRetention: jest.fn().mockResolvedValue({ quotaExceeded: false, cleanupFailed: false, rotatedPointIds: [] }) };
    const runner = new TenantRecoveryScheduleRunner({} as never, schedules as never, capture as never, points as never);
    return { runner, schedules, capture, points };
  }
  it('publishes only through the verified point service after capture', async () => {
    const h = setup();
    expect(await h.runner.runDue()).toBe(1);
    expect(h.capture.capture).toHaveBeenCalledWith({ sourceTenantId: 'tenant-a', schemaVersion: 'schema-v1' });
    expect(h.points.createPreRestorePoint).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-a', expectedManifestSha256: 'a'.repeat(64) }));
    expect(h.points.applyPlanRetention).toHaveBeenCalledWith('tenant-a', 'rp-a', claim.policy);
    const captured = await h.capture.capture.mock.results[0].value;
    expect(captured.handle.abort).toHaveBeenCalled();
    expect(h.schedules.finish).toHaveBeenCalledWith('tenant-a', true, null);
  });
  it('records failure and never marks a recovery point valid if capture fails', async () => {
    const h = setup();
    h.capture.capture.mockRejectedValue(Object.assign(new Error('no protected storage'), { code: 'STORAGE_PROTECTION_UNAVAILABLE' }));
    await h.runner.runDue();
    expect(h.points.createPreRestorePoint).not.toHaveBeenCalled();
    expect(h.schedules.finish).toHaveBeenCalledWith('tenant-a', false, 'STORAGE_PROTECTION_UNAVAILABLE');
  });
});
