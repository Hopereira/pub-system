import { SuperAdminService } from './super-admin.service';

describe('SuperAdminService tenant backup overview', () => {
  it('reads persisted schedule, storage, and restore request state for the selected tenant', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([]) // tenant RLS context
        .mockResolvedValueOnce([]) // recovery points
        .mockResolvedValueOnce([{
          last_attempt_at: '2026-12-29T10:00:00.000Z',
          next_scheduled_at: '2027-01-05T10:00:00.000Z',
          execution_status: 'READY',
          last_error_code: null,
          completed_at: '2026-12-29T10:01:00.000Z',
        }])
        .mockResolvedValueOnce([{
          id: '00000000-0000-4000-8000-000000000002',
          recovery_point_id: '00000000-0000-4000-8000-000000000003',
          reason: 'Recovery solicitada pelo owner',
          status: 'REQUESTED',
          status_actor_id: null,
          status_changed_at: null,
          result: null,
          history: [{ status: 'REQUESTED' }],
          created_at: '2026-12-29T10:02:00.000Z',
          updated_at: '2026-12-29T10:02:00.000Z',
        }])
        .mockResolvedValueOnce([{ used_bytes: '12345', ready_recovery_points: 1 }]),
    };
    const service = Object.create(SuperAdminService.prototype) as any;
    service.tenantRepository = { findOne: jest.fn().mockResolvedValue({ id: '00000000-0000-4000-8000-000000000001', plano: 'BASIC' }) };
    service.planRepository = { findOne: jest.fn().mockResolvedValue({ code: 'BASIC', name: 'Basic', limits: { backupPolicy: { storageLimitGB: 1 } } }) };
    service.dataSource = { transaction: jest.fn((work: (value: typeof manager) => unknown) => work(manager)) };

    const result = await service.getTenantBackupOverview('00000000-0000-4000-8000-000000000001');

    expect(result.scheduler).toEqual({
      status: 'READY',
      lastAttemptAt: '2026-12-29T10:00:00.000Z',
      nextScheduledAt: '2027-01-05T10:00:00.000Z',
      completedAt: '2026-12-29T10:01:00.000Z',
      lastErrorCode: null,
    });
    expect(result.storage).toEqual({ usedBytes: '12345', readyRecoveryPoints: 1, quotaBytes: 1024 ** 3 });
    expect(result.restoreRequests.status).toBe('CONNECTED');
    expect(result.restoreRequests).not.toHaveProperty('executionEnabled');
    expect(result.restoreRequests.items[0]).toMatchObject({ status: 'REQUESTED', reason: 'Recovery solicitada pelo owner' });
    expect(manager.query.mock.calls[0][1]).toEqual(['00000000-0000-4000-8000-000000000001']);
  });
});
