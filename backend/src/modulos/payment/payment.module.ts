import { Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentConfig } from './entities/payment-config.entity';
import { Subscription } from './entities/subscription.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { Plan } from '../plan/entities/plan.entity';
import { TenantTimelineEvent } from '../tenant-timeline/entities/tenant-timeline-event.entity';
import { PaymentService } from './payment.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentController } from './payment.controller';
import { MercadoPagoGateway } from './gateways/mercado-pago.gateway';
import { PagSeguroGateway } from './gateways/pagseguro.gateway';
import { PicPayGateway } from './gateways/picpay.gateway';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PaymentConfig,
      Subscription,
      PaymentTransaction,
      Tenant,
      Plan,
      TenantTimelineEvent,
    ]),
  ],
  controllers: [PaymentController],
  providers: [
    PaymentService,
    PaymentReconciliationService,
    MercadoPagoGateway,
    PagSeguroGateway,
    PicPayGateway,
  ],
  exports: [PaymentService, PaymentReconciliationService],
})
export class PaymentModule implements OnModuleInit {
  constructor(private readonly paymentService: PaymentService) {}

  async onModuleInit() {
    // Inicializar gateways ao iniciar o módulo
    await this.paymentService.initializeGateways();
  }
}
