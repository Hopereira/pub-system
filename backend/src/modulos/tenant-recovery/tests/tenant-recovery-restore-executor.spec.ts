import { DataSource } from 'typeorm';

import { TenantRecoveryPointService } from '../tenant-recovery-point.service';
import {
  TenantRecoveryRestoreError,
  TenantRecoveryRestoreExecutor,
  TenantRecoveryRestoreInput,
} from '../tenant-recovery-restore-executor.service';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const POINT_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const SCHEMA_VERSION = 'synthetic-schema-v1';

function createHarness() {
  const handle = { dispose: jest.fn().mockResolvedValue(undefined) };
  const repository = { exist: jest.fn().mockResolvedValue(false) };
  const dataSource = {
    getRepository: jest.fn().mockReturnValue(repository),
  } as unknown as DataSource;
  const pointService = {
    getCurrentSchemaVersion: jest.fn().mockResolvedValue(SCHEMA_VERSION),
    openReadyPoint: jest.fn().mockResolvedValue({
      handle,
      receipt: { manifestSha256: 'a'.repeat(64) },
    }),
  } as unknown as TenantRecoveryPointService;
  const executor = new TenantRecoveryRestoreExecutor(
    dataSource,
    {} as never,
    pointService,
    {} as never,
  );
  const validatePackage = jest.spyOn(executor as any, 'validatePackage') as jest.SpyInstance;
  const input: TenantRecoveryRestoreInput = {
    tenantId: TENANT_ID,
    recoveryPointId: POINT_ID,
    expectedSchemaVersion: SCHEMA_VERSION,
    confirmation: `RESTORE ${TENANT_ID} ${POINT_ID}`,
    reason: 'synthetic cleanup test',
    actor: { id: ACTOR_ID, email: 'admin@example.invalid', cargo: 'SUPER_ADMIN' },
  };
  return { executor, handle, repository, dataSource, pointService, validatePackage, input };
}

describe('TenantRecoveryRestoreExecutor recovery handle cleanup', () => {
  it('disposes the package handle when package validation fails', async () => {
    const harness = createHarness();
    const invalidPackage = new TenantRecoveryRestoreError('PACKAGE_INVALID');
    harness.validatePackage.mockRejectedValue(invalidPackage);

    await expect(harness.executor.execute(harness.input)).rejects.toBe(invalidPackage);

    expect(harness.handle.dispose).toHaveBeenCalledTimes(1);
    expect(harness.dataSource.getRepository).not.toHaveBeenCalled();
  });

  it('disposes the package handle when tenant lookup fails after validation', async () => {
    const harness = createHarness();
    harness.validatePackage.mockResolvedValue({
      root: { id: TENANT_ID },
      rowsByEntity: new Map(),
      preservedImmutableEntities: [],
    });

    await expect(harness.executor.execute(harness.input)).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });

    expect(harness.validatePackage).toHaveBeenCalledTimes(1);
    expect(harness.repository.exist).toHaveBeenCalledWith({ where: { id: TENANT_ID } });
    expect(harness.handle.dispose).toHaveBeenCalledTimes(1);
  });
});
