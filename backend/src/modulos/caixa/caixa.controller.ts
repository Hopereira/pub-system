import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CaixaService } from './caixa.service';
import { CreateAberturaCaixaDto } from './dto/create-abertura-caixa.dto';
import { CreateFechamentoCaixaDto } from './dto/create-fechamento-caixa.dto';
import { CreateSangriaDto } from './dto/create-sangria.dto';
import { CreateVendaDto } from './dto/create-venda.dto';
import { CreateSuprimentoDto } from './dto/create-suprimento.dto';
import { FiltroAnalyticsFinanceiroDto } from './dto/filtro-analytics-financeiro.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { FeatureGuard, RequireFeature, Feature } from '../../common/tenant';

@ApiTags('Caixa')
@ApiBearerAuth()
@Controller('caixa')
@UseGuards(JwtAuthGuard, RolesGuard, EmployeeSessionGuard, FeatureGuard)
@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA)
export class CaixaController {
  constructor(private readonly caixaService: CaixaService) {}

  /**
   * POST /caixa/abertura
   * Abre um novo caixa
   */
  @Post('abertura')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Abrir caixa', description: 'Abre um novo caixa com valor inicial' })
  @ApiResponse({ status: 201, description: 'Caixa aberto com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos ou caixa já aberto' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async abrirCaixa(@Body() dto: CreateAberturaCaixaDto, @CurrentUser() currentUser: { id: string; cargo: string }) {
    return await this.caixaService.abrirCaixa(dto, currentUser);
  }

  /**
   * POST /caixa/fechamento
   * Fecha o caixa com conferência de valores
   */
  @Post('fechamento')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Fechar caixa', description: 'Fecha o caixa com conferência de valores e cálculo de diferenças' })
  @ApiResponse({ status: 201, description: 'Caixa fechado com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos ou caixa não encontrado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async fecharCaixa(
    @Body() dto: CreateFechamentoCaixaDto,
    @CurrentUser() currentUser: { id: string; cargo: string },
  ) {
    return await this.caixaService.fecharCaixa(dto, currentUser);
  }

  /**
   * POST /caixa/sangria
   * Registra uma sangria
   */
  @Post('sangria')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar sangria', description: 'Registra uma retirada de dinheiro do caixa (sangria)' })
  @ApiResponse({ status: 201, description: 'Sangria registrada com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async registrarSangria(@Body() dto: CreateSangriaDto) {
    return await this.caixaService.registrarSangria(dto);
  }

  /**
   * POST /caixa/venda
   * Registra uma venda (fechamento de comanda)
   */
  @Post('venda')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar venda', description: 'Registra uma venda no caixa (fechamento de comanda)' })
  @ApiResponse({ status: 201, description: 'Venda registrada com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async registrarVenda(@Body() dto: CreateVendaDto) {
    return await this.caixaService.registrarVenda(dto);
  }

  /**
   * POST /caixa/suprimento
   * Registra um suprimento (entrada de dinheiro)
   */
  @Post('suprimento')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar suprimento', description: 'Registra uma entrada de dinheiro no caixa (suprimento)' })
  @ApiResponse({ status: 201, description: 'Suprimento registrado com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async registrarSuprimento(@Body() dto: CreateSuprimentoDto) {
    return await this.caixaService.registrarSuprimento(dto);
  }

  /**
   * GET /caixa/aberto
   * Busca caixa aberto do funcionário específico ou por turno
   * NOTA: rota estática - deve ficar antes de :aberturaCaixaId
   */
  @Get('aberto')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
  @ApiOperation({ summary: 'Buscar caixa aberto', description: 'Busca caixa aberto por turno ou funcionário' })
  @ApiQuery({ name: 'turnoId', required: false, description: 'ID do turno' })
  @ApiQuery({ name: 'funcionarioId', required: false, description: 'ID do funcionário' })
  @ApiResponse({ status: 200, description: 'Caixa encontrado' })
  @ApiResponse({ status: 404, description: 'Caixa não encontrado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getCaixaAberto(
    @Query('turnoId') turnoId?: string,
    @Query('funcionarioId') funcionarioId?: string,
    @CurrentUser() user?: { id: string; cargo: string },
  ) {
    if (turnoId) {
      // Busca por turno específico
      const caixa = await this.caixaService.getCaixaAberto(turnoId);
      if (!caixa) throw new NotFoundException('Caixa não encontrado');
      if (user?.cargo === Cargo.CAIXA && caixa.funcionarioId !== user.id) {
        throw new ForbiddenException('CAIXA só pode acessar o próprio caixa');
      }
      return caixa;
    } else if (funcionarioId) {
      if (user?.cargo === Cargo.CAIXA && funcionarioId !== user.id) {
        throw new ForbiddenException('CAIXA só pode acessar o próprio caixa');
      }
      // Busca por funcionário específico (isolamento de caixas)
      return await this.caixaService.getCaixaAbertoPorFuncionario(
        funcionarioId,
      );
    } else if (user?.id) {
      // Busca o caixa do funcionário atual
      return await this.caixaService.getCaixaAbertoAtual(user.id);
    } else {
      return null;
    }
  }

  /**
   * GET /caixa/aberto/todos
   * Busca todos os caixas abertos (apenas para admin/gestor)
   * NOTA: rota estática - deve ficar antes de :aberturaCaixaId
   */
  @Get('aberto/todos')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @RequireFeature(Feature.CAIXA_AVANCADO)
  @ApiOperation({ summary: 'Listar todos os caixas abertos', description: 'Lista todos os caixas abertos (apenas admin/gestor)' })
  @ApiResponse({ status: 200, description: 'Lista de caixas abertos' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getTodosCaixasAbertos() {
    return await this.caixaService.getTodosCaixasAbertos();
  }

  /**
   * GET /caixa/historico
   * Busca histórico de fechamentos
   * NOTA: rota estática - deve ficar antes de :aberturaCaixaId
   */
  @Get('historico')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @RequireFeature(Feature.CAIXA_AVANCADO)
  @ApiOperation({ summary: 'Histórico de fechamentos', description: 'Busca histórico de fechamentos de caixa com filtros' })
  @ApiQuery({ name: 'funcionarioId', required: false, description: 'Filtrar por funcionário' })
  @ApiQuery({ name: 'dataInicio', required: false, description: 'Data inicial (YYYY-MM-DD)' })
  @ApiQuery({ name: 'dataFim', required: false, description: 'Data final (YYYY-MM-DD)' })
  @ApiResponse({ status: 200, description: 'Histórico de fechamentos' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getHistoricoFechamentos(
    @Query('funcionarioId') funcionarioId?: string,
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
  ) {
    return await this.caixaService.getHistoricoFechamentos({
      funcionarioId,
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
    });
  }

  /**
   * GET /caixa/relatorio/vendas-por-caixa
   * Relatório consolidado de vendas por caixa (funcionário)
   * ADMIN vê todos os caixas, CAIXA vê apenas o próprio
   * NOTA: rota estática - deve ficar antes de :aberturaCaixaId
   */
  @Get('relatorio/vendas-por-caixa')
  @Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA)
  @RequireFeature(Feature.CAIXA_AVANCADO)
  @ApiOperation({ 
    summary: 'Relatório de vendas por caixa', 
    description: 'Relatório consolidado de vendas agrupado por funcionário (caixa) com filtros de período. ADMIN vê todos, CAIXA vê apenas o próprio.' 
  })
  @ApiQuery({ 
    name: 'periodo', 
    required: false, 
    enum: ['hoje', 'semana', 'mes', 'personalizado'],
    description: 'Período do relatório' 
  })
  @ApiQuery({ name: 'dataInicio', required: false, description: 'Data inicial (YYYY-MM-DD) - apenas para período personalizado' })
  @ApiQuery({ name: 'dataFim', required: false, description: 'Data final (YYYY-MM-DD) - apenas para período personalizado' })
  @ApiQuery({ name: 'funcionarioId', required: false, description: 'ID do funcionário para filtrar (apenas ADMIN pode filtrar por outros)' })
  @ApiResponse({ status: 200, description: 'Relatório de vendas por caixa' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getRelatorioVendasPorCaixa(
    @Query('periodo') periodo?: 'hoje' | 'semana' | 'mes' | 'personalizado',
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
    @Query('funcionarioId') funcionarioId?: string,
    @CurrentUser() user?: { id: string; cargo: string },
  ) {
    const funcionarioIdPermitido = user?.cargo === Cargo.CAIXA ? user.id : funcionarioId;

    return await this.caixaService.getRelatorioVendasPorCaixa({
      periodo,
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
      funcionarioId: funcionarioIdPermitido,
    });
  }

  /**
   * GET /caixa/auditoria/vendas-dashboard
   * AUDITORIA V2: Compara vendas financeiras (caixa) vs pedidos operacionais (criados)
   * Detecta divergências onde dinheiro entrou no caixa vs pedidos criados no período
   * Disponível apenas para ADMIN e GERENTE
   */
  @Get('auditoria/vendas-dashboard')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @RequireFeature(Feature.CAIXA_AVANCADO)
  // NOTA: rota estática - declarada antes de :aberturaCaixaId
  @ApiOperation({
    summary: 'Auditoria V2: Caixa Financeiro vs Pedidos Operacionais',
    description: 'Compara vendas registradas no caixa (movimentações tipo=VENDA) com pedidos criados. Usa MovimentacaoCaixa.data como evento financeiro confiável. Detecta pedidos pagos no período mas criados fora, e vice-versa.',
  })
  @ApiQuery({
    name: 'periodo',
    required: false,
    enum: ['hoje', 'ontem', '7d', '15d', '30d', '90d', 'mes_atual', 'mes_anterior', 'ano_atual', 'personalizado'],
    description: 'Período da auditoria',
  })
  @ApiQuery({ name: 'dataInicio', required: false, description: 'Data inicial (YYYY-MM-DD) - obrigatório se período=personalizado' })
  @ApiQuery({ name: 'dataFim', required: false, description: 'Data final (YYYY-MM-DD) - obrigatório se período=personalizado' })
  @ApiQuery({ name: 'horaInicio', required: false, description: 'Hora inicial (HH:mm) para filtrar movimentações' })
  @ApiQuery({ name: 'horaFim', required: false, description: 'Hora final (HH:mm) para filtrar movimentações' })
  @ApiResponse({ status: 200, description: 'Auditoria V2 concluída com dados de divergência financeira vs operacional' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Acesso negado - apenas ADMIN e GERENTE' })
  async auditoriaVendasDashboard(
    @Query('periodo') periodo?: 'hoje' | 'ontem' | '7d' | '15d' | '30d' | '90d' | 'mes_atual' | 'mes_anterior' | 'ano_atual' | 'personalizado',
    @Query('dataInicio') dataInicio?: string,
    @Query('dataFim') dataFim?: string,
    @Query('horaInicio') horaInicio?: string,
    @Query('horaFim') horaFim?: string,
    @CurrentUser() user?: { tenantId: string },
  ) {
    return await this.caixaService.auditoriaVendasDashboard({
      periodo,
      dataInicio: dataInicio ? new Date(dataInicio) : undefined,
      dataFim: dataFim ? new Date(dataFim) : undefined,
      horaInicio,
      horaFim,
      tenantId: user?.tenantId,
    });
  }

  /**
   * GET /caixa/analytics/resumo
   * Relatório financeiro completo baseado em movimentações de caixa (VENDA)
   * Fonte de verdade para "Vendas Recebidas" - dinheiro que entrou no caixa
   * NOTA: rota estática - declarada antes de :aberturaCaixaId para evitar conflito de rotas
   */
  @Get('analytics/resumo')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  @RequireFeature(Feature.CAIXA_AVANCADO)
  @ApiOperation({
    summary: 'Relatório Financeiro - Vendas Recebidas',
    description: 'Gera relatório financeiro completo baseado em movimentações de caixa do tipo VENDA. Esta é a fonte de verdade para "Vendas Recebidas" (dinheiro que entrou no caixa), diferente de pedidos lançados.',
  })
  @ApiResponse({ status: 200, description: 'Relatório financeiro gerado com sucesso' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Acesso negado - apenas ADMIN e GERENTE' })
  async getAnalyticsResumo(
    @Query() filtros: FiltroAnalyticsFinanceiroDto,
    @CurrentUser() user?: { tenantId: string },
  ) {
    return await this.caixaService.getRelatorioFinanceiroCompleto(
      user?.tenantId || '',
      {
        periodo: filtros.periodo,
        dataInicio: filtros.dataInicio ? new Date(filtros.dataInicio) : undefined,
        dataFim: filtros.dataFim ? new Date(filtros.dataFim) : undefined,
        horaInicio: filtros.horaInicio,
        horaFim: filtros.horaFim,
        formaPagamento: filtros.formaPagamento,
        formasPagamento: filtros.formasPagamento,
        caixaId: filtros.caixaId,
        aberturaCaixaId: filtros.aberturaCaixaId,
        funcionarioId: filtros.funcionarioId,
        garcomId: filtros.garcomId,
        mesaId: filtros.mesaId,
        ambienteId: filtros.ambienteId,
        produtoId: filtros.produtoId,
        categoriaId: filtros.categoriaId,
        comandaId: filtros.comandaId,
        pedidoId: filtros.pedidoId,
        turnoId: filtros.turnoId,
        valorMinimo: filtros.valorMinimo ? parseFloat(filtros.valorMinimo) : undefined,
        valorMaximo: filtros.valorMaximo ? parseFloat(filtros.valorMaximo) : undefined,
        agruparPor: filtros.agruparPor,
        compararComPeriodoAnterior: filtros.compararComPeriodoAnterior === 'true',
        limit: filtros.limit ? parseInt(filtros.limit, 10) : undefined,
      },
    );
  }

  /**
   * GET /caixa/:aberturaCaixaId/resumo
   * Busca resumo completo do caixa
   * NOTA: rota dinâmica - declarada APÓS todas as rotas estáticas
   */
  @Get(':aberturaCaixaId/resumo')
  @ApiOperation({ summary: 'Resumo do caixa', description: 'Busca resumo completo do caixa com movimentações e sangrias' })
  @ApiResponse({ status: 200, description: 'Resumo do caixa' })
  @ApiResponse({ status: 404, description: 'Caixa não encontrado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getResumoCaixa(
    @Param('aberturaCaixaId') aberturaCaixaId: string,
    @CurrentUser() user?: { id: string; cargo: string },
  ) {
    return await this.caixaService.getResumoCaixa(aberturaCaixaId, user);
  }

  /**
   * GET /caixa/:aberturaCaixaId/movimentacoes
   * Busca movimentações do caixa
   * NOTA: rota dinâmica - declarada APÓS todas as rotas estáticas
   */
  @Get(':aberturaCaixaId/movimentacoes')
  @ApiOperation({ summary: 'Movimentações do caixa', description: 'Lista todas as movimentações de um caixa' })
  @ApiResponse({ status: 200, description: 'Lista de movimentações' })
  @ApiResponse({ status: 404, description: 'Caixa não encontrado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getMovimentacoes(
    @Param('aberturaCaixaId') aberturaCaixaId: string,
    @CurrentUser() user?: { id: string; cargo: string },
  ) {
    const resumo = await this.caixaService.getResumoCaixa(aberturaCaixaId, user);
    return resumo.movimentacoes;
  }

  /**
   * GET /caixa/:aberturaCaixaId/sangrias
   * Busca sangrias do caixa
   * NOTA: rota dinâmica - declarada APÓS todas as rotas estáticas
   */
  @Get(':aberturaCaixaId/sangrias')
  @ApiOperation({ summary: 'Sangrias do caixa', description: 'Lista todas as sangrias de um caixa' })
  @ApiResponse({ status: 200, description: 'Lista de sangrias' })
  @ApiResponse({ status: 404, description: 'Caixa não encontrado' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getSangrias(
    @Param('aberturaCaixaId') aberturaCaixaId: string,
    @CurrentUser() user?: { id: string; cargo: string },
  ) {
    const resumo = await this.caixaService.getResumoCaixa(aberturaCaixaId, user);
    return resumo.sangrias;
  }
}
