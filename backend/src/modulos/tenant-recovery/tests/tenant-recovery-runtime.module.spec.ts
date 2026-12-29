import { APP_INTERCEPTOR } from '@nestjs/core';
import { TenantRecoveryRuntimeModule } from '../tenant-recovery-runtime.module';
import { TenantRecoveryRestoreExecutor } from '../tenant-recovery-restore-executor.service';

describe('TenantRecoveryRuntimeModule', () => {
  it('registers the selective restore executor without enabling a global HTTP interceptor', () => {
    const providers = Reflect.getMetadata('providers', TenantRecoveryRuntimeModule) as Array<unknown>;
    expect(providers).toContain(TenantRecoveryRestoreExecutor);
    expect(providers.some((provider: any) => provider?.provide === APP_INTERCEPTOR)).toBe(false);
  });
});
