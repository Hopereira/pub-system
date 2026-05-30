import { Module, forwardRef } from '@nestjs/common';
import { ExternalAlertsService } from './external-alerts.service';
import { ExternalAlertsController } from './external-alerts.controller';
import { IncidentsModule } from '../incidents/incidents.module';
import { AlertingModule } from '../alerting/alerting.module';
import { RunbooksModule } from '../runbooks/runbooks.module';
import { SupportModule } from '../support/support.module';

@Module({
  imports: [
    AlertingModule,
    RunbooksModule,
    SupportModule,
    forwardRef(() => IncidentsModule),
  ],
  controllers: [ExternalAlertsController],
  providers: [ExternalAlertsService],
  exports: [ExternalAlertsService],
})
export class ExternalAlertsModule {}
