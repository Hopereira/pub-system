import { Controller, ForbiddenException, Get, Param, Query, Request, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { AnalyticsService } from './analytics.service';
import { RequireFeature, Feature, FeatureGuard } from '../../common/tenant';

/**
 * AnalyticsController - Relatórios e métricas avançadas
 * 
 * 🔒 Requer plano PRO ou superior (Feature.ANALYTICS)
 */
@ApiTags('Analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
@RequireFeature(Feature.ANALYTICS)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  private getNormalizedRole(user: any): string {
    return String(user?.cargo || user?.role || '').toUpperCase();
  }

  private assertCanAccessRankingGeral(user: any) {
    const role = this.getNormalizedRole(user);
    if (role !== Cargo.ADMIN && role !== Cargo.GERENTE) {
      throw new ForbiddenException('Apenas administradores e gerentes podem consultar o ranking geral.');
    }
  }

  private assertGarcomCanAccessFuncionario(user: any, funcionarioId: string) {
    if (this.getNormalizedRole(user) === Cargo.GARCOM && user?.id !== funcionarioId) {
      throw new ForbiddenException('Garçom só pode consultar os próprios dados.');
    }
  }

  @Get('garcons/performance')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @ApiOperation({ summary: 'Performance de garçons' })
  @ApiResponse({
    status: 200,
    description: 'Performance carregada com sucesso',
  })
  @ApiQuery({ name: 'dataInicio', required: false, type: String })
  @ApiQuery({ name: 'dataFim', required: false, type: String })
  async getPerformanceGarcons(
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
  ) {
    return this.analyticsService.getPerformanceGarcons({
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
    });
  }

  @Get('ambientes/performance')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @ApiOperation({ summary: 'Performance de ambientes' })
  @ApiResponse({
    status: 200,
    description: 'Performance carregada com sucesso',
  })
  @ApiQuery({ name: 'dataInicio', required: false, type: String })
  @ApiQuery({ name: 'dataFim', required: false, type: String })
  async getPerformanceAmbientes(
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
  ) {
    return this.analyticsService.getPerformanceAmbientes({
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
    });
  }

  @Get('produtos/mais-vendidos')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @ApiOperation({ summary: 'Produtos mais vendidos' })
  @ApiResponse({ status: 200, description: 'Produtos carregados com sucesso' })
  @ApiQuery({ name: 'dataInicio', required: false, type: String })
  @ApiQuery({ name: 'dataFim', required: false, type: String })
  @ApiQuery({ name: 'limite', required: false, type: Number })
  async getProdutosMaisVendidos(
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
    @Query('limite') limite?: string,
  ) {
    return this.analyticsService.getProdutosMaisVendidos({
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
      limite: limite ? parseInt(limite, 10) : 10,
    });
  }

  @Get('garcons/ranking')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @ApiOperation({ summary: 'Ranking de garçons com pontuação e métricas' })
  @ApiResponse({ status: 200, description: 'Ranking gerado com sucesso' })
  @ApiQuery({
    name: 'periodo',
    required: false,
    enum: ['hoje', 'semana', 'mes'],
    description: 'Período do ranking',
  })
  @ApiQuery({
    name: 'ambienteId',
    required: false,
    type: String,
    description: 'Filtrar por ambiente',
  })
  @ApiQuery({
    name: 'limite',
    required: false,
    type: Number,
    description: 'Limite de resultados',
  })
  async getRankingGarcons(
    @Query('periodo') periodo?: 'hoje' | 'semana' | 'mes',
    @Query('ambienteId') ambienteId?: string,
    @Query('limite') limite?: string,
    @Request() req?: any,
  ) {
    this.assertCanAccessRankingGeral(req?.user);

    return this.analyticsService.getRankingGarcons({
      periodo: periodo || 'hoje',
      ambienteId,
      limite: limite ? parseInt(limite, 10) : undefined,
    });
  }

  @Get('garcons/:id/estatisticas')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM)
  @ApiOperation({ summary: 'Estatísticas detalhadas de um garçom' })
  @ApiResponse({
    status: 200,
    description: 'Estatísticas carregadas com sucesso',
  })
  @ApiQuery({
    name: 'periodo',
    required: false,
    enum: ['hoje', 'semana', 'mes'],
    description: 'Período das estatísticas',
  })
  async getEstatisticasGarcom(
    @Param('id') garcomId: string,
    @Query('periodo') periodo?: 'hoje' | 'semana' | 'mes',
    @Request() req?: any,
  ) {
    this.assertGarcomCanAccessFuncionario(req?.user, garcomId);

    return this.analyticsService.getEstatisticasGarcom(garcomId, {
      periodo: periodo || 'hoje',
    });
  }
}
