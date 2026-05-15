import { Injectable, Inject, Optional, Logger } from '@nestjs/common';
import { buildJobContext, buildWebhookContext } from './sentry.utils';

/**
 * SentryService — Captura de exceções fora do ciclo HTTP.
 *
 * Uso:
 * - Jobs / Cron
 * - Webhook processors
 * - Filas / Processors
 * - Integrações externas
 *
 * Regras de segurança:
 * - Nunca envia payload bruto, assinatura, token, secret
 * - Toda captura usa buildJobContext / buildWebhookContext (sanitizados)
 * - Erro no Sentry nunca propaga para o chamador
 */
@Injectable()
export class SentryService {
  private readonly logger = new Logger(SentryService.name);

  constructor(@Optional() @Inject('SENTRY_INIT') private readonly sentry?: any) {}

  get isEnabled(): boolean {
    return !!this.sentry;
  }

  /**
   * Captura uma exceção de job com contexto seguro.
   */
  captureJobException(
    error: Error,
    jobName: string,
    context?: {
      tenantId?: string;
      attempt?: number;
      queueName?: string;
      requestId?: string;
    },
  ): void {
    if (!this.sentry) return;
    try {
      const tags = buildJobContext(jobName, context);
      this.sentry.withScope((scope: any) => {
        Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
        scope.setTag('source', 'job');
        scope.setLevel('error');
        this.sentry.captureException(error);
      });
    } catch (sentryError) {
      this.logger.debug(`Sentry captureJobException failed: ${(sentryError as Error).message}`);
    }
  }

  /**
   * Captura uma exceção de webhook com contexto seguro.
   * Nunca envia: payload bruto, assinatura, secret, accessToken, dados do cliente.
   */
  captureWebhookException(
    error: Error,
    context: {
      gateway?: string;
      eventType?: string;
      tenantId?: string;
      transactionId?: string;
      status?: string;
    },
  ): void {
    if (!this.sentry) return;
    try {
      const tags = buildWebhookContext(context);
      this.sentry.withScope((scope: any) => {
        Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
        scope.setTag('source', 'webhook');
        scope.setLevel('error');
        this.sentry.captureException(error);
      });
    } catch (sentryError) {
      this.logger.debug(
        `Sentry captureWebhookException failed: ${(sentryError as Error).message}`,
      );
    }
  }

  /**
   * Captura uma mensagem/evento informativo.
   */
  captureMessage(
    message: string,
    level: 'info' | 'warning' | 'error' = 'info',
    tags?: Record<string, string>,
  ): void {
    if (!this.sentry) return;
    try {
      this.sentry.withScope((scope: any) => {
        if (tags) Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
        scope.setLevel(level);
        this.sentry.captureMessage(message);
      });
    } catch (sentryError) {
      this.logger.debug(`Sentry captureMessage failed: ${(sentryError as Error).message}`);
    }
  }
}
