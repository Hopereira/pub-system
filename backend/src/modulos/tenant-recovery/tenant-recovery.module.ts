import { Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { StorageModule } from '../../shared/storage/storage.module';
import { GcsTenantRecoveryArtifactStore, TENANT_RECOVERY_ARTIFACT_STORE } from './tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from './tenant-recovery-capture.service';
import { TenantRecoveryIntegrityVerifier } from './tenant-recovery-integrity-verifier';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { TENANT_RECOVERY_POINT_OBJECT_STORAGE } from './tenant-recovery-point-storage';
import { TenantRecoveryScheduleRepository } from './tenant-recovery-schedule.repository';
import { TenantRecoveryScheduleRunner } from './tenant-recovery-schedule.runner';
import { TenantRestoreRequestController } from './tenant-restore-request.controller';
import { TenantRestoreRequestService } from './tenant-restore-request.service';
import { TenantRecoveryRuntimeModule } from './tenant-recovery-runtime.module';

const restoreRuntimeEnabled = process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED === 'true';
const restoreRuntimeImports = restoreRuntimeEnabled ? [TenantRecoveryRuntimeModule] : [];

@Module({
  imports: [StorageModule, ...restoreRuntimeImports],
  controllers: [TenantRestoreRequestController],
  providers: [
    TenantRestoreRequestService,
    TenantRecoveryIntegrityVerifier,
    TenantRecoveryPointService,
    TenantRecoveryScheduleRepository,
    TenantRecoveryScheduleRunner,
    GcsTenantRecoveryArtifactStore,
    { provide: TENANT_RECOVERY_ARTIFACT_STORE, useExisting: GcsTenantRecoveryArtifactStore },
    { provide: TENANT_RECOVERY_POINT_OBJECT_STORAGE, useExisting: GcsTenantRecoveryArtifactStore },
    { provide: TenantRecoveryCaptureService, useFactory: (dataSource, artifactStore) => new TenantRecoveryCaptureService(dataSource, artifactStore), inject: [getDataSourceToken(), TENANT_RECOVERY_ARTIFACT_STORE] },
  ],
  exports: [TenantRecoveryScheduleRunner, TenantRecoveryPointService],
})
export class TenantRecoveryModule {}
