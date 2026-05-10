import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { PedidoAnalyticsService } from './pedido-analytics.service';
import { FiltroRelatorioDto } from './dto/analytics.dto';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { RequireFeature, Feature, FeatureGuard } from '../../common/tenant';

/**
 * PedidoAnalyticsController — Controller CANÔNICO para /analytics/pedidos/*
 *
 * 🔒 Requer plano PRO ou superior (Feature.ANALYTICS)
 *
 * ATENÇÃO: AnalyticsController (@Controller('analytics')) também define
 * as rotas GET pedidos/relatorio-geral e GET pedidos/tempos, gerando conflito.
 * Este é o controller canônico. O AnalyticsController tem os métodos
 * marcados como @deprecated para remoção futura.
 *
 * Ref: docs/integration/frontend-backend-endpoints.md — R-01
 */
@Controller('analytics/pedidos')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
@RequireFeature(Feature.ANALYTICS)
export class PedidoAnalyticsController {
  constructor(private readonly analyticsService: PedidoAnalyticsService) {}

  /**
   * GET /analytics/pedidos/relatorio-geral
   * Retorna relatório completo com todas as métricas
   * Apenas ADMIN
   */
  @Get('relatorio-geral')
  @Roles(Cargo.ADMIN)
  async getRelatorioGeral(@Query() filtro: FiltroRelatorioDto) {
    // Converte strings de data para Date objects
    if (filtro.dataInicio) {
      filtro.dataInicio = new Date(filtro.dataInicio);
    }
    if (filtro.dataFim) {
      filtro.dataFim = new Date(filtro.dataFim);
    }

    return this.analyticsService.gerarRelatorioGeral(filtro);
  }

  /**
   * GET /analytics/pedidos/tempos
   * Retorna tempos detalhados de pedidos
   * Acessível por ADMIN e GARCOM
   */
  @Get('tempos')
  @Roles(Cargo.ADMIN, Cargo.GARCOM)
  async getTemposPedidos(@Query() filtro: FiltroRelatorioDto) {
    if (filtro.dataInicio) {
      filtro.dataInicio = new Date(filtro.dataInicio);
    }
    if (filtro.dataFim) {
      filtro.dataFim = new Date(filtro.dataFim);
    }

    return this.analyticsService.getTemposPedidos(filtro);
  }
}
