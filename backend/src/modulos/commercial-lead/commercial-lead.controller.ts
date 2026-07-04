import {
  Controller,
  Get,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  ForbiddenException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SkipRateLimit } from '../../common/tenant/guards/tenant-rate-limit.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { CommercialLeadService } from './commercial-lead.service';
import { UpdateLeadStatusDto } from './dto/update-lead-status.dto';
import { ListLeadsQueryDto } from './dto/list-leads-query.dto';

/**
 * CommercialLeadController — Gerenciamento de leads comerciais.
 *
 * Acesso restrito a SUPER_ADMIN.
 * Não cria lead publicamente — criação ocorre via TenantProvisioningService.
 */
@ApiTags('Commercial Leads')
@ApiBearerAuth()
@Controller('super-admin/leads')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class CommercialLeadController {
  constructor(private readonly leadService: CommercialLeadService) {}

  private checkSuperAdmin(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Acesso negado. Apenas SUPER_ADMIN pode acessar leads comerciais.',
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'Lista leads comerciais com filtros (SUPER_ADMIN)' })
  async findAll(@CurrentUser() user: any, @Query() query: ListLeadsQueryDto) {
    this.checkSuperAdmin(user);
    return this.leadService.findAll(query);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Métricas de leads para dashboard (SUPER_ADMIN)' })
  async getMetrics(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.leadService.getMetrics();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe de um lead (SUPER_ADMIN)' })
  async findOne(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    return this.leadService.findOne(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Atualiza status/nota do lead (SUPER_ADMIN)' })
  async updateStatus(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeadStatusDto,
  ) {
    this.checkSuperAdmin(user);
    return this.leadService.updateStatus(id, dto);
  }
}
