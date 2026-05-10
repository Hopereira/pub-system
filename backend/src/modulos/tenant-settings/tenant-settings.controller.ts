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
import { TenantSettingsService, ExportType } from './tenant-settings.service';

@ApiTags('Configurações do Tenant')
@ApiBearerAuth()
@Controller('tenant/me')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.ADMIN)
export class TenantSettingsController {
  constructor(private readonly tenantSettingsService: TenantSettingsService) {}

  @Get('export')
  @ApiOperation({ summary: 'Exporta dados do tenant em JSON' })
  @ApiQuery({
    name: 'type',
    enum: ['empresa', 'cardapio', 'operacional', 'all'],
    required: false,
    description: 'Tipo de exportação (padrão: all)',
  })
  @ApiResponse({ status: 200, description: 'Dados exportados com sucesso.' })
  async export(@Request() req: any, @Query('type') type?: ExportType) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    return this.tenantSettingsService.exportTenantData(type ?? 'all', tenantId);
  }

  @Get('media')
  @ApiOperation({ summary: 'Lista todas as mídias do tenant com status de uso' })
  @ApiResponse({ status: 200, description: 'Lista de mídias.' })
  async listMedia(@Request() req: any) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    return this.tenantSettingsService.listMedia(tenantId);
  }

  @Delete('media/:mediaId')
  @ApiOperation({ summary: 'Remove mídia órfã do tenant (somente inUse=false)' })
  @ApiParam({ name: 'mediaId', description: 'ID opaco da mídia (base64url do path GCS)' })
  @ApiResponse({ status: 200, description: 'Mídia removida com sucesso.' })
  @ApiResponse({ status: 403, description: 'Mídia em uso ou de outro tenant.' })
  @ApiResponse({ status: 404, description: 'Mídia não encontrada.' })
  async deleteMedia(@Request() req: any, @Param('mediaId') mediaId: string) {
    const tenantId: string = req.user?.tenantId;
    if (!tenantId) throw new ForbiddenException('Operação indisponível sem contexto de tenant.');
    await this.tenantSettingsService.deleteMedia(mediaId, tenantId);
    return { message: 'Mídia removida com sucesso.' };
  }
}
