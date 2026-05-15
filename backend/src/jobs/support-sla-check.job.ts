import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupportService } from '../modulos/support/support.service';
import { SentryService } from '../common/monitoring/sentry.service';

@Injectable()
export class SupportSlaCheckJob {
  private readonly logger = new Logger(SupportSlaCheckJob.name);

  constructor(
    @Optional() private readonly supportService?: SupportService,
    @Optional() private readonly sentryService?: SentryService,
  ) {}

  // Roda a cada 15 minutos
  @Cron('*/15 * * * *')
  async checkSla(): Promise<void> {
    if (!this.supportService) {
      return;
    }
    this.logger.log('🔎 Iniciando verificação de SLA de suporte...');
    try {
      await this.supportService.scanSlaTickets();
      this.logger.log('✅ Verificação de SLA concluída');
    } catch (err: any) {
      this.logger.error(`❌ Falha na verificação de SLA: ${err.message}`, err.stack);
      this.sentryService?.captureJobException(err as Error, 'SupportSlaCheckJob');
    }
  }
}
