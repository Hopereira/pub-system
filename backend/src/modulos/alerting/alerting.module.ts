import { Module } from '@nestjs/common';
import { AlertingService } from './alerting.service';
import { EmailModule } from '../../common/email/email.module';

@Module({
  imports: [EmailModule],
  providers: [AlertingService],
  exports: [AlertingService],
})
export class AlertingModule {}
