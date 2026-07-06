import {
  Controller,
  Post,
  UseGuards,
  ForbiddenException,
  Logger,
  HttpCode,
  Optional,
  Inject,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SentryService } from '../../common/monitoring/sentry.service';

/**
 * SentryTestController — Endpoint de teste controlado para validar integração Sentry backend.
 *
 * REGRAS DE SEGURANÇA:
 * - Ativado APENAS se SENTRY_TEST_ENDPOINT_ENABLED=true (default: false)
 * - Acesso exclusivo para SUPER_ADMIN
 * - Deve ser desativado/removido após validação em staging
 * - Nunca em produção com SENTRY_TEST_ENDPOINT_ENABLED=true permanente
 */
@Controller()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
export class SentryTestController {
  private readonly logger = new Logger(SentryTestController.name);

  constructor(
    @Optional() private readonly sentryService?: SentryService,
    @Optional() @Inject('SENTRY_INIT') private readonly sentry?: any,
  ) {}

  private checkAccess(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso restrito ao Super Admin');
    }
    if (process.env.SENTRY_TEST_ENDPOINT_ENABLED !== 'true') {
      throw new ForbiddenException(
        'Endpoint de teste Sentry desabilitado. Defina SENTRY_TEST_ENDPOINT_ENABLED=true para ativar.',
      );
    }
  }

  /**
   * POST /super-admin/sentry-test/backend-error
   *
   * Dispara um erro controlado para validar que o Sentry backend está capturando.
   * Captura via SentryService.captureJobException (sem afetar o response).
   */
  @Post('super-admin/sentry-test/backend-error')
  @HttpCode(200)
  triggerTestError(@CurrentUser() user: any) {
    this.checkAccess(user);

    const testError = new Error('Teste Sentry backend Pub System — NestJS');

    this.logger.warn(
      `[SENTRY-TEST] Erro de teste disparado por SUPER_ADMIN: ${user?.email || user?.id}`,
    );

    if (this.sentryService?.isEnabled) {
      this.sentryService.captureJobException(testError, 'SentryTestEndpoint', {
        tenantId: user?.tenantId,
      });
    } else if (this.sentry) {
      try {
        this.sentry.captureException(testError, {
          tags: { source: 'sentry_test_endpoint', triggered_by: 'SUPER_ADMIN' },
        });
      } catch {
        // Sentry nunca pode quebrar o response
      }
    }

    return {
      ok: true,
      message: 'Erro de teste disparado. Verifique Sentry → Issues.',
      sentryEnabled: !!this.sentry,
      hint: 'Busque por "Teste Sentry backend Pub System" no painel Sentry.',
    };
  }
}
