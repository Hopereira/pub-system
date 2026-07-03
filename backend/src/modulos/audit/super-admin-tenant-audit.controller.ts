import {
  Controller,
  Get,
  Param,
  Query,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SkipRateLimit } from '../../common/tenant/guards/tenant-rate-limit.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { AuditService, AuditLogFilters } from './audit.service';

@ApiTags('Super Admin — Auditoria por Tenant')
@ApiBearerAuth()
@Controller('super-admin/tenants')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminTenantAuditController {
  constructor(private readonly auditService: AuditService) {}

  private checkSA(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
    }
  }

  private parseFilters(query: Record<string, any>): Omit<AuditLogFilters, 'tenantId'> {
    return {
      actorEmail: query.actorEmail || undefined,
      action: query.action || undefined,
      entityName: query.entityName || undefined,
      severity: query.severity || undefined,
      source: query.source || undefined,
      search: query.search || undefined,
      startDate: query.dateFrom ? new Date(query.dateFrom) : undefined,
      endDate: query.dateTo ? new Date(query.dateTo) : undefined,
      page: query.page ? Number(query.page) : 1,
      limit: query.limit ? Math.min(100, Number(query.limit)) : 50,
    };
  }

  @Get(':tenantId/audit-logs')
  @ApiOperation({ summary: 'Lista audit logs de um tenant específico (Super Admin)' })
  @ApiQuery({ name: 'actorEmail', required: false })
  @ApiQuery({ name: 'action', required: false })
  @ApiQuery({ name: 'entityName', required: false })
  @ApiQuery({ name: 'severity', required: false })
  @ApiQuery({ name: 'source', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listByTenant(
    @CurrentUser() user: any,
    @Param('tenantId') tenantId: string,
    @Query() query: Record<string, any>,
  ) {
    this.checkSA(user);
    return this.auditService.findByTenantForSuperAdmin(tenantId, this.parseFilters(query));
  }
}
