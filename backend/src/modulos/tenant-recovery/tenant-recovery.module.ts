import { Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { StorageModule } from '../../shared/storage/storage.module';
import { LocalTenantRecoveryArtifactStore } from './tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from './tenant-recovery-capture.service';
import { TenantRecoveryIntegrityVerifier } from './tenant-recovery-integrity-verifier';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { GcsTenantRecoveryPointObjectStorage, TENANT_RECOVERY_POINT_OBJECT_STORAGE } from './tenant-recovery-point-storage';
import { TenantRecoveryScheduleRepository } from './tenant-recovery-schedule.repository';
import { TenantRecoveryScheduleRunner } from './tenant-recovery-schedule.runner';

@Module({
  imports: [StorageModule],
  providers: [
    TenantRecoveryIntegrityVerifier,
    TenantRecoveryPointService,
    TenantRecoveryScheduleRepository,
    TenantRecoveryScheduleRunner,
    { provide: TENANT_RECOVERY_POINT_OBJECT_STORAGE, useClass: GcsTenantRecoveryPointObjectStorage },
    { provide: TenantRecoveryCaptureService, useFactory: (dataSource) => new TenantRecoveryCaptureService(dataSource, new LocalTenantRecoveryArtifactStore()), inject: [getDataSourceToken()] },
  ],
  exports: [TenantRecoveryScheduleRunner, TenantRecoveryPointService],
})
export class TenantRecoveryModule {}
