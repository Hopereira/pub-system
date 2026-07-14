import {
  Controller,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { TenantContextService } from '../tenant-context.service';
import { PlanFeaturesService } from '../services/plan-features.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant, TenantPlano } from '../entities/tenant.entity';

/**
 * PlanFeaturesController - Endpoint para obter features do plano atual
 * 
 * Usado pelo frontend para:
 * - Esconder/mostrar módulos baseado no plano
 * - Mostrar limites atuais
 * - Sugerir upgrade
 */
@ApiTags('Plan Features')
@ApiBearerAuth()
@Controller('plan')
@UseGuards(JwtAuthGuard)
@SkipThrottle()
export class PlanFeaturesController {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly planFeaturesService: PlanFeaturesService,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
  ) {}

  /**
   * Retorna informações do plano atual do tenant
   */
  @Get('features')
  @ApiOperation({ summary: 'Obtém features disponíveis no plano atual' })
  @ApiResponse({ status: 200, description: 'Features retornadas com sucesso' })
  async getFeatures(@Req() request: any) {
    // Obter tenantId do contexto OU do JWT (mesmo fallback usado pelo FeatureGuard)
    let tenantId = this.tenantContext.getTenantIdOrNull();
    if (!tenantId && request?.user?.tenantId) {
      tenantId = request.user.tenantId;
    }

    const user = request?.user;
    const isSuperAdmin = user?.cargo === 'SUPER_ADMIN';

    if (!tenantId) {
      // Apenas SUPER_ADMIN sem tenant vinculado recebe ENTERPRISE (acesso total)
      if (isSuperAdmin) {
        return {
          ...(await this.planFeaturesService.getPlanInfoFromDb('ENTERPRISE')),
          tenantId: null,
          tenantNome: 'Super Admin',
          customLimits: {},
          isSuperAdmin: true,
        };
      }
      // Usuário sem tenant e sem ser SUPER_ADMIN → plano FREE (mais restritivo)
      return {
        ...(await this.planFeaturesService.getPlanInfoFromDb('FREE')),
        tenantId: null,
        tenantNome: null,
        customLimits: {},
        isSuperAdmin: false,
      };
    }

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['id', 'plano', 'nome', 'config'],
    });

    if (!tenant) {
      return this.planFeaturesService.getPlanInfoFromDb('FREE');
    }

    const planInfo = await this.planFeaturesService.getPlanInfoFromDb(tenant.plano);

    return {
      ...planInfo,
      tenantId: tenant.id,
      tenantNome: tenant.nome,
      customLimits: tenant.config || {},
    };
  }

  /**
   * Retorna comparação entre planos para upgrade
   */
  @Get('compare')
  @ApiOperation({ summary: 'Compara planos para upgrade' })
  @ApiResponse({ status: 200, description: 'Comparação retornada com sucesso' })
  async comparePlans(@Req() request: any) {
    const tenantId = this.tenantContext.getTenantIdOrNull() ?? request?.user?.tenantId;

    if (!tenantId) {
      throw new UnauthorizedException({
        code: 'TENANT_NOT_RESOLVED',
        message: 'Não foi possível identificar o tenant autenticado.',
      });
    }

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['plano'],
    });

    if (!tenant) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant autenticado não encontrado.',
      });
    }

    if (!Object.values(TenantPlano).includes(tenant.plano)) {
      throw new InternalServerErrorException({
        code: 'TENANT_PLAN_INVALID',
        message: 'Plano do tenant está inválido.',
      });
    }

    const currentPlano = tenant.plano;
    const planos = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];
    const comparison = await Promise.all(
      planos.map(async (plano) => {
        const planInfo = await this.planFeaturesService.getPlanInfoFromDb(plano);
        const currentPlanInfo = await this.planFeaturesService.getFeaturesFromDb(currentPlano);
        const targetFeatures = planInfo.allFeatures as string[];
        const upgradeFeatures = plano !== currentPlano
          ? targetFeatures.filter((f) => !currentPlanInfo.includes(f as any))
          : [];
        return {
          plano,
          isCurrent: plano === currentPlano,
          ...planInfo,
          upgradeFeatures,
        };
      })
    );

    return {
      currentPlano,
      planos: comparison,
    };
  }
}
