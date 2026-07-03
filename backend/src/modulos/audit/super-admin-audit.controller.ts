import {
  Controller,
  Get,
  Param,
  Query,
  ForbiddenException,
  NotFoundException,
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

@ApiTags('Super Admin — Auditoria')
@ApiBearerAuth()
@Controller('super-admin/audit-logs')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminAuditController {
  constructor(private readonly auditService: AuditService) {}

  private checkSA(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
    }
  }

  private parseFilters(query: Record<string, any>): AuditLogFilters {
    return {
      tenantId: query.tenantId || undefined,
      actorEmail: query.actorEmail || undefined,
      action: query.action || undefined,
      entityName: query.entityName || undefined,
      entityId: query.entityId || undefined,
      severity: query.severity || undefined,
      source: query.source || undefined,
      search: query.search || undefined,
      startDate: query.dateFrom ? new Date(query.dateFrom) : undefined,
      endDate: query.dateTo ? new Date(query.dateTo) : undefined,
      page: query.page ? Number(query.page) : 1,
      limit: query.limit ? Math.min(100, Number(query.limit)) : 50,
    };
  }

  @Get()
  @ApiOperation({ summary: 'Lista todos os audit logs (Super Admin)' })
  @ApiQuery({ name: 'tenantId', required: false })
  @ApiQuery({ name: 'actorEmail', required: false })
  @ApiQuery({ name: 'action', required: false })
  @ApiQuery({ name: 'entityName', required: false })
  @ApiQuery({ name: 'entityId', required: false })
  @ApiQuery({ name: 'severity', required: false })
  @ApiQuery({ name: 'source', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listAll(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    this.checkSA(user);
    return this.auditService.findAllForSuperAdmin(this.parseFilters(query));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe de um audit log (Super Admin)' })
  async getOne(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSA(user);
    const log = await this.auditService.getAuditLogById(id);
    if (!log) throw new NotFoundException('Audit log não encontrado');
    return log;
  }
}
