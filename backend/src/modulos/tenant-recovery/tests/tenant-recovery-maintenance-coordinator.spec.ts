import type { DataSource, QueryRunner } from 'typeorm';

import {
  TenantRecoveryMaintenanceCoordinator,
  TenantRecoveryMaintenanceError,
  TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE,
  TENANT_RECOVERY_MAINTENANCE_STALE_FENCE,
} from '../tenant-recovery-maintenance-coordinator';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OPERATION = '22222222-2222-4222-8222-222222222222';
const OTHER_OPERATION = '33333333-3333-4333-8333-333333333333';

function createHarness() {
  const runner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    isTransactionActive: true,
    query: jest.fn(),
  } as unknown as QueryRunner & { query: jest.Mock };
  const dataSource = {
    createQueryRunner: jest.fn().mockReturnValue(runner),
    query: jest.fn(),
  } as unknown as DataSource & { query: jest.Mock };
  const admissionPool = { getDataSource: jest.fn().mockReturnValue(dataSource) };
  return { coordinator: new TenantRecoveryMaintenanceCoordinator(admissionPool as never), runner, dataSource, admissionPool };
}

describe('TenantRecoveryMaintenanceCoordinator', () => {
  it('persists a per-tenant fence and returns the same in-process fence for a retry', async () => {
    const harness = createHarness();
    harness.runner.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ tenant_id: TENANT, operation_id: OPERATION, fencing_token: '1', state: 'MAINTENANCE' }])
      .mockResolvedValueOnce([{ held: true }]);

    const first = await harness.coordinator.acquire(TENANT, OPERATION);
    const retry = await harness.coordinator.acquire(TENANT, OPERATION);

    expect(first).toEqual({ tenantId: TENANT, operationId: OPERATION, fencingToken: '1' });
    expect(retry).toEqual(first);
    expect(harness.runner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(harness.runner.release).not.toHaveBeenCalled();
    expect(harness.runner.query).toHaveBeenCalledWith(
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [TENANT],
    );
  });

  it('fails closed when a prior maintenance fence has no persisted restore outcome', async () => {
    const harness = createHarness();
    harness.runner.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ tenant_id: TENANT, operation_id: OPERATION, fencing_token: '7', state: 'MAINTENANCE' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await expect(harness.coordinator.acquire(TENANT, OTHER_OPERATION)).rejects.toMatchObject({
      code: TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE,
    });
    expect(harness.runner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects stale fences and releases only the exact operation token', async () => {
    const harness = createHarness();
    const fence = { tenantId: TENANT, operationId: OPERATION, fencingToken: '6' };
    harness.dataSource.query.mockResolvedValueOnce([{ current: false }]).mockResolvedValueOnce([]);

    await expect(harness.coordinator.assertCurrent(fence)).rejects.toBeInstanceOf(TenantRecoveryMaintenanceError);
    await expect(harness.coordinator.release(fence)).rejects.toMatchObject({
      code: TENANT_RECOVERY_MAINTENANCE_STALE_FENCE,
    });
  });

  it('does not reopen an operation already marked OPEN when its acquire is retried', async () => {
    const harness = createHarness();
    harness.runner.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ tenant_id: TENANT, operation_id: OPERATION, fencing_token: '7', state: 'OPEN' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ tenant_id: TENANT, operation_id: OPERATION, fencing_token: '7', state: 'OPEN' }]);

    await expect(harness.coordinator.acquire(TENANT, OPERATION)).rejects.toMatchObject({
      code: TENANT_RECOVERY_MAINTENANCE_STALE_FENCE,
    });
  });
});
