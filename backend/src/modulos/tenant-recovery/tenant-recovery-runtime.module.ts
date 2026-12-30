import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource, DataSourceOptions } from 'typeorm';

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
import { TenantRecoveryWriteAdmissionInterceptor } from './tenant-recovery-write-admission.interceptor';
import { TenantRecoveryRestoreExecutor } from './tenant-recovery-restore-executor.service';
import { TenantRecoveryRuntimeReadiness } from './tenant-recovery-runtime-readiness.service';

/** Opt-in restore runtime. Importing it requires an explicit flag; readiness is independently preflighted. */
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
    TenantRecoveryRestoreExecutor,
    TenantRecoveryRuntimeReadiness,
    {
      provide: getDataSourceToken('tenant-recovery-restore'),
      useFactory: async (applicationDataSource: DataSource) => {
        const role = process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim();
        const username = process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME?.trim();
        const password = process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;
        const sourceOptions = applicationDataSource.options as unknown as { type: 'postgres'; username?: string; entities?: DataSourceOptions['entities']; [key: string]: unknown };
        const restoreDataSource = new DataSource({
          ...sourceOptions,
          name: 'tenant-recovery-restore',
          username: username || sourceOptions.username,
          password: password || '',
          entities: sourceOptions.entities,
          migrations: [],
          subscribers: [],
          synchronize: false,
          migrationsRun: false,
        } as unknown as DataSourceOptions);
        if (!role || role !== username || !password || role === sourceOptions.username?.trim()) return restoreDataSource;
        try { await restoreDataSource.initialize(); } catch { /* readiness reports unavailable without leaking connection details */ }
        return restoreDataSource;
      },
      inject: [getDataSourceToken()],
    },
    TenantRecoveryScheduleRepository,
    TenantRecoveryScheduleRunner,
    { provide: APP_INTERCEPTOR, useClass: TenantRecoveryWriteAdmissionInterceptor },
  ],
  exports: [TenantRecoveryAdmissionDataSource, TenantRecoveryMaintenanceCoordinator, TenantRecoveryScheduleRunner, TenantRecoveryPointService, TenantRecoveryRestoreExecutor, TenantRecoveryRuntimeReadiness],
})
export class TenantRecoveryRuntimeModule {}
