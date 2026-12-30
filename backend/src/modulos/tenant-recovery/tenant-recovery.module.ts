import { Module } from '@nestjs/common';
import { TenantRestoreRequestController } from './tenant-restore-request.controller';
import { TenantRestoreRequestService } from './tenant-restore-request.service';
import { TenantRecoveryRuntimeModule } from './tenant-recovery-runtime.module';

@Module({
  imports: [TenantRecoveryRuntimeModule],
  controllers: [TenantRestoreRequestController],
  providers: [TenantRestoreRequestService],
  exports: [TenantRecoveryRuntimeModule],
})
export class TenantRecoveryModule {}
