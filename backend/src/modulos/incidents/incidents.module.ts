import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from './entities/incident.entity';
import { IncidentEvent } from './entities/incident-event.entity';
import { IncidentAffectedTenant } from './entities/incident-affected-tenant.entity';
import { ClientErrorReport } from '../client-errors/entities/client-error-report.entity';
import { IncidentAutomationService } from './incident-automation.service';
import { IncidentsService } from './incidents.service';
import { IncidentsController } from './incidents.controller';
import { PublicStatusController } from './public-status.controller';
import { TenantTimelineModule } from '../tenant-timeline/tenant-timeline.module';
import { ClientErrorsModule } from '../client-errors/client-errors.module';
import { SupportModule } from '../support/support.module';
import { BackupMonitorModule } from '../backup-monitor/backup-monitor.module';
import { RunbooksModule } from '../runbooks/runbooks.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Incident, IncidentEvent, IncidentAffectedTenant, ClientErrorReport]),
    TenantTimelineModule,
    forwardRef(() => ClientErrorsModule),
    forwardRef(() => SupportModule),
    forwardRef(() => BackupMonitorModule),
    RunbooksModule,
  ],
  controllers: [IncidentsController, PublicStatusController],
  providers: [IncidentsService, IncidentAutomationService],
  exports: [IncidentsService, IncidentAutomationService],
})
export class IncidentsModule {}
