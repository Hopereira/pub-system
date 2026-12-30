import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { TenantRecoveryRuntimeModule } from '../tenant-recovery-runtime.module';
import { TenantRecoveryRestoreExecutor } from '../tenant-recovery-restore-executor.service';
import { TenantRecoveryModule } from '../tenant-recovery.module';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery-maintenance-coordinator';
import { TenantRecoveryPointService } from '../tenant-recovery-point.service';
import { TenantRecoveryIntegrityVerifier } from '../tenant-recovery-integrity-verifier';

describe('TenantRecoveryRuntimeModule', () => {
  it('registers the selective restore executor without enabling a global HTTP interceptor', () => {
    const providers = Reflect.getMetadata('providers', TenantRecoveryRuntimeModule) as Array<unknown>;
    expect(providers).toContain(TenantRecoveryRestoreExecutor);
    expect(providers.some((provider: any) => provider?.provide === APP_INTERCEPTOR)).toBe(false);
  });

  it('resolves the executor through the module imported by the jobs runtime', async () => {
    const testingModule = await Test.createTestingModule({ imports: [TenantRecoveryModule] })
      .overrideProvider(getDataSourceToken()).useValue({})
      .overrideProvider(TenantRecoveryMaintenanceCoordinator).useValue({})
      .overrideProvider(TenantRecoveryPointService).useValue({})
      .overrideProvider(TenantRecoveryIntegrityVerifier).useValue({})
      .compile();
    expect(testingModule.get(TenantRecoveryRestoreExecutor)).toBeInstanceOf(TenantRecoveryRestoreExecutor);
    await testingModule.close();
  });
});
