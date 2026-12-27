import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { RecordCookieConsentDto } from './dto/record-cookie-consent.dto';
import { LegalService } from './legal.service';

@ApiTags('LGPD — Consentimento de Cookies')
@ApiBearerAuth('JWT-auth')
@Controller('legal')
@UseGuards(JwtAuthGuard)
export class CookieConsentController {
  constructor(
    private readonly legalService: LegalService,
    private readonly tenantContext: TenantContextService,
  ) {}

  @Post('cookie-consent')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registra preferências de cookies do usuário autenticado' })
  async record(
    @Body() dto: RecordCookieConsentDto,
    @Req() request: Request & { user?: any },
  ) {
    const user = this.requireTenantUser(request.user);
    return this.legalService.recordCookieConsent({
      tenantId: user.tenantId,
      userId: user.id,
      essential: dto.essential,
      functional: dto.functional,
      analytics: dto.analytics,
      marketing: dto.marketing,
      consentVersion: dto.consentVersion,
      // Nginx appends to X-Forwarded-For, so its first entry can be client supplied.
      // No trusted-proxy boundary is configured in the backend; leave provenance unknown.
      ipAddress: null,
    });
  }

  @Get('cookie-consent')
  @ApiOperation({ summary: 'Consulta as preferências de cookies da conta autenticada' })
  async latest(@Req() request: Request & { user?: any }) {
    const user = this.requireTenantUser(request.user);
    return this.legalService.getLatestCookieConsent({ tenantId: user.tenantId, userId: user.id });
  }

  private requireTenantUser(user: any): { id: string; tenantId: string } {
    const contextTenantId = this.tenantContext.getTenantIdOrNull();
    if (
      !user?.id
      || !user?.tenantId
      || user.cargo === 'SUPER_ADMIN'
      || (contextTenantId && contextTenantId !== user.tenantId)
    ) {
      throw new ForbiddenException('O consentimento deve estar associado ao usuário e tenant autenticados.');
    }

    return { id: user.id, tenantId: user.tenantId };
  }
}
