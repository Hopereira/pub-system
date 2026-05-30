import { Module, forwardRef } from '@nestjs/common';
import { OperationsService } from './operations.service';
import { OperationsController } from './operations.controller';
import { InternalOperationsAlertsService } from './internal-operations-alerts.service';
import { InternalOperationsAlertsController } from './internal-operations-alerts.controller';
import { IncidentsModule } from '../incidents/incidents.module';
import { AlertingModule } from '../alerting/alerting.module';

@Module({
  imports: [
    AlertingModule,
    forwardRef(() => IncidentsModule),
  ],
  controllers: [OperationsController, InternalOperationsAlertsController],
  providers: [OperationsService, InternalOperationsAlertsService],
  exports: [OperationsService, InternalOperationsAlertsService],
})
export class OperationsModule {}
