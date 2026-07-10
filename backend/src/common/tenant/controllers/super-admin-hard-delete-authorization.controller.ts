import { Body, Controller, ForbiddenException, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import {
  AuthorizeHardDeleteDto,
  RevokeHardDeleteAuthorizationDto,
} from '../dto/hard-delete-authorization.dto';
import { SkipRateLimit } from '../guards/tenant-rate-limit.guard';
import { SkipTenantGuard } from '../guards/tenant.guard';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { TenantHardDeleteAuthorizationService } from '../services/tenant-hard-delete-authorization.service';
import { SkipThrottle } from '@nestjs/throttler';

@ApiTags('Super Admin')
@ApiBearerAuth()
@Controller('super-admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminHardDeleteAuthorizationController {
  constructor(
    private readonly hardDeleteAuthorizationService: TenantHardDeleteAuthorizationService,
  ) {}

  private getActor(user: any, req: Request) {
    return {
      id: user.id ?? user.sub ?? '',
      email: user.email ?? '',
      ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? '',
      userAgent: req.headers['user-agent'] ?? '',
    };
  }

  private checkSuperAdmin(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.',
      );
    }
  }

  @Get('tenants/:id/hard-delete/eligibility')
  @ApiOperation({ summary: 'Consulta elegibilidade para autorização temporária de hard delete' })
  @ApiResponse({ status: 200, description: 'Elegibilidade calculada' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getHardDeleteEligibility(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    return this.hardDeleteAuthorizationService.getEligibility(id, this.getActor(user, req));
  }

  @Post('tenants/:id/hard-delete/authorize')
  @ApiOperation({ summary: 'Cria autorização temporária de hard delete para tenant' })
  @ApiResponse({ status: 201, description: 'Autorização criada' })
  @ApiResponse({ status: 400, description: 'Entrada inválida' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tenant não elegível' })
  async authorizeHardDelete(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: AuthorizeHardDeleteDto,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    return this.hardDeleteAuthorizationService.authorizeHardDelete(id, dto, this.getActor(user, req));
  }

  @Post('tenants/:id/hard-delete/revoke')
  @ApiOperation({ summary: 'Revoga autorização temporária ativa de hard delete' })
  @ApiResponse({ status: 201, description: 'Autorização revogada' })
  @ApiResponse({ status: 400, description: 'Não há autorização ativa' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async revokeHardDeleteAuthorization(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: RevokeHardDeleteAuthorizationDto,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    return this.hardDeleteAuthorizationService.revokeAuthorization(id, dto, this.getActor(user, req));
  }
}
