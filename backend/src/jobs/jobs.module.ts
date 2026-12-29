import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackupCheckJob } from './backup-check.job';
import { SupportSlaCheckJob } from './support-sla-check.job';
import { TrialLifecycleJob } from './trial-lifecycle.job';
import { TrialLifecycleOrchestratorService } from './services/trial-lifecycle-orchestrator.service';
import { BackupMonitorModule } from '../modulos/backup-monitor/backup-monitor.module';
import { IncidentsModule } from '../modulos/incidents/incidents.module';
import { SupportModule } from '../modulos/support/support.module';
import { SentryModule } from '../common/monitoring/sentry.module';
import { AuditModule } from '../modulos/audit/audit.module';
import { TenantTimelineModule } from '../modulos/tenant-timeline/tenant-timeline.module';
import { EmailModule } from '../common/email/email.module';
import { Tenant } from '../common/tenant/entities/tenant.entity';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { Subscription } from '../modulos/payment/entities/subscription.entity';
import { TenantModule } from '../common/tenant/tenant.module';
import { TenantRecoveryModule } from '../modulos/tenant-recovery/tenant-recovery.module';

@Module({
  imports: [
    forwardRef(() => BackupMonitorModule),
    forwardRef(() => IncidentsModule),
    forwardRef(() => SupportModule),
    SentryModule,
    AuditModule,
    TenantTimelineModule,
    EmailModule,
    TenantModule,
    TenantRecoveryModule,
    TypeOrmModule.forFeature([Tenant, Funcionario, Subscription]),
  ],
  // SuperAdminAlertService is provided by SupportModule (exported)
  providers: [BackupCheckJob, SupportSlaCheckJob, TrialLifecycleJob, TrialLifecycleOrchestratorService],
  exports: [BackupCheckJob, SupportSlaCheckJob, TrialLifecycleJob, TrialLifecycleOrchestratorService],
})
export class JobsModule {}
