import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketComment } from './entities/support-ticket-comment.entity';
import { SupportTicketEvent } from './entities/support-ticket-event.entity';
import { SuperAdminNotification } from './entities/super-admin-notification.entity';
import { SupportService } from './support.service';
import { SuperAdminNotificationService } from './super-admin-notification.service';
import { SupportController, SuperAdminSupportController, SuperAdminNotificationsController } from './support.controller';
import { ClientErrorsModule } from '../client-errors/client-errors.module';
import { TenantTimelineModule } from '../tenant-timeline/tenant-timeline.module';
import { IncidentsModule } from '../incidents/incidents.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([SupportTicket, SupportTicketComment, SupportTicketEvent, SuperAdminNotification]),
    ClientErrorsModule,
    TenantTimelineModule,
    forwardRef(() => IncidentsModule),
  ],
  controllers: [SupportController, SuperAdminSupportController, SuperAdminNotificationsController],
  providers: [SupportService, SuperAdminNotificationService],
  exports: [SupportService, SuperAdminNotificationService],
})
export class SupportModule {}
