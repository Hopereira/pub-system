import { Controller, ForbiddenException, Get, Param, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { MedalhaService } from './medalha.service';
import { RequireFeature, FeatureGuard } from '../../common/tenant/guards/feature.guard';
import { Feature } from '../../common/tenant/services/plan-features.service';

/**
 * MedalhaController - Sistema de gamificação com medalhas
 *
 * 🔒 Requer plano PRO ou superior (Feature.MEDALHAS)
 */
@ApiTags('Medalhas')
@ApiBearerAuth()
@Controller('medalhas')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
@RequireFeature(Feature.MEDALHAS)
export class MedalhaController {
  constructor(private readonly medalhaService: MedalhaService) {}

  private getNormalizedRole(user: any): string {
    return String(user?.cargo || user?.role || '').toUpperCase();
  }

  private assertGarcomCanAccessFuncionario(user: any, funcionarioId: string) {
    if (this.getNormalizedRole(user) === Cargo.GARCOM && user?.id !== funcionarioId) {
      throw new ForbiddenException('Garçom só pode consultar as próprias medalhas.');
    }
  }

  private getTenantId(req: any): string {
    const requestTenantId = req?.tenant?.id;
    const userTenantId = req?.user?.tenantId;
    if (requestTenantId && userTenantId && String(requestTenantId).toLowerCase() !== String(userTenantId).toLowerCase()) {
      throw new ForbiddenException('Contexto do tenant inconsistente.');
    }
    const tenantId = requestTenantId || userTenantId;
    if (!tenantId) {
      throw new ForbiddenException('Tenant não identificado.');
    }
    return tenantId;
  }

  // ✅ CORREÇÃO DE SEGURANÇA: Adicionado @Roles
  @Get('garcom/:garcomId')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM)
  @ApiOperation({ summary: 'Listar medalhas conquistadas por um garçom' })
  @ApiResponse({ status: 200, description: 'Lista de medalhas retornada' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Sem permissão' })
  async getMedalhasGarcom(@Param('garcomId') garcomId: string, @Request() req?: any) {
    this.assertGarcomCanAccessFuncionario(req?.user, garcomId);
    return this.medalhaService.getMedalhasGarcom(this.getTenantId(req), garcomId);
  }

  // ✅ CORREÇÃO DE SEGURANÇA: Adicionado @Roles
  @Get('garcom/:garcomId/progresso')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM)
  @ApiOperation({ summary: 'Ver progresso das medalhas de um garçom' })
  @ApiResponse({ status: 200, description: 'Progresso retornado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Sem permissão' })
  async getProgressoMedalhas(@Param('garcomId') garcomId: string, @Request() req?: any) {
    this.assertGarcomCanAccessFuncionario(req?.user, garcomId);
    return this.medalhaService.getProgressoMedalhas(this.getTenantId(req), garcomId);
  }

  // ✅ CORREÇÃO DE SEGURANÇA: Adicionado @Roles
  @Get('garcom/:garcomId/verificar')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM)
  @ApiOperation({ summary: 'Verificar e conceder novas medalhas' })
  @ApiResponse({ status: 200, description: 'Verificação concluída' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Sem permissão' })
  async verificarNovasMedalhas(@Param('garcomId') garcomId: string, @Request() req?: any) {
    this.assertGarcomCanAccessFuncionario(req?.user, garcomId);
    return this.medalhaService.verificarNovasMedalhas(this.getTenantId(req), garcomId);
  }
}
