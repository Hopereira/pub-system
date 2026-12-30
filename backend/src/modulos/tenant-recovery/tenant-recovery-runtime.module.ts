import { Module } from '@nestjs/common';

import { TenantModule } from '../../common/tenant/tenant.module';
import { StorageModule } from '../../shared/storage/storage.module';
import { GcsTenantRecoveryArtifactStore, TENANT_RECOVERY_ARTIFACT_STORE } from './tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from './tenant-recovery-capture.service';
import { GcsTenantRecoveryPointObjectStorage, TENANT_RECOVERY_POINT_OBJECT_STORAGE } from './tenant-recovery-point-storage';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { TenantRecoveryIntegrityVerifier } from './tenant-recovery-integrity-verifier';
import { TenantRecoveryScheduleRepository } from './tenant-recovery-schedule.repository';
import { TenantRecoveryScheduleRunner } from './tenant-recovery-schedule.runner';
import { TenantRecoveryAdmissionDataSource } from './tenant-recovery-admission-data-source';
import { TenantRecoveryMaintenanceCoordinator } from './tenant-recovery-maintenance-coordinator';
import { TenantRecoveryRestoreExecutor } from './tenant-recovery-restore-executor.service';

/**
 * Opt-in providers for a future restore consumer. This module is intentionally
 * not imported by AppModule or TenantModule. Its restore executor is available
 * only to explicit runtime consumers; database fencing is enforced by the
 * PostgreSQL migration and is not installed as a global HTTP interceptor here.
 */
@Module({
  imports: [TenantModule, StorageModule],
  providers: [
    TenantRecoveryAdmissionDataSource,
    TenantRecoveryMaintenanceCoordinator,
    GcsTenantRecoveryArtifactStore,
    { provide: TENANT_RECOVERY_ARTIFACT_STORE, useExisting: GcsTenantRecoveryArtifactStore },
    TenantRecoveryCaptureService,
    GcsTenantRecoveryPointObjectStorage,
    { provide: TENANT_RECOVERY_POINT_OBJECT_STORAGE, useExisting: GcsTenantRecoveryPointObjectStorage },
    TenantRecoveryIntegrityVerifier,
    TenantRecoveryPointService,
    TenantRecoveryScheduleRepository,
    TenantRecoveryScheduleRunner,
    TenantRecoveryRestoreExecutor,
  ],
  exports: [TenantRecoveryAdmissionDataSource, TenantRecoveryMaintenanceCoordinator, TenantRecoveryScheduleRunner, TenantRecoveryPointService, TenantRecoveryRestoreExecutor],
})
export class TenantRecoveryRuntimeModule {}
