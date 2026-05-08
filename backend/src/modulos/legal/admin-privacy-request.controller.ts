import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  ParseIntPipe,
  DefaultValuePipe,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { IsIn, IsString } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { LegalService } from './legal.service';

class UpdatePrivacyRequestStatusDto {
  @IsString()
  @IsIn(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'])
  status: string;
}

@ApiTags('Admin — LGPD')
@ApiBearerAuth('JWT-auth')
@Controller('admin/privacy-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.SUPER_ADMIN, Cargo.ADMIN)
export class AdminPrivacyRequestController {
  constructor(
    private readonly legalService: LegalService,
    private readonly tenantContextService: TenantContextService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Lista solicitações de privacidade',
    description:
      'SUPER_ADMIN vê todas. ADMIN vê apenas do próprio tenant.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    const tenantId = this.tenantContextService.getTenantId();

    const effectiveLimit = Math.min(limit, 100);
    const result = await this.legalService.listPrivacyRequests(
      page,
      effectiveLimit,
      tenantId ?? undefined,
    );

    return {
      data: result.data,
      total: result.total,
      page,
      limit: effectiveLimit,
    };
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Atualiza status de solicitação de privacidade' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePrivacyRequestStatusDto,
  ) {
    const tenantId = this.tenantContextService.getTenantId();
    await this.legalService.updatePrivacyRequestStatus(
      id,
      dto.status,
      tenantId ?? undefined,
    );
    return { success: true, status: dto.status };
  }
}
