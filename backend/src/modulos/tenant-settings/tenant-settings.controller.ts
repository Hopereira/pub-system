import {
  Controller,
  Get,
  Delete,
  Query,
  Param,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiParam,
  ApiResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { TenantSettingsService } from './tenant-settings.service';
import { ExportTenantQueryDto, TenantExportType } from './dto/export-tenant-query.dto';
import { FeatureGuard, RequireFeature } from '../../common/tenant';
import { Feature } from '../../common/tenant/services/plan-features.service';

@ApiTags('Configurações do Tenant')
@ApiBearerAuth()
@Controller('tenant/me')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.ADMIN)
export class TenantSettingsController {
  constructor(private readonly tenantSettingsService: TenantSettingsService) {}

  @Get('export')
  @UseGuards(FeatureGuard)
  @RequireFeature(Feature.BACKUP_EXPORT)
  @ApiOperation({ summary: 'Exporta dados do tenant em JSON' })
  @ApiQuery({
    name: 'type',
    enum: ['empresa', 'cardapio', 'operacional', 'all'],
    required: false,
    description: 'Tipo de exportação (padrão: all)',
  })
  @ApiResponse({ status: 200, description: 'Dados exportados com sucesso.' })
  @ApiResponse({ status: 403, description: 'Feature backup_export não disponível no plano atual.' })
  async export(@Request() req: any, @Query() query: ExportTenantQueryDto) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    return this.tenantSettingsService.exportTenantData(query.type ?? TenantExportType.ALL, tenantId);
  }

  @Get('media')
  @UseGuards(FeatureGuard)
  @RequireFeature(Feature.MEDIA_MANAGER)
  @ApiOperation({ summary: 'Lista todas as mídias do tenant com status de uso' })
  @ApiResponse({ status: 200, description: 'Lista de mídias.' })
  @ApiResponse({ status: 403, description: 'Feature media_manager não disponível no plano atual.' })
  async listMedia(@Request() req: any) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    return this.tenantSettingsService.listMedia(tenantId);
  }

  @Delete('media/:mediaId')
  @UseGuards(FeatureGuard)
  @RequireFeature(Feature.MEDIA_MANAGER)
  @ApiOperation({ summary: 'Remove mídia órfã do tenant (somente inUse=false)' })
  @ApiParam({ name: 'mediaId', description: 'ID opaco da mídia (base64url do path GCS)' })
  @ApiResponse({ status: 200, description: 'Mídia removida com sucesso.' })
  @ApiResponse({ status: 403, description: 'Mídia em uso, de outro tenant ou feature media_manager não disponível.' })
  @ApiResponse({ status: 404, description: 'Mídia não encontrada.' })
  async deleteMedia(@Request() req: any, @Param('mediaId') mediaId: string) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    await this.tenantSettingsService.deleteMedia(mediaId, tenantId);
    return { message: 'Mídia removida com sucesso.' };
  }
}
