import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { SkipTenantGuard } from '../guards/tenant.guard';
import { SkipRateLimit } from '../guards/tenant-rate-limit.guard';
import {
  EntitlementObservabilityQuery,
  TenantEntitlementObservabilityService,
} from '../services/tenant-entitlement-observability.service';

@ApiTags('Super Admin Entitlements')
@ApiBearerAuth()
@Controller('super-admin/entitlements')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminEntitlementController {
  constructor(
    private readonly observabilityService: TenantEntitlementObservabilityService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Resumo paginado de diagnóstico de entitlement dos tenants' })
  @ApiResponse({ status: 200, description: 'Resumo retornado com sucesso' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getSummary(
    @CurrentUser() user: any,
    @Req() req: Request,
    @Query() query: EntitlementObservabilityQuery,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.getSummary(query, this.getActor(user, req));
  }

  @Get('tenants')
  @ApiOperation({ summary: 'Lista paginada de diagnóstico de entitlement dos tenants' })
  @ApiResponse({ status: 200, description: 'Lista retornada com sucesso' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async listTenants(
    @CurrentUser() user: any,
    @Req() req: Request,
    @Query() query: EntitlementObservabilityQuery,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.listTenantDiagnostics(query, this.getActor(user, req));
  }

  @Get('tenants/:tenantId')
  @ApiOperation({ summary: 'Detalhe de diagnóstico de entitlement de um tenant' })
  @ApiResponse({ status: 200, description: 'Diagnóstico retornado com sucesso' })
  @ApiResponse({ status: 400, description: 'tenantId inválido' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async getTenant(
    @CurrentUser() user: any,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.getTenantDiagnostic(tenantId);
  }

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.',
      );
    }
  }

  private getActor(user: any, req: Request) {
    return {
      id: user?.id ?? user?.sub,
      email: user?.email,
      ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress,
      userAgent: req.headers['user-agent'],
    };
  }
}
