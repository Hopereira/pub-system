import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { PedidoAnalyticsService } from './pedido-analytics.service';
import { FiltroRelatorioDto } from './dto/analytics.dto';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { RequireFeature, Feature, FeatureGuard } from '../../common/tenant';
import { normalizeAnalyticsDateFilters } from './analytics-date-filter';

/**
 * PedidoAnalyticsController — Controller canônico para /analytics/pedidos/*
 *
 * 🔒 Requer plano PRO ou superior (Feature.ANALYTICS)
 */
@Controller('analytics/pedidos')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
@RequireFeature(Feature.ANALYTICS)
export class PedidoAnalyticsController {
  constructor(private readonly analyticsService: PedidoAnalyticsService) {}

  /**
   * GET /analytics/pedidos/relatorio-geral
   * Retorna relatório completo com todas as métricas
   * ADMIN e GERENTE podem consultar apenas os dados do próprio tenant.
   */
  @Get('relatorio-geral')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  async getRelatorioGeral(@Query() filtro: FiltroRelatorioDto) {
    return this.analyticsService.gerarRelatorioGeral({
      ...filtro,
      ...normalizeAnalyticsDateFilters(filtro),
    });
  }

  /**
   * GET /analytics/pedidos/tempos
   * Retorna tempos detalhados de pedidos
   * Acessível por ADMIN e GARCOM
   */
  @Get('tempos')
  @Roles(Cargo.ADMIN, Cargo.GARCOM)
  async getTemposPedidos(@Query() filtro: FiltroRelatorioDto) {
    return this.analyticsService.getTemposPedidos({
      ...filtro,
      ...normalizeAnalyticsDateFilters(filtro),
    });
  }
}

