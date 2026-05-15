import { Module, Global, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { SentryExceptionFilter } from './sentry-exception.filter';
import { SentryService } from './sentry.service';

/**
 * SentryModule — Integração com Sentry para error tracking
 *
 * FEATURE FLAGS:
 * - SENTRY_ENABLED=true  — obrigatório para ativar (default: false)
 * - SENTRY_DSN           — obrigatório para ativar
 * - SENTRY_TRACES_SAMPLE_RATE=0 — tracing desativado por padrão
 *
 * Captura:
 * - Exceções 5xx (via SentryExceptionFilter global)
 * - unhandledRejection / uncaughtException (via process handlers)
 * - tenantId, requestId, cargo como tags em cada evento
 * - Usuário (email mascarado, id) quando disponível
 *
 * NÃO captura:
 * - Erros 4xx esperados (400, 401, 403, 404, 409, 422, 429)
 * - Authorization header, cookies, body, senha, tokens
 * - PII (sendDefaultPii: false)
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: 'SENTRY_INIT',
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => {
        const logger = new Logger('SentryModule');
        const enabled = configService.get<string>('SENTRY_ENABLED') === 'true';
        const dsn = configService.get<string>('SENTRY_DSN');

        if (!enabled || !dsn) {
          logger.log(
            `📊 Sentry backend desabilitado (SENTRY_ENABLED=${enabled}, DSN=${dsn ? 'configurado' : 'ausente'})`,
          );
          return null;
        }

        try {
          const Sentry = await import('@sentry/node');
          Sentry.init({
            dsn,
            environment:
              configService.get<string>('SENTRY_ENVIRONMENT') ||
              configService.get<string>('NODE_ENV', 'production'),
            release:
              configService.get<string>('SENTRY_RELEASE') ||
              `pub-system@${process.env.npm_package_version || '0.0.1'}`,
            tracesSampleRate: Number(
              configService.get<string>('SENTRY_TRACES_SAMPLE_RATE') ?? '0',
            ),
            sendDefaultPii: false,
            // Não capturar erros esperados (4xx)
            beforeSend(event, hint) {
              const error = hint?.originalException;
              if (error instanceof Error) {
                const ignoredClasses = [
                  'UnauthorizedException',
                  'ForbiddenException',
                  'BadRequestException',
                  'NotFoundException',
                  'ConflictException',
                  'UnprocessableEntityException',
                  'ThrottlerException',
                ];
                if (ignoredClasses.some((c) => error.constructor?.name === c)) {
                  return null;
                }
              }
              return event;
            },
          });

          // Captura unhandledRejection/uncaughtException sem derrubar o processo
          process.on('unhandledRejection', (reason) => {
            try {
              if (reason instanceof Error) {
                Sentry.captureException(reason, { tags: { source: 'unhandledRejection' } });
              } else {
                Sentry.captureMessage(String(reason), { level: 'error', tags: { source: 'unhandledRejection' } });
              }
            } catch {
              // Sentry nunca pode derrubar o processo
            }
          });

          process.on('uncaughtException', (error) => {
            try {
              Sentry.captureException(error, { tags: { source: 'uncaughtException' } });
            } catch {
              // Sentry nunca pode derrubar o processo
            }
          });

          logger.log(
            `🔍 Sentry backend inicializado (env: ${configService.get('SENTRY_ENVIRONMENT') || configService.get('NODE_ENV')}, tracing: ${configService.get('SENTRY_TRACES_SAMPLE_RATE') ?? 0})`,
          );
          return Sentry;
        } catch (err) {
          logger.warn(`⚠️ Falha ao inicializar Sentry: ${(err as Error).message}`);
          return null;
        }
      },
    },
    {
      provide: APP_FILTER,
      useClass: SentryExceptionFilter,
    },
    SentryService,
  ],
  exports: ['SENTRY_INIT', SentryService],
})
export class SentryModule {}
