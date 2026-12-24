import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { TenantModule } from '../../common/tenant/tenant.module';
import { TenantRecoveryAdmissionDataSource } from './tenant-recovery-admission-data-source';
import { TenantRecoveryMaintenanceCoordinator } from './tenant-recovery-maintenance-coordinator';
import { TenantRecoveryWriteAdmissionInterceptor } from './tenant-recovery-write-admission.interceptor';

/**
 * Opt-in providers for a future restore consumer. This module is intentionally
 * not imported by AppModule or TenantModule, so it does not start the admission
 * pool or activate tenant write fencing until runtime integration is certified.
 */
@Module({
  imports: [TenantModule],
  providers: [
    TenantRecoveryAdmissionDataSource,
    TenantRecoveryMaintenanceCoordinator,
    { provide: APP_INTERCEPTOR, useClass: TenantRecoveryWriteAdmissionInterceptor },
  ],
  exports: [TenantRecoveryAdmissionDataSource, TenantRecoveryMaintenanceCoordinator],
})
export class TenantRecoveryRuntimeModule {}
