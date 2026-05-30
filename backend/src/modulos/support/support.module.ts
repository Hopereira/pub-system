import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketComment } from './entities/support-ticket-comment.entity';
import { SupportTicketEvent } from './entities/support-ticket-event.entity';
import { SuperAdminNotification } from './entities/super-admin-notification.entity';
import { SupportAttachment } from './entities/support-attachment.entity';
import { TenantSupportNotification } from './entities/tenant-support-notification.entity';
import { SupportService } from './support.service';
import { SuperAdminNotificationService } from './super-admin-notification.service';
import { SuperAdminAlertService } from './super-admin-alert.service';
import { TenantNotificationService } from './tenant-notification.service';
import { SupportAttachmentService } from './support-attachment.service';
import { SupportController, SuperAdminSupportController, SuperAdminNotificationsController } from './support.controller';
import { ClientErrorsModule } from '../client-errors/client-errors.module';
import { TenantTimelineModule } from '../tenant-timeline/tenant-timeline.module';
import { IncidentsModule } from '../incidents/incidents.module';
import { StorageModule } from '../../shared/storage/storage.module';
import { AlertingModule } from '../alerting/alerting.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([SupportTicket, SupportTicketComment, SupportTicketEvent, SuperAdminNotification, SupportAttachment, TenantSupportNotification]),
    ClientErrorsModule,
    TenantTimelineModule,
    StorageModule,
    AlertingModule,
    forwardRef(() => IncidentsModule),
  ],
  controllers: [SupportController, SuperAdminSupportController, SuperAdminNotificationsController],
  providers: [SupportService, SuperAdminNotificationService, SuperAdminAlertService, TenantNotificationService, SupportAttachmentService],
  exports: [SupportService, SuperAdminNotificationService, SuperAdminAlertService, TenantNotificationService, SupportAttachmentService],
})
export class SupportModule {}
