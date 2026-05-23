import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientErrorReport } from './entities/client-error-report.entity';
import { SuperAdminNotification } from '../support/entities/super-admin-notification.entity';
import { ClientErrorsService } from './client-errors.service';
import {
  ClientErrorsController,
  SuperAdminClientErrorsController,
  SuperAdminTenantClientErrorsController,
} from './client-errors.controller';
import { TenantTimelineModule } from '../tenant-timeline/tenant-timeline.module';
import { IncidentsModule } from '../incidents/incidents.module';

@Module({
  imports: [TypeOrmModule.forFeature([ClientErrorReport, SuperAdminNotification]), TenantTimelineModule, forwardRef(() => IncidentsModule)],
  controllers: [
    ClientErrorsController,
    SuperAdminClientErrorsController,
    SuperAdminTenantClientErrorsController,
  ],
  providers: [ClientErrorsService],
  exports: [ClientErrorsService],
})
export class ClientErrorsModule {}
