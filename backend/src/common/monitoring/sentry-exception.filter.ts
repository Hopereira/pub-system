import {
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
  Inject,
  Optional,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { AlertService } from './alert.service';
import { ObservabilityEvent } from './events';
import { buildSentryRequestContext } from './sentry.utils';

/**
 * SentryExceptionFilter — Captura exceções e envia para o Sentry
 *
 * Este filter NÃO altera o comportamento padrão de erro do NestJS.
 * Ele apenas intercepta, envia para o Sentry (se disponível), e
 * delega para o filter padrão.
 *
 * Inclui tenantId e user info como contexto extra no evento Sentry.
 */
@Catch()
export class SentryExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(SentryExceptionFilter.name);

  constructor(
    @Optional() @Inject('SENTRY_INIT') private readonly sentry?: any,
    @Optional() @Inject(AlertService) private readonly alertService?: AlertService,
  ) {
    super();
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const httpStatus =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    // Reportar ao Sentry (se inicializado)
    // Nunca envia: Authorization, cookies, body, senha, tokens
    if (this.sentry && exception instanceof Error) {
      const ctx = host.switchToHttp();
      const request = ctx.getRequest();

      // Ignorar erros esperados (4xx)
      const ignoredStatuses = [400, 401, 403, 404, 409, 422, 429];
      if (!ignoredStatuses.includes(httpStatus)) {
        try {
          const { tags, extras } = buildSentryRequestContext(request);

          this.sentry.withScope((scope: any) => {
            // Tags do contexto request/tenant/user (via utils sanitizado)
            Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
            Object.entries(extras).forEach(([k, v]) => scope.setExtra(k, v));

            scope.setTag('status_code', String(httpStatus));
            scope.setTag('version', process.env.npm_package_version || '0.0.1');
            scope.setLevel(httpStatus >= 500 ? 'error' : 'warning');

            this.sentry.captureException(exception);
          });
        } catch (sentryError) {
          this.logger.debug(`Sentry capture failed: ${(sentryError as Error).message}`);
        }
      }
    }

    // Record event for alert threshold evaluation
    if (this.alertService && httpStatus >= 500) {
      const request = host.switchToHttp().getRequest();
      this.alertService.recordEvent(ObservabilityEvent.INTERNAL_SERVER_ERROR, {
        status: httpStatus,
        method: request?.method,
        url: request?.url,
        requestId: request?.requestId || request?.headers?.['x-request-id'],
      });
    }

    // Delegar para o filter padrão do NestJS
    super.catch(exception, host);
  }
}
