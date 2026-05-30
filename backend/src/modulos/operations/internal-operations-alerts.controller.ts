import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  ServiceUnavailableException,
  UnauthorizedException,
  Logger,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Public } from '../../auth/decorators/public.decorator';
import { InternalOperationsAlertsService } from './internal-operations-alerts.service';
import { DeployEventDto, RollbackEventDto, KillSwitchEventDto, SmokeEventDto } from './dto/internal-operations-events.dto';

/**
 * Controller interno para eventos operacionais: deploy, rollback, kill switch, smoke.
 * Autenticado por X-Internal-Secret — nunca exposto publicamente sem secret configurado.
 * Best-effort: retorna 202 Accepted quando processado.
 */
@Public()
@Controller('internal/operations')
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }))
export class InternalOperationsAlertsController {
  private readonly logger = new Logger(InternalOperationsAlertsController.name);

  constructor(private readonly service: InternalOperationsAlertsService) {}

  private validateSecret(secret: string | undefined): void {
    const configured = process.env.INTERNAL_ALERTS_SECRET;
    if (!configured) {
      this.logger.warn('[InternalOps] INTERNAL_ALERTS_SECRET não configurado — endpoint indisponível');
      throw new ServiceUnavailableException('Endpoint não disponível');
    }
    if (!secret || secret !== configured) {
      throw new UnauthorizedException('Secret inválido');
    }
  }

  @Post('deploy-event')
  @HttpCode(202)
  async deployEvent(
    @Headers('x-internal-secret') secret: string,
    @Body() dto: DeployEventDto,
  ) {
    this.validateSecret(secret);
    this.service.handleDeployEvent(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('rollback-event')
  @HttpCode(202)
  async rollbackEvent(
    @Headers('x-internal-secret') secret: string,
    @Body() dto: RollbackEventDto,
  ) {
    this.validateSecret(secret);
    this.service.handleRollbackEvent(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('kill-switch-event')
  @HttpCode(202)
  async killSwitchEvent(
    @Headers('x-internal-secret') secret: string,
    @Body() dto: KillSwitchEventDto,
  ) {
    this.validateSecret(secret);
    this.service.handleKillSwitchEvent(dto).catch(() => {});
    return { accepted: true };
  }

  @Post('smoke-event')
  @HttpCode(202)
  async smokeEvent(
    @Headers('x-internal-secret') secret: string,
    @Body() dto: SmokeEventDto,
  ) {
    this.validateSecret(secret);
    this.service.handleSmokeEvent(dto).catch(() => {});
    return { accepted: true };
  }
}
