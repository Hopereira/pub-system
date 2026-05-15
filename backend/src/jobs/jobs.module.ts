import { Module, forwardRef } from '@nestjs/common';
import { BackupCheckJob } from './backup-check.job';
import { SupportSlaCheckJob } from './support-sla-check.job';
import { BackupMonitorModule } from '../modulos/backup-monitor/backup-monitor.module';
import { IncidentsModule } from '../modulos/incidents/incidents.module';
import { SupportModule } from '../modulos/support/support.module';
import { SentryModule } from '../common/monitoring/sentry.module';

@Module({
  imports: [
    forwardRef(() => BackupMonitorModule),
    forwardRef(() => IncidentsModule),
    forwardRef(() => SupportModule),
    SentryModule,
  ],
  providers: [BackupCheckJob, SupportSlaCheckJob],
  exports: [BackupCheckJob, SupportSlaCheckJob],
})
export class JobsModule {}
