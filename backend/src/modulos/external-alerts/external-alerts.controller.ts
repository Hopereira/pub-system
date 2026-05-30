import {
  Controller,
  Post,
  Body,
  Headers,
  Req,
  HttpCode,
  ServiceUnavailableException,
  UnauthorizedException,
  Logger,
  UsePipes,
  ValidationPipe,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Request } from 'express';
import { Public } from '../../auth/decorators/public.decorator';
import { ExternalAlertsService } from './external-alerts.service';
import {
  GithubActionsWebhookDto,
  SentryWebhookDto,
  UptimeWebhookDto,
  SyntheticWebhookDto,
} from './dto/external-alerts.dto';

/**
 * Webhooks externos para GitHub Actions, Sentry, Uptime Monitor e Synthetic Monitor.
 * Todos exigem secret por header específico.
 * Se o secret não estiver configurado → 503 (endpoint não disponível).
 * Se o secret estiver errado → 401.
 * Best-effort: retorna 202 Accepted, processa assincronamente.
 * Payload máximo: 32KB.
 */
@Public()
@Controller('internal/alerts')
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }))
export class ExternalAlertsController {
  private readonly logger = new Logger(ExternalAlertsController.name);

  constructor(private readonly service: ExternalAlertsService) {}

  private validateSecret(envKey: string, received: string | undefined): void {
    const configured = process.env[envKey];
    if (!configured) {
      this.logger.warn(`[ExternalAlerts] ${envKey} não configurado — endpoint indisponível`);
      throw new ServiceUnavailableException('Endpoint não disponível');
    }
    if (!received || received !== configured) {
      throw new UnauthorizedException('Secret inválido');
    }
  }

  private validatePayloadSize(req: Request, body: unknown): void {
    // Verifica Content-Length do HTTP request (body bruto) — captura campos extras removidos pelo whitelist
    const contentLength = parseInt(req.headers['content-length'] ?? '0', 10);
    if (contentLength > 32768) {
      throw new PayloadTooLargeException('Payload excede 32KB');
    }
    // Fallback: verifica também o DTO já filtrado
    const size = JSON.stringify(body).length;
    if (size > 32768) {
      throw new PayloadTooLargeException('Payload excede 32KB');
    }
  }

  @Post('github-actions')
  @HttpCode(202)
  async githubActions(
    @Req() req: Request,
    @Headers('x-internal-secret') secret: string,
    @Body() dto: GithubActionsWebhookDto,
  ) {
    this.validateSecret('INTERNAL_ALERTS_SECRET', secret);
    this.validatePayloadSize(req, dto);
    this.service.handleGithubActions(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('sentry')
  @HttpCode(202)
  async sentry(
    @Req() req: Request,
    @Headers('x-sentry-secret') secret: string,
    @Body() dto: SentryWebhookDto,
  ) {
    this.validateSecret('SENTRY_WEBHOOK_SECRET', secret);
    this.validatePayloadSize(req, dto);
    this.service.handleSentry(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('uptime')
  @HttpCode(202)
  async uptime(
    @Req() req: Request,
    @Headers('x-uptime-secret') secret: string,
    @Body() dto: UptimeWebhookDto,
  ) {
    this.validateSecret('UPTIME_WEBHOOK_SECRET', secret);
    this.validatePayloadSize(req, dto);
    this.service.handleUptime(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('synthetic')
  @HttpCode(202)
  async synthetic(
    @Req() req: Request,
    @Headers('x-synthetic-secret') secret: string,
    @Body() dto: SyntheticWebhookDto,
  ) {
    this.validateSecret('SYNTHETIC_WEBHOOK_SECRET', secret);
    this.validatePayloadSize(req, dto);
    this.service.handleSynthetic(dto).catch(() => {});
    return { accepted: true };
  }
}
