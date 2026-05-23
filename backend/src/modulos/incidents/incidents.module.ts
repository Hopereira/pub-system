import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from './entities/incident.entity';
import { IncidentEvent } from './entities/incident-event.entity';
import { IncidentAffectedTenant } from './entities/incident-affected-tenant.entity';
import { IncidentsService } from './incidents.service';
import { IncidentsController } from './incidents.controller';
import { PublicStatusController } from './public-status.controller';
import { TenantTimelineModule } from '../tenant-timeline/tenant-timeline.module';
import { ClientErrorsModule } from '../client-errors/client-errors.module';
import { SupportModule } from '../support/support.module';
import { BackupMonitorModule } from '../backup-monitor/backup-monitor.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Incident, IncidentEvent, IncidentAffectedTenant]),
    TenantTimelineModule,
    forwardRef(() => ClientErrorsModule),
    forwardRef(() => SupportModule),
    forwardRef(() => BackupMonitorModule),
  ],
  controllers: [IncidentsController, PublicStatusController],
  providers: [IncidentsService],
  exports: [IncidentsService],
})
export class IncidentsModule {}
