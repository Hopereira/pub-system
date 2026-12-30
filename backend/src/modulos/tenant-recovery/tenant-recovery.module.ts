import { Module } from '@nestjs/common';
import { TenantRecoveryRuntimeModule } from './tenant-recovery-runtime.module';

@Module({
  imports: [TenantRecoveryRuntimeModule],
  exports: [TenantRecoveryRuntimeModule],
})
export class TenantRecoveryModule {}
