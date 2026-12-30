import { APP_INTERCEPTOR } from '@nestjs/core';
import { TenantRecoveryRuntimeModule } from '../tenant-recovery-runtime.module';
import { TenantRecoveryRestoreExecutor } from '../tenant-recovery-restore-executor.service';
import { TenantRecoveryWriteAdmissionInterceptor } from '../tenant-recovery-write-admission.interceptor';

describe('TenantRecoveryRuntimeModule', () => {
  it('registers the selective restore executor and tenant write admission interceptor', () => {
    const providers = Reflect.getMetadata('providers', TenantRecoveryRuntimeModule) as Array<unknown>;
    expect(providers).toContain(TenantRecoveryRestoreExecutor);
    expect(providers).toContainEqual({ provide: APP_INTERCEPTOR, useClass: TenantRecoveryWriteAdmissionInterceptor });
  });

  it('imports the runtime only when restore execution is explicitly enabled', () => {
    const prior = process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED;
    try {
      process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'false';
      jest.resetModules();
      const disabledModule = require('../tenant-recovery.module').TenantRecoveryModule;
      const disabledImports = Reflect.getMetadata('imports', disabledModule) as Array<unknown>;
      expect(disabledImports.some((item: any) => item?.name === 'TenantRecoveryRuntimeModule')).toBe(false);

      process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'true';
      jest.resetModules();
      const enabledModule = require('../tenant-recovery.module').TenantRecoveryModule;
      const enabledImports = Reflect.getMetadata('imports', enabledModule) as Array<unknown>;
      expect(enabledImports.some((item: any) => item?.name === 'TenantRecoveryRuntimeModule')).toBe(true);
    } finally {
      if (prior === undefined) delete process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED;
      else process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = prior;
      jest.resetModules();
    }
  });
});
