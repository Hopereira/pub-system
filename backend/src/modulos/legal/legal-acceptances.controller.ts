import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { SubmitLegalAcceptanceDto } from './dto/submit-legal-acceptance.dto';
import { LegalService } from './legal.service';

@ApiTags('LGPD — Aceite Legal')
@ApiBearerAuth('JWT-auth')
@Controller('legal/acceptances')
@UseGuards(JwtAuthGuard)
export class LegalAcceptancesController {
  constructor(
    private readonly legalService: LegalService,
    private readonly tenantContext: TenantContextService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Consulta os aceites legais do usuário autenticado' })
  async getMine(@Req() request: Request & { user?: any }) {
    const user = this.requireTenantUser(request.user);
    return this.legalService.getLatestAcceptances(user.id, user.tenantId);
  }

  @Post()
  @ApiOperation({ summary: 'Registra aceite atual de Termos e Política de Privacidade' })
  async acceptCurrent(
    @Body() dto: SubmitLegalAcceptanceDto,
    @Req() request: Request & { user?: any },
  ) {
    if (!dto.acceptedTerms || !dto.acceptedPrivacy) {
      throw new ForbiddenException('É necessário aceitar os Termos e a Política de Privacidade.');
    }

    const user = this.requireTenantUser(request.user);
    const forwardedFor = request.headers['x-forwarded-for'];
    const ipAddress = (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor)
      ?.split(',')[0]
      ?.trim()
      ?? request.ip
      ?? null;
    const userAgent = request.headers['user-agent'] ?? null;

    return this.legalService.acceptCurrentDocuments({
      tenantId: user.tenantId,
      userId: user.id,
      userEmail: user.email ?? null,
      ipAddress,
      userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent,
    });
  }

  private requireTenantUser(user: any): { id: string; tenantId: string; email?: string } {
    const contextTenantId = this.tenantContext.getTenantIdOrNull();
    if (
      !user?.id
      || !user?.tenantId
      || user.cargo === 'SUPER_ADMIN'
      || (contextTenantId && contextTenantId !== user.tenantId)
    ) {
      throw new ForbiddenException('O aceite deve estar associado ao usuário e tenant autenticados.');
    }

    return { id: user.id, tenantId: user.tenantId, email: user.email };
  }
}

