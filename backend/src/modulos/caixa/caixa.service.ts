import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
  Scope,
} from '@nestjs/common';
import { Between, DataSource, EntityManager, In } from 'typeorm';
import { resolveDateRange, resolvePreviousPeriod, DEFAULT_TIMEZONE } from '../../common/utils/date-timezone.helper';
import { AberturaCaixa, StatusCaixa } from './entities/abertura-caixa.entity';
import { FechamentoCaixa } from './entities/fechamento-caixa.entity';
import { Sangria } from './entities/sangria.entity';
import {
  MovimentacaoCaixa,
  TipoMovimentacao,
  FormaPagamento,
} from './entities/movimentacao-caixa.entity';
import { CreateAberturaCaixaDto } from './dto/create-abertura-caixa.dto';
import { CreateFechamentoCaixaDto } from './dto/create-fechamento-caixa.dto';
import { CreateSangriaDto } from './dto/create-sangria.dto';
import { CreateVendaDto } from './dto/create-venda.dto';
import { PedidosGateway } from '../pedido/pedidos.gateway';
import { AberturaCaixaRepository } from './repositories/abertura-caixa.repository';
import { FechamentoCaixaRepository } from './repositories/fechamento-caixa.repository';
import { SangriaRepository } from './repositories/sangria.repository';
import { MovimentacaoCaixaRepository } from './repositories/movimentacao-caixa.repository';
import { TurnoRepository } from '../turno/turno.repository';
import { ComandaRepository } from '../comanda/comanda.repository';

@Injectable({ scope: Scope.REQUEST })
export class CaixaService {
  private readonly logger = new Logger(CaixaService.name);

  constructor(
    private aberturaRepository: AberturaCaixaRepository,
    private fechamentoRepository: FechamentoCaixaRepository,
    private sangriaRepository: SangriaRepository,
    private movimentacaoRepository: MovimentacaoCaixaRepository,
    private turnoRepository: TurnoRepository,
    private pedidosGateway: PedidosGateway,
    private comandaRepository: ComandaRepository,
    private dataSource: DataSource,
  ) {}

  /**
   * Abre um novo caixa.
   * ADMIN/GERENTE podem abrir sem turnoFuncionarioId — turno é opcional para esses cargos.
   */
  async abrirCaixa(
    dto: CreateAberturaCaixaDto,
    currentUser?: { id: string; cargo: string },
  ): Promise<AberturaCaixa> {
    const CARGOS_SEM_TURNO = ['ADMIN', 'GERENTE', 'SUPER_ADMIN'];
    const isAdminOuGerente =
      currentUser && CARGOS_SEM_TURNO.includes(currentUser.cargo);

    let funcionarioId: string;

    if (dto.turnoFuncionarioId) {
      // Fluxo normal: valida turno
      const turno = await this.turnoRepository.findOne({
        where: { id: dto.turnoFuncionarioId },
        relations: ['funcionario'],
      });

      if (!turno) {
        throw new NotFoundException('Turno não encontrado');
      }

      if (!turno.ativo || turno.checkOut) {
        throw new BadRequestException('Turno não está ativo');
      }

      // Verifica se já existe caixa aberto para este turno
      const caixaAberto = await this.aberturaRepository.findOne({
        where: {
          turnoFuncionarioId: dto.turnoFuncionarioId,
          status: StatusCaixa.ABERTO,
        },
      });

      if (caixaAberto) {
        throw new BadRequestException(
          'Já existe um caixa aberto para este turno',
        );
      }

      funcionarioId = turno.funcionarioId;

      this.logger.log(
        `💰 Caixa aberto | Funcionário: ${turno.funcionario?.nome ?? turno.funcionarioId} | Valor inicial: R$ ${dto.valorInicial.toFixed(2)}`,
      );
    } else if (isAdminOuGerente && currentUser) {
      // Fluxo ADMIN/GERENTE sem turno: usa funcionarioId do JWT
      funcionarioId = currentUser.id;

      // Verifica se já tem caixa aberto para este funcionário
      const caixaAberto = await this.aberturaRepository.findOne({
        where: {
          funcionarioId,
          status: StatusCaixa.ABERTO,
        },
      });

      if (caixaAberto) {
        throw new BadRequestException(
          'Já existe um caixa aberto para este funcionário',
        );
      }

      this.logger.log(
        `💰 Caixa aberto (sem turno) | Funcionário: ${funcionarioId} | Cargo: ${currentUser.cargo} | Valor inicial: R$ ${dto.valorInicial.toFixed(2)}`,
      );
    } else {
      throw new BadRequestException(
        'turnoFuncionarioId é obrigatório para este cargo',
      );
    }

    // Cria abertura de caixa
    const abertura = this.aberturaRepository.create({
      turnoFuncionarioId: dto.turnoFuncionarioId ?? null,
      funcionarioId,
      dataAbertura: new Date(),
      horaAbertura: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
      valorInicial: dto.valorInicial,
      observacao: dto.observacao,
      status: StatusCaixa.ABERTO,
    });

    const aberturaSalva = await this.aberturaRepository.save(abertura);

    // Registra movimentação de abertura
    await this.registrarMovimentacao({
      aberturaCaixaId: aberturaSalva.id,
      tipo: TipoMovimentacao.ABERTURA,
      valor: dto.valorInicial,
      descricao: `Abertura de caixa - Valor inicial: R$ ${dto.valorInicial.toFixed(2)}`,
      funcionarioId,
    });

    return aberturaSalva;
  }

  /**
   * Fecha o caixa com conferência de valores
   */
  async fecharCaixa(
    dto: CreateFechamentoCaixaDto,
    currentUser: { id: string; cargo: string },
  ): Promise<FechamentoCaixa> {
    if (!currentUser?.id || !currentUser.cargo) {
      throw new ForbiddenException('Usuário autenticado inválido para fechar o caixa');
    }

    // Busca abertura de caixa
    const abertura = await this.aberturaRepository.findOne({
      where: { id: dto.aberturaCaixaId },
    });

    if (!abertura) {
      throw new NotFoundException('Abertura de caixa não encontrada');
    }

    if (currentUser.cargo === 'CAIXA' && abertura.funcionarioId !== currentUser.id) {
      throw new ForbiddenException('CAIXA só pode fechar o próprio caixa');
    }

    if (abertura.status !== StatusCaixa.ABERTO) {
      throw new BadRequestException('Caixa não está aberto');
    }

    // Calcula valores esperados por forma de pagamento
    const [movimentacoes, suprimentos, sangrias] = await Promise.all([
      this.movimentacaoRepository.find({
        where: { aberturaCaixaId: abertura.id, tipo: TipoMovimentacao.VENDA },
      }),
      this.movimentacaoRepository.find({
        where: {
          aberturaCaixaId: abertura.id,
          tipo: TipoMovimentacao.SUPRIMENTO,
        },
      }),
      this.sangriaRepository.find({
        where: { aberturaCaixaId: abertura.id },
      }),
    ]);

    // Validação: Não permite fechar caixa sem nenhuma movimentação
    // (exceto se forçar fechamento via flag)
    if (movimentacoes.length === 0 && sangrias.length === 0 && !dto.forcarFechamento) {
      throw new BadRequestException(
        'Não é possível fechar o caixa sem movimentações. ' +
        'Se deseja fechar mesmo assim, marque a opção "Forçar fechamento".'
      );
    }

    const valoresEsperados = this.calcularValoresEsperados(movimentacoes);

    const totalSangrias = sangrias.reduce((acc, s) => acc + Number(s.valor), 0);
    const totalSuprimentos = suprimentos.reduce(
      (acc, suprimento) => acc + Number(suprimento.valor),
      0,
    );
    const totalVendasDinheiro = valoresEsperados.dinheiro;
    valoresEsperados.dinheiro =
      Number(abertura.valorInicial ?? 0) +
      totalVendasDinheiro +
      totalSuprimentos -
      totalSangrias;

    // Calcula valores informados
    const valorInformadoTotal =
      Number(dto.valorInformadoDinheiro) +
      Number(dto.valorInformadoPix) +
      Number(dto.valorInformadoDebito) +
      Number(dto.valorInformadoCredito) +
      Number(dto.valorInformadoValeRefeicao) +
      Number(dto.valorInformadoValeAlimentacao);

    // Calcula diferenças
    const diferencaDinheiro =
      Number(dto.valorInformadoDinheiro) - valoresEsperados.dinheiro;
    const diferencaPix = Number(dto.valorInformadoPix) - valoresEsperados.pix;
    const diferencaDebito =
      Number(dto.valorInformadoDebito) - valoresEsperados.debito;
    const diferencaCredito =
      Number(dto.valorInformadoCredito) - valoresEsperados.credito;
    const diferencaValeRefeicao =
      Number(dto.valorInformadoValeRefeicao) - valoresEsperados.valeRefeicao;
    const diferencaValeAlimentacao =
      Number(dto.valorInformadoValeAlimentacao) -
      valoresEsperados.valeAlimentacao;
    const diferencaTotal =
      diferencaDinheiro +
      diferencaPix +
      diferencaDebito +
      diferencaCredito +
      diferencaValeRefeicao +
      diferencaValeAlimentacao;

    // Calcula estatísticas
    const vendas = movimentacoes.length;
    const totalVendas = valoresEsperados.total;
    const ticketMedio = vendas > 0 ? totalVendas / vendas : 0;

    // Cria fechamento
    const fechamento = this.fechamentoRepository.create({
      aberturaCaixaId: abertura.id,
      turnoFuncionarioId: abertura.turnoFuncionarioId,
      funcionarioId: abertura.funcionarioId,
      dataFechamento: new Date(),
      horaFechamento: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
      // Valores esperados
      valorEsperadoDinheiro: valoresEsperados.dinheiro,
      valorEsperadoPix: valoresEsperados.pix,
      valorEsperadoDebito: valoresEsperados.debito,
      valorEsperadoCredito: valoresEsperados.credito,
      valorEsperadoValeRefeicao: valoresEsperados.valeRefeicao,
      valorEsperadoValeAlimentacao: valoresEsperados.valeAlimentacao,
      // Keep this field as gross sales for existing history/report consumers.
      // Cash flow adjustments are reflected in the tender expectations/deltas.
      valorEsperadoTotal: valoresEsperados.total,
      // Valores informados
      valorInformadoDinheiro: dto.valorInformadoDinheiro,
      valorInformadoPix: dto.valorInformadoPix,
      valorInformadoDebito: dto.valorInformadoDebito,
      valorInformadoCredito: dto.valorInformadoCredito,
      valorInformadoValeRefeicao: dto.valorInformadoValeRefeicao,
      valorInformadoValeAlimentacao: dto.valorInformadoValeAlimentacao,
      valorInformadoTotal: valorInformadoTotal,
      // Diferenças
      diferencaDinheiro,
      diferencaPix,
      diferencaDebito,
      diferencaCredito,
      diferencaValeRefeicao,
      diferencaValeAlimentacao,
      diferencaTotal,
      // Estatísticas
      totalSangrias,
      quantidadeSangrias: sangrias.length,
      quantidadeVendas: vendas,
      quantidadeComandasFechadas: vendas, // TODO: Ajustar quando integrar com comandas
      ticketMedio,
      observacao: dto.observacao,
      status: StatusCaixa.FECHADO,
    });

    const fechamentoSalvo = await this.fechamentoRepository.save(fechamento);

    // Atualiza status da abertura
    abertura.status = StatusCaixa.FECHADO;
    await this.aberturaRepository.save(abertura);

    // Registra movimentação de fechamento
    await this.registrarMovimentacao({
      aberturaCaixaId: abertura.id,
      tipo: TipoMovimentacao.FECHAMENTO,
      valor: valorInformadoTotal,
      descricao: `Fechamento de caixa - Diferença: R$ ${diferencaTotal.toFixed(2)}`,
      funcionarioId: abertura.funcionarioId,
    });

    this.logger.log(
      `🔐 Caixa fechado | Total: R$ ${valorInformadoTotal.toFixed(2)} | Diferença: R$ ${diferencaTotal.toFixed(2)}`,
    );

    return fechamentoSalvo;
  }

  /**
   * Registra uma sangria
   */
  async registrarSangria(dto: CreateSangriaDto): Promise<Sangria> {
    // Busca abertura de caixa
    const abertura = await this.aberturaRepository.findOne({
      where: { id: dto.aberturaCaixaId },
    });

    if (!abertura) {
      throw new NotFoundException('Abertura de caixa não encontrada');
    }

    if (abertura.status !== StatusCaixa.ABERTO) {
      throw new BadRequestException('Caixa não está aberto');
    }

    // Valida se valor da sangria não excede o saldo disponível
    const saldoAtual = await this.calcularSaldoAtual(abertura.id);

    if (dto.valor > saldoAtual) {
      throw new BadRequestException(
        `Valor da sangria (R$ ${dto.valor.toFixed(2)}) excede o saldo disponível (R$ ${saldoAtual.toFixed(2)})`,
      );
    }

    // Cria sangria
    const sangria = this.sangriaRepository.create({
      aberturaCaixaId: dto.aberturaCaixaId,
      turnoFuncionarioId: abertura.turnoFuncionarioId,
      funcionarioId: abertura.funcionarioId,
      dataSangria: new Date(),
      horaSangria: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
      valor: dto.valor,
      motivo: dto.motivo,
      observacao: dto.observacao,
      autorizadoPor: dto.autorizadoPor,
    });

    const sangriaSalva = await this.sangriaRepository.save(sangria);

    // Registra movimentação
    await this.registrarMovimentacao({
      aberturaCaixaId: abertura.id,
      tipo: TipoMovimentacao.SANGRIA,
      valor: dto.valor,
      descricao: `Sangria: ${dto.motivo}`,
      funcionarioId: abertura.funcionarioId,
    });

    this.logger.log(
      `💸 Sangria registrada | Valor: R$ ${dto.valor.toFixed(2)} | Motivo: ${dto.motivo}`,
    );

    // Emitir evento WebSocket para atualizar caixa em tempo real
    this.pedidosGateway.emitCaixaAtualizado(abertura.id, abertura.tenantId);

    return sangriaSalva;
  }

  /**
   * Registra um suprimento (entrada de dinheiro no caixa)
   */
  async registrarSuprimento(dto: {
    aberturaCaixaId: string;
    valor: number;
    motivo?: string;
  }): Promise<MovimentacaoCaixa> {
    const abertura = await this.aberturaRepository.findOne({
      where: { id: dto.aberturaCaixaId },
    });

    if (!abertura) {
      throw new NotFoundException('Abertura de caixa não encontrada');
    }

    if (abertura.status !== StatusCaixa.ABERTO) {
      throw new BadRequestException('Caixa não está aberto');
    }

    // Registra movimentação de suprimento
    const movimentacao = await this.registrarMovimentacao({
      aberturaCaixaId: abertura.id,
      tipo: TipoMovimentacao.SUPRIMENTO,
      formaPagamento: FormaPagamento.DINHEIRO,
      valor: dto.valor,
      descricao: dto.motivo || 'Suprimento de caixa',
      funcionarioId: abertura.funcionarioId,
    });

    this.logger.log(
      `💵 Suprimento registrado | Valor: R$ ${dto.valor.toFixed(2)} | Motivo: ${dto.motivo || 'Não informado'}`,
    );

    // Emitir evento WebSocket para atualizar caixa em tempo real
    this.pedidosGateway.emitCaixaAtualizado(abertura.id, abertura.tenantId);

    return movimentacao;
  }

  /**
   * Registra uma venda (fechamento de comanda)
   */
  async registrarVenda(
    dto: CreateVendaDto,
    transactional?: { manager: EntityManager; tenantId: string },
  ): Promise<MovimentacaoCaixa> {
    // Busca abertura de caixa
    const abertura = transactional
      ? await transactional.manager.findOne(AberturaCaixa, {
          where: {
            id: dto.aberturaCaixaId,
            tenantId: transactional.tenantId,
          },
          lock: { mode: 'pessimistic_write' },
        })
      : await this.aberturaRepository.findOne({
          where: { id: dto.aberturaCaixaId },
        });

    if (!abertura) {
      throw new NotFoundException('Abertura de caixa não encontrada');
    }

    if (abertura.status !== StatusCaixa.ABERTO) {
      throw new BadRequestException('Caixa não está aberto');
    }

    // Mapeia forma de pagamento do DTO para a entidade
    const formaPagamentoMap: Record<string, FormaPagamento> = {
      DINHEIRO: FormaPagamento.DINHEIRO,
      PIX: FormaPagamento.PIX,
      DEBITO: FormaPagamento.DEBITO,
      CREDITO: FormaPagamento.CREDITO,
      VALE_REFEICAO: FormaPagamento.VALE_REFEICAO,
      VALE_ALIMENTACAO: FormaPagamento.VALE_ALIMENTACAO,
    };

    const formaPagamento = formaPagamentoMap[dto.formaPagamento];

    if (!formaPagamento) {
      throw new BadRequestException('Forma de pagamento inválida');
    }

    // Registra movimentação de venda
    const movementData = {
      aberturaCaixaId: abertura.id,
      tipo: TipoMovimentacao.VENDA,
      formaPagamento: formaPagamento,
      valor: dto.valor,
      descricao:
        dto.descricao ||
        `Venda - Comanda ${dto.comandaNumero || dto.comandaId}`,
      funcionarioId: abertura.funcionarioId,
      comandaId: dto.comandaId,
    };
    const movimentacao = transactional
      ? await transactional.manager.save(
          MovimentacaoCaixa,
          transactional.manager.create(MovimentacaoCaixa, {
            ...movementData,
            tenantId: transactional.tenantId,
            data: new Date(),
            hora: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
          }),
        )
      : await this.registrarMovimentacao(movementData);

    this.logger.log(
      `💰 Venda registrada | Valor: R$ ${dto.valor.toFixed(2)} | Forma: ${dto.formaPagamento} | Comanda: ${dto.comandaNumero || dto.comandaId}`,
    );

    // Emitir evento WebSocket para atualizar caixa em tempo real
    if (!transactional) {
      this.pedidosGateway.emitCaixaAtualizado(abertura.id, abertura.tenantId);
    }

    return movimentacao;
  }

  /**
   * Busca caixa aberto por turno
   */
  async getCaixaAberto(
    turnoFuncionarioId: string,
  ): Promise<AberturaCaixa | null> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(turnoFuncionarioId)) {
      return null;
    }
    return await this.aberturaRepository.findOne({
      where: {
        turnoFuncionarioId,
        status: StatusCaixa.ABERTO,
      },
    });
  }

  /**
   * Busca caixa aberto do funcionário específico
   */
  async getCaixaAbertoPorFuncionario(
    funcionarioId: string,
  ): Promise<AberturaCaixa | null> {
    return await this.aberturaRepository.findOne({
      where: {
        funcionarioId,
        status: StatusCaixa.ABERTO,
      },
      relations: ['funcionario'],
      order: {
        dataAbertura: 'DESC',
        horaAbertura: 'DESC',
      },
    });
  }

  /**
   * Busca todos os caixas abertos (apenas para admin/gestor)
   */
  async getTodosCaixasAbertos(): Promise<AberturaCaixa[]> {
    return await this.aberturaRepository.find({
      where: {
        status: StatusCaixa.ABERTO,
      },
      relations: ['funcionario'],
      order: {
        dataAbertura: 'DESC',
        horaAbertura: 'DESC',
      },
    });
  }

  /**
   * Busca o caixa aberto do funcionário específico (para fechamento de comandas)
   * Cada operador só pode usar seu próprio caixa
   * @param funcionarioId - ID do funcionário logado
   */
  async getCaixaAbertoAtual(funcionarioId: string): Promise<AberturaCaixa | null> {
    if (!funcionarioId) {
      this.logger.warn('⚠️ getCaixaAbertoAtual chamado sem funcionarioId');
      return null;
    }

    return await this.aberturaRepository.findOne({
      where: {
        funcionarioId,
        status: StatusCaixa.ABERTO,
      },
      relations: ['funcionario'],
      order: {
        dataAbertura: 'DESC',
        horaAbertura: 'DESC',
      },
    });
  }

  /**
   * Busca resumo do caixa
   */
  async getResumoCaixa(
    aberturaCaixaId: string,
    currentUser?: { id: string; cargo: string },
  ) {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(aberturaCaixaId)) {
      throw new NotFoundException('Caixa não encontrado');
    }
    const abertura = await this.aberturaRepository.findOne({
      where: { id: aberturaCaixaId },
      relations: ['funcionario'],
    });

    if (!abertura) {
      throw new NotFoundException('Caixa não encontrado');
    }

    if (currentUser?.cargo === 'CAIXA' && abertura.funcionarioId !== currentUser.id) {
      throw new ForbiddenException('CAIXA só pode acessar o próprio caixa');
    }

    const movimentacoes = await this.movimentacaoRepository.find({
      where: { aberturaCaixaId },
      relations: ['funcionario'],
    });

    const sangrias = await this.sangriaRepository.find({
      where: { aberturaCaixaId },
      relations: ['funcionario'],
    });

    const fechamento = await this.fechamentoRepository.findOne({
      where: { aberturaCaixaId },
      relations: ['funcionario'],
    });

    const vendas = movimentacoes.filter(
      (m) => m.tipo === TipoMovimentacao.VENDA,
    );
    const suprimentos = movimentacoes.filter(
      (m) => m.tipo === TipoMovimentacao.SUPRIMENTO || m.tipo === TipoMovimentacao.ABERTURA,
    );
    const totalVendas = vendas.reduce((acc, v) => acc + Number(v.valor), 0);
    const totalSangrias = sangrias.reduce((acc, s) => acc + Number(s.valor), 0);
    const totalSuprimentos = suprimentos.reduce((acc, s) => acc + Number(s.valor), 0);
    const saldoFinal = totalSuprimentos + totalVendas - totalSangrias;

    const resumoPorFormaPagamento = this.agruparPorFormaPagamento(vendas);

    return {
      abertura,
      fechamento,
      movimentacoes,
      sangrias,
      suprimentos,
      resumoPorFormaPagamento,
      totalVendas,
      totalSangrias,
      totalSuprimentos,
      saldoFinal,
    };
  }

  /**
   * Busca histórico de fechamentos
   */
  async getHistoricoFechamentos(params?: {
    funcionarioId?: string;
    dataInicio?: Date;
    dataFim?: Date;
  }) {
    const query = this.fechamentoRepository.createQueryBuilder('fechamento');

    if (params?.funcionarioId) {
      query.andWhere('fechamento.funcionarioId = :funcionarioId', {
        funcionarioId: params.funcionarioId,
      });
    }

    if (params?.dataInicio) {
      query.andWhere('fechamento.dataFechamento >= :dataInicio', {
        dataInicio: params.dataInicio,
      });
    }

    if (params?.dataFim) {
      query.andWhere('fechamento.dataFechamento <= :dataFim', {
        dataFim: params.dataFim,
      });
    }

    query.leftJoinAndSelect('fechamento.funcionario', 'funcionario');
    query.leftJoinAndSelect('fechamento.aberturaCaixa', 'abertura');
    query.orderBy('fechamento.dataFechamento', 'DESC');
    query.addOrderBy('fechamento.horaFechamento', 'DESC');

    return await query.getMany();
  }

  /**
   * Relatório consolidado de vendas por caixa (funcionário)
   * Agrupa vendas por funcionário com totais e filtros de período
   * @param funcionarioId - Se informado, filtra apenas vendas deste funcionário
   */
  async getRelatorioVendasPorCaixa(params?: {
    periodo?: 'hoje' | 'semana' | 'mes' | 'personalizado';
    dataInicio?: Date;
    dataFim?: Date;
    funcionarioId?: string;
  }) {
    // Calcula datas baseado no período
    let dataInicio: Date;
    let dataFim: Date = new Date();
    dataFim.setHours(23, 59, 59, 999);

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    switch (params?.periodo) {
      case 'semana':
        // Início da semana (domingo)
        dataInicio = new Date(hoje);
        dataInicio.setDate(hoje.getDate() - hoje.getDay());
        break;
      case 'mes':
        // Início do mês
        dataInicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
        break;
      case 'personalizado':
        dataInicio = params?.dataInicio || hoje;
        dataFim = params?.dataFim || dataFim;
        break;
      case 'hoje':
      default:
        dataInicio = hoje;
        break;
    }

    // Busca todas as movimentações de venda no período
    const query = this.movimentacaoRepository
      .createQueryBuilder('mov')
      .leftJoinAndSelect('mov.funcionario', 'funcionario')
      .leftJoinAndSelect('mov.aberturaCaixa', 'abertura')
      .andWhere('mov.tipo = :tipo', { tipo: TipoMovimentacao.VENDA })
      .andWhere('mov.data >= :dataInicio', { dataInicio })
      .andWhere('mov.data <= :dataFim', { dataFim });

    // Filtro por funcionário específico (para caixas não-admin)
    if (params?.funcionarioId) {
      query.andWhere('mov.funcionarioId = :funcionarioId', {
        funcionarioId: params.funcionarioId,
      });
    }

    const movimentacoes = await query.getMany();

    // Agrupa por funcionário
    const vendasPorFuncionario = new Map<
      string,
      {
        funcionarioId: string;
        funcionarioNome: string;
        totalVendas: number;
        quantidadeVendas: number;
        porFormaPagamento: Record<string, { valor: number; quantidade: number }>;
      }
    >();

    movimentacoes.forEach((mov) => {
      const funcionarioId = mov.funcionarioId;
      const funcionarioNome = mov.funcionario?.nome || 'Não identificado';

      if (!vendasPorFuncionario.has(funcionarioId)) {
        vendasPorFuncionario.set(funcionarioId, {
          funcionarioId,
          funcionarioNome,
          totalVendas: 0,
          quantidadeVendas: 0,
          porFormaPagamento: {},
        });
      }

      const dados = vendasPorFuncionario.get(funcionarioId)!;
      dados.totalVendas += Number(mov.valor);
      dados.quantidadeVendas += 1;

      // Agrupa por forma de pagamento
      const forma = mov.formaPagamento || 'OUTROS';
      if (!dados.porFormaPagamento[forma]) {
        dados.porFormaPagamento[forma] = { valor: 0, quantidade: 0 };
      }
      dados.porFormaPagamento[forma].valor += Number(mov.valor);
      dados.porFormaPagamento[forma].quantidade += 1;
    });

    // Converte para array e ordena por total de vendas (maior primeiro)
    const caixas = Array.from(vendasPorFuncionario.values()).sort(
      (a, b) => b.totalVendas - a.totalVendas,
    );

    // Calcula totais gerais
    const totalGeral = caixas.reduce((acc, c) => acc + c.totalVendas, 0);
    const quantidadeTotal = caixas.reduce((acc, c) => acc + c.quantidadeVendas, 0);

    // Agrupa totais por forma de pagamento
    const totalPorFormaPagamento: Record<string, { valor: number; quantidade: number }> = {};
    caixas.forEach((caixa) => {
      Object.entries(caixa.porFormaPagamento).forEach(([forma, dados]) => {
        if (!totalPorFormaPagamento[forma]) {
          totalPorFormaPagamento[forma] = { valor: 0, quantidade: 0 };
        }
        totalPorFormaPagamento[forma].valor += dados.valor;
        totalPorFormaPagamento[forma].quantidade += dados.quantidade;
      });
    });

    return {
      periodo: {
        tipo: params?.periodo || 'hoje',
        dataInicio,
        dataFim,
      },
      caixas,
      resumo: {
        totalGeral,
        quantidadeTotal,
        ticketMedio: quantidadeTotal > 0 ? totalGeral / quantidadeTotal : 0,
        quantidadeCaixas: caixas.length,
        porFormaPagamento: totalPorFormaPagamento,
      },
    };
  }

  // Métodos auxiliares privados

  private async registrarMovimentacao(data: {
    aberturaCaixaId: string;
    tipo: TipoMovimentacao;
    valor: number;
    descricao: string;
    funcionarioId: string;
    formaPagamento?: FormaPagamento;
    comandaId?: string;
    comandaNumero?: string;
  }) {
    const movimentacao = this.movimentacaoRepository.create({
      ...data,
      data: new Date(),
      hora: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
    });

    return await this.movimentacaoRepository.save(movimentacao);
  }

  private calcularValoresEsperados(movimentacoes: MovimentacaoCaixa[]) {
    const valores = {
      dinheiro: 0,
      pix: 0,
      debito: 0,
      credito: 0,
      valeRefeicao: 0,
      valeAlimentacao: 0,
      total: 0,
    };

    movimentacoes.forEach((mov) => {
      const valor = Number(mov.valor);
      valores.total += valor;

      switch (mov.formaPagamento) {
        case FormaPagamento.DINHEIRO:
          valores.dinheiro += valor;
          break;
        case FormaPagamento.PIX:
          valores.pix += valor;
          break;
        case FormaPagamento.DEBITO:
          valores.debito += valor;
          break;
        case FormaPagamento.CREDITO:
          valores.credito += valor;
          break;
        case FormaPagamento.VALE_REFEICAO:
          valores.valeRefeicao += valor;
          break;
        case FormaPagamento.VALE_ALIMENTACAO:
          valores.valeAlimentacao += valor;
          break;
      }
    });

    return valores;
  }

  private async calcularSaldoAtual(aberturaCaixaId: string): Promise<number> {
    const abertura = await this.aberturaRepository.findOne({
      where: { id: aberturaCaixaId },
    });

    const vendas = await this.movimentacaoRepository.find({
      where: { aberturaCaixaId, tipo: TipoMovimentacao.VENDA },
    });

    const sangrias = await this.sangriaRepository.find({
      where: { aberturaCaixaId },
    });

    const totalVendas = vendas.reduce((acc, v) => acc + Number(v.valor), 0);
    const totalSangrias = sangrias.reduce((acc, s) => acc + Number(s.valor), 0);

    return Number(abertura.valorInicial) + totalVendas - totalSangrias;
  }

  private agruparPorFormaPagamento(vendas: MovimentacaoCaixa[]) {
    const formas = Object.values(FormaPagamento);

    return formas.map((forma) => {
      const vendasPorForma = vendas.filter((v) => v.formaPagamento === forma);
      const valorEsperado = vendasPorForma.reduce(
        (acc, v) => acc + Number(v.valor),
        0,
      );

      return {
        formaPagamento: forma,
        valorEsperado,
        valorInformado: 0,
        diferenca: 0,
        quantidadeVendas: vendasPorForma.length,
      };
    });
  }

  /**
   * AUDITORIA V2: Compara vendas financeiras (caixa) vs pedidos operacionais (criados)
   * 
   * EVOLUÇÃO: Não compara mais MovimentacaoCaixa.data com Comanda.dataAbertura
   * como se fosse data de fechamento. Agora usa apenas MovimentacaoCaixa.data
   * como evento financeiro confiável.
   * 
   * Detecta:
   - Pedidos criados fora do período, mas pagos no período financeiro
   - Pedidos criados no período, mas não pagos
   - Vendas no caixa sem comanda vinculada
   - Divergências entre caixa e pedidos operacionais
   */
  async auditoriaVendasDashboard(params: {
    periodo?: string;
    dataInicio?: Date;
    dataFim?: Date;
    horaInicio?: string;
    horaFim?: string;
    tenantId?: string;
  }): Promise<{
    periodo: { inicio: string; fim: string; timezone: string };
    caixa: {
      totalVendas: number;
      quantidadeMovimentacoesVenda: number;
      movimentacoesSemComandaId: number;
    };
    operacional: {
      totalPedidosCriados: number;
      quantidadePedidosCriados: number;
      quantidadeComandasAbertasNoPeriodo: number;
      quantidadeComandasFechadasAtualmente: number;
    };
    produtos: {
      totalProdutosVendidosFinanceiro: number;
      quantidadeProdutosVendidosFinanceiro: number;
    };
    divergencias: {
      temDivergencia: boolean;
      valorDiferencaCaixaVsPedidosCriados: number;
      vendasNoCaixaSemComanda: any[];
      pedidosCriadosForaDoPeriodoMasPagosNoPeriodo: any[];
      pedidosCriadosNoPeriodoMasNaoPagos: any[];
      comandasComVendaNoCaixa: any[];
      comandasSemDataFechamentoPersistida: any[];
    };
    diagnostico: Array<{ codigo: string; severidade: string; mensagem: string }>;
    metadata: { tenantId: string; geradoEm: string; versao: string };
  }> {
    const targetTenantId = params.tenantId || this.getTenantId();

    if (!targetTenantId) {
      throw new BadRequestException('TenantId é obrigatório para auditoria');
    }

    // Resolver período usando timezone helper
    const periodoResolvido = resolveDateRange(
      {
        periodo: params.periodo,
        dataInicio: params.dataInicio,
        dataFim: params.dataFim,
        horaInicio: params.horaInicio,
        horaFim: params.horaFim,
      },
      DEFAULT_TIMEZONE,
    );

    const { dataInicio, dataFim } = periodoResolvido;

    this.logger.log(
      `🔍 Iniciando auditoria V2 | Tenant: ${targetTenantId} | Período: ${dataInicio.toISOString()} até ${dataFim.toISOString()}`,
    );

    // 1. BUSCAR MOVIMENTAÇÕES DE VENDA NO PERÍODO (fonte financeira)
    const movimentacoesVenda = await this.movimentacaoRepository.find({
      where: {
        tenantId: targetTenantId,
        tipo: TipoMovimentacao.VENDA,
        data: Between(dataInicio, dataFim),
      },
      select: ['id', 'comandaId', 'valor', 'formaPagamento', 'data', 'hora'],
    });

    const movimentacoesComComanda = movimentacoesVenda.filter(m => m.comandaId);
    const movimentacoesSemComanda = movimentacoesVenda.filter(m => !m.comandaId);
    const comandaIdsPagas = [...new Set(movimentacoesComComanda.map(m => m.comandaId!))];

    const totalNoCaixa = movimentacoesVenda.reduce((sum, m) => sum + Number(m.valor), 0);

    // 2. BUSCAR PEDIDOS CRIADOS NO PERÍODO (fonte operacional - data de criação)
    const pedidosCriadosNoPeriodo = await this.dataSource
      .getRepository('Pedido')
      .createQueryBuilder('pedido')
      .leftJoinAndSelect('pedido.comanda', 'comanda')
      .leftJoinAndSelect('pedido.itens', 'item')
      .where('pedido.tenantId = :tenantId', { tenantId: targetTenantId })
      .andWhere('pedido.data BETWEEN :dataInicio AND :dataFim', { dataInicio, dataFim })
      .getMany();

    const totalPedidosCriados = pedidosCriadosNoPeriodo.reduce((sum, pedido: any) => {
      const totalPedido = (pedido.itens || []).reduce(
        (itemSum: number, item: any) => itemSum + (Number(item.precoUnitario) * Number(item.quantidade)),
        0,
      );
      return sum + totalPedido;
    }, 0);

    // 3. BUSCAR COMANDAS ABERTAS NO PERÍODO (dataAbertura)
    const comandasAbertasNoPeriodo = await this.comandaRepository.find({
      where: {
        tenantId: targetTenantId,
        dataAbertura: Between(dataInicio, dataFim),
      },
    });

    // 4. BUSCAR TODAS AS COMANDAS PAGAS (com comandaId das movimentações)
    const comandasPagas = comandaIdsPagas.length > 0
      ? await this.comandaRepository.find({
          where: {
            id: In(comandaIdsPagas),
            tenantId: targetTenantId,
          },
          relations: ['pedidos', 'pedidos.itens'],
        })
      : [];

    // 5. DETECTAR PEDIDOS CRIADOS FORA DO PERÍODO, MAS PAGOS NO PERÍODO
    const pedidosPagosNoPeriodo: any[] = [];
    const comandasComVendaNoCaixa: any[] = [];

    for (const comanda of comandasPagas) {
      for (const pedido of (comanda as any).pedidos || []) {
        const pedidoData = new Date((pedido as any).data);
        const pedidoTotal = ((pedido as any).itens || []).reduce(
          (sum: number, item: any) => sum + (Number(item.precoUnitario) * Number(item.quantidade)),
          0,
        );

        // Pedido criado FORA do período, mas comanda paga no período
        if (pedidoData < dataInicio || pedidoData > dataFim) {
          const movimentacao = movimentacoesComComanda.find(m => m.comandaId === comanda.id);
          pedidosPagosNoPeriodo.push({
            pedidoId: (pedido as any).id,
            comandaId: comanda.id,
            pedidoCriadoEm: pedidoData.toISOString(),
            vendaRegistradaEm: movimentacao?.data
              ? this.combineDateAndTimeToIso(movimentacao.data, movimentacao.hora)
              : null,
            valorPedido: pedidoTotal,
            valorCaixa: movimentacao ? Number(movimentacao.valor) : 0,
          });
        }

        comandasComVendaNoCaixa.push({
          comandaId: comanda.id,
          status: comanda.status,
          dataAbertura: comanda.dataAbertura,
          valorTotal: pedidoTotal,
          movimentacaoId: movimentacoesComComanda.find(m => m.comandaId === comanda.id)?.id,
        });
      }
    }

    // 6. DETECTAR PEDIDOS CRIADOS NO PERÍODO, MAS NÃO PAGOS
    const pedidosNaoPagos: any[] = [];
    for (const pedido of pedidosCriadosNoPeriodo as any[]) {
      const comandaTemVenda = comandaIdsPagas.includes(pedido.comanda?.id);
      if (!comandaTemVenda) {
        const pedidoTotal = (pedido.itens || []).reduce(
          (sum: number, item: any) => sum + (Number(item.precoUnitario) * Number(item.quantidade)),
          0,
        );
        pedidosNaoPagos.push({
          pedidoId: pedido.id,
          comandaId: pedido.comanda?.id,
          pedidoCriadoEm: new Date(pedido.data).toISOString(),
          statusPedido: pedido.status,
          statusComanda: pedido.comanda?.status,
          valorPedido: pedidoTotal,
        });
      }
    }

    // 7. VERIFICAR SE COMANDA TEM DATA DE FECHAMENTO PERSISTIDA
    // Verificação se há algum campo que represente data de fechamento/pagamento
    const comandasSemDataFechamento: any[] = [];
    for (const comanda of comandasPagas) {
      // Verificar se existe algum campo de data de fechamento
      const comandaAny = comanda as any;
      const temDataFechamento = comandaAny.fechadaEm || comandaAny.dataFechamento || comandaAny.pagoEm || comandaAny.dataPagamento;
      
      if (!temDataFechamento) {
        comandasSemDataFechamento.push({
          comandaId: comanda.id,
          status: comanda.status,
          dataAbertura: comanda.dataAbertura,
          observacao: 'Comanda não possui campo persistido de data de fechamento/pagamento. Auditoria usa MovimentacaoCaixa.data como evento financeiro.',
        });
      }
    }

    // 8. CALCULAR PRODUTOS VENDIDOS FINANCEIRAMENTE
    let totalProdutosFinanceiro = 0;
    let quantidadeProdutosFinanceiro = 0;
    
    for (const comanda of comandasPagas) {
      for (const pedido of (comanda as any).pedidos || []) {
        for (const item of (pedido as any).itens || []) {
          if (item.status !== 'CANCELADO' && !item.cancelado) {
            totalProdutosFinanceiro += Number(item.precoUnitario) * Number(item.quantidade);
            quantidadeProdutosFinanceiro += Number(item.quantidade);
          }
        }
      }
    }

    // 9. MONTAR DIAGNÓSTICOS
    const diagnosticos: Array<{ codigo: string; severidade: string; mensagem: string }> = [];

    if (movimentacoesVenda.length > 0) {
      diagnosticos.push({
        codigo: 'CAIXA_OK',
        severidade: 'info',
        mensagem: `Existem ${movimentacoesVenda.length} movimentações de venda no período. Total: R$ ${totalNoCaixa.toFixed(2)}`,
      });
    } else {
      diagnosticos.push({
        codigo: 'SEM_VENDAS_NO_CAIXA',
        severidade: 'warning',
        mensagem: 'Não existem movimentações de venda no período.',
      });
    }

    if (pedidosPagosNoPeriodo.length > 0) {
      diagnosticos.push({
        codigo: 'PEDIDO_CRIADO_FORA_PERIODO_PAGO_NO_PERIODO',
        severidade: 'info',
        mensagem: `${pedidosPagosNoPeriodo.length} pedidos foram criados fora do período, mas pagos no período financeiro. Devem aparecer em "Vendas Recebidas", mas não em "Pedidos Lançados".`,
      });
    }

    if (pedidosNaoPagos.length > 0) {
      diagnosticos.push({
        codigo: 'PEDIDO_CRIADO_NO_PERIODO_NAO_PAGO',
        severidade: 'warning',
        mensagem: `${pedidosNaoPagos.length} pedidos foram criados no período, mas não foram pagos (sem movimentação de caixa).`,
      });
    }

    if (movimentacoesSemComanda.length > 0) {
      diagnosticos.push({
        codigo: 'VENDA_CAIXA_SEM_COMANDA',
        severidade: 'warning',
        mensagem: `${movimentacoesSemComanda.length} vendas no caixa não possuem comandaId vinculado.`,
      });
    }

    if (comandasSemDataFechamento.length > 0) {
      diagnosticos.push({
        codigo: 'COMANDA_SEM_DATA_FECHAMENTO_PERSISTIDA',
        severidade: 'info',
        mensagem: `${comandasSemDataFechamento.length} comandas pagas não possuem campo de data de fechamento/pagamento persistido. A auditoria usa MovimentacaoCaixa.data como evento financeiro confiável.`,
      });
    }

    const diferencaCaixaVsPedidos = Math.abs(totalNoCaixa - totalPedidosCriados);
    if (diferencaCaixaVsPedidos > 0.01) {
      diagnosticos.push({
        codigo: 'DIVERGENCIA_CAIXA_VS_PEDIDOS',
        severidade: diferencaCaixaVsPedidos > totalNoCaixa * 0.1 ? 'error' : 'warning',
        mensagem: `Diferença de R$ ${diferencaCaixaVsPedidos.toFixed(2)} entre caixa (R$ ${totalNoCaixa.toFixed(2)}) e pedidos criados no período (R$ ${totalPedidosCriados.toFixed(2)}).`,
      });
    }

    // 10. MONTAR RESULTADO
    const resultado = {
      periodo: {
        inicio: dataInicio.toISOString(),
        fim: dataFim.toISOString(),
        timezone: periodoResolvido.timezone,
      },
      caixa: {
        totalVendas: totalNoCaixa,
        quantidadeMovimentacoesVenda: movimentacoesVenda.length,
        movimentacoesSemComandaId: movimentacoesSemComanda.length,
      },
      operacional: {
        totalPedidosCriados,
        quantidadePedidosCriados: pedidosCriadosNoPeriodo.length,
        quantidadeComandasAbertasNoPeriodo: comandasAbertasNoPeriodo.length,
        quantidadeComandasFechadasAtualmente: comandasPagas.length,
      },
      produtos: {
        totalProdutosVendidosFinanceiro: totalProdutosFinanceiro,
        quantidadeProdutosVendidosFinanceiro: quantidadeProdutosFinanceiro,
      },
      divergencias: {
        temDivergencia: diferencaCaixaVsPedidos > 0.01 || movimentacoesSemComanda.length > 0 || pedidosNaoPagos.length > 0,
        valorDiferencaCaixaVsPedidosCriados: diferencaCaixaVsPedidos,
        vendasNoCaixaSemComanda: movimentacoesSemComanda.map(m => ({
          movimentacaoId: m.id,
          data: m.data,
          hora: m.hora,
          valor: Number(m.valor),
          formaPagamento: m.formaPagamento,
        })),
        pedidosCriadosForaDoPeriodoMasPagosNoPeriodo: pedidosPagosNoPeriodo,
        pedidosCriadosNoPeriodoMasNaoPagos: pedidosNaoPagos,
        comandasComVendaNoCaixa: comandasComVendaNoCaixa,
        comandasSemDataFechamentoPersistida: comandasSemDataFechamento,
      },
      diagnostico: diagnosticos,
      metadata: {
        tenantId: targetTenantId,
        geradoEm: new Date().toISOString(),
        versao: '2.0.0',
      },
    };

    this.logger.log(
      `✅ Auditoria V2 concluída | Caixa: R$ ${totalNoCaixa.toFixed(2)} | Pedidos Criados: R$ ${totalPedidosCriados.toFixed(2)} | Divergências: ${diagnosticos.filter(d => d.severidade === 'error' || d.severidade === 'warning').length}`,
    );

    return resultado;
  }

  /**
   * Gera relatório financeiro completo baseado em movimentações de caixa (VENDA).
   * Fonte de verdade: MovimentacaoCaixa com tipo = VENDA.
   * Separa métricas financeiras (dinheiro recebido) de operacionais (pedidos criados).
   */
  async getRelatorioFinanceiroCompleto(
    tenantId: string,
    filtros: {
      periodo?: string;
      dataInicio?: Date;
      dataFim?: Date;
      horaInicio?: string;
      horaFim?: string;
      formaPagamento?: string;
      formasPagamento?: string[];
      caixaId?: string;
      aberturaCaixaId?: string;
      funcionarioId?: string;
      garcomId?: string;
      mesaId?: string;
      ambienteId?: string;
      produtoId?: string;
      categoriaId?: string;
      comandaId?: string;
      pedidoId?: string;
      turnoId?: string;
      valorMinimo?: number;
      valorMaximo?: number;
      agruparPor?: string;
      compararComPeriodoAnterior?: boolean;
      limit?: number;
    },
  ): Promise<any> {
    if (!tenantId) {
      throw new BadRequestException('TenantId é obrigatório');
    }

    // Resolver período usando helper de timezone
    const periodoResolvido = resolveDateRange(
      {
        periodo: filtros.periodo,
        dataInicio: filtros.dataInicio,
        dataFim: filtros.dataFim,
        horaInicio: filtros.horaInicio,
        horaFim: filtros.horaFim,
      },
      DEFAULT_TIMEZONE,
    );
    
    const { dataInicio, dataFim } = periodoResolvido;
    const horaInicio = filtros.horaInicio || '00:00';
    const horaFim = filtros.horaFim || '23:59';

    this.logger.log(
      `💰 Relatório Financeiro | Tenant: ${tenantId} | Período: ${dataInicio.toISOString()} até ${dataFim.toISOString()}`,
    );

    // Build base where clause
    const whereBase: any = {
      tenantId,
      tipo: TipoMovimentacao.VENDA,
    };

    // Adicionar filtros de IDs
    // CORREÇÃO: MovimentacaoCaixa usa aberturaCaixaId, não caixaId
    if (filtros.aberturaCaixaId) whereBase.aberturaCaixaId = filtros.aberturaCaixaId;
    else if (filtros.caixaId) whereBase.aberturaCaixaId = filtros.caixaId;
    if (filtros.comandaId) whereBase.comandaId = filtros.comandaId;
    if (filtros.funcionarioId) whereBase.funcionarioId = filtros.funcionarioId;
    if (filtros.formaPagamento) whereBase.formaPagamento = filtros.formaPagamento;
    if (filtros.formasPagamento?.length) {
      whereBase.formaPagamento = In(filtros.formasPagamento);
    }

    // Buscar movimentações de venda no período
    let movimentacoes: MovimentacaoCaixa[];
    try {
      movimentacoes = await this.movimentacaoRepository.find({
        where: {
          ...whereBase,
          data: Between(dataInicio, dataFim),
        },
        relations: ['aberturaCaixa', 'funcionario'],
        order: { data: 'DESC', hora: 'DESC' },
      });
    } catch (err) {
      this.logger.error(
        `❌ Erro ao buscar movimentações financeiras | Tenant: ${tenantId} | Filtros: ${JSON.stringify({ ...filtros, dataInicio: dataInicio.toISOString(), dataFim: dataFim.toISOString() })} | Erro: ${err?.message}`,
        err?.stack,
      );
      throw err;
    }

    // Aplicar filtros adicionais em memória (para filtros complexos)
    let vendasFiltradas = movimentacoes;

    // Filtro de hora
    if (horaInicio !== '00:00' || horaFim !== '23:59') {
      vendasFiltradas = vendasFiltradas.filter(m => {
        const horaMov = m.hora.substring(0, 5); // HH:mm
        return horaMov >= horaInicio && horaMov <= horaFim;
      });
    }

    // Filtro de valor
    if (filtros.valorMinimo !== undefined) {
      vendasFiltradas = vendasFiltradas.filter(m => Number(m.valor) >= filtros.valorMinimo!);
    }
    if (filtros.valorMaximo !== undefined) {
      vendasFiltradas = vendasFiltradas.filter(m => Number(m.valor) <= filtros.valorMaximo!);
    }

    // Calcular métricas financeiras
    const totalVendas = vendasFiltradas.reduce((sum, m) => sum + Number(m.valor), 0);
    const quantidadeVendas = vendasFiltradas.length;
    const ticketMedio = quantidadeVendas > 0 ? totalVendas / quantidadeVendas : 0;
    const maiorVenda = vendasFiltradas.length > 0 
      ? Math.max(...vendasFiltradas.map(m => Number(m.valor))) 
      : 0;
    const menorVenda = vendasFiltradas.length > 0 
      ? Math.min(...vendasFiltradas.map(m => Number(m.valor))) 
      : 0;
    const ultimaVenda = vendasFiltradas[0] || null;

    // Agrupar por forma de pagamento
    let porFormaPagamento = this.agruparVendasPorFormaPagamento(vendasFiltradas);

    // Agrupar por dia
    let porDia = this.agruparVendasPorDia(vendasFiltradas);

    // Agrupar por hora
    let porHora = this.agruparVendasPorHora(vendasFiltradas);

    // Agrupar por semana
    let porSemana = this.agruparVendasPorSemana(vendasFiltradas);

    // Agrupar por mês
    let porMes = this.agruparVendasPorMes(vendasFiltradas);

    // Agrupar por caixa
    let porCaixa = this.agruparVendasPorCaixa(vendasFiltradas);

    // Agrupar por funcionário
    let porFuncionario = this.agruparVendasPorFuncionario(vendasFiltradas);

    // Aplicar limit apenas em rankings/listas, não no total financeiro
    const limit = filtros.limit;
    if (limit && limit > 0) {
      porFormaPagamento = porFormaPagamento.slice(0, limit);
      porDia = porDia.slice(0, limit);
      porHora = porHora.slice(0, limit);
      porSemana = porSemana.slice(0, limit);
      porMes = porMes.slice(0, limit);
      porCaixa = porCaixa.slice(0, limit);
      porFuncionario = porFuncionario.slice(0, limit);
    }

    // Calcular comparativo com período anterior
    let comparativo = null;
    if (filtros.compararComPeriodoAnterior) {
      comparativo = await this.calcularComparativoFinanceiro(
        tenantId,
        whereBase,
        dataInicio,
        dataFim,
      );
    }

    // Buscar produtos mais vendidos com base financeira
    let produtosFinanceiros: Awaited<ReturnType<typeof this.getProdutosMaisVendidosFinanceiro>>;
    try {
      produtosFinanceiros = await this.getProdutosMaisVendidosFinanceiro(
        tenantId,
        {
          dataInicio,
          dataFim,
          formaPagamento: filtros.formaPagamento,
          formasPagamento: filtros.formasPagamento,
          produtoId: filtros.produtoId,
          categoriaId: filtros.categoriaId,
          mesaId: filtros.mesaId,
          ambienteId: filtros.ambienteId,
          garcomId: filtros.garcomId,
          funcionarioId: filtros.funcionarioId,
          comandaId: filtros.comandaId,
          pedidoId: filtros.pedidoId,
          caixaId: filtros.caixaId,
          aberturaCaixaId: filtros.aberturaCaixaId,
          limit: filtros.limit,
        },
      );
    } catch (err) {
      this.logger.error(
        `❌ Erro em getProdutosMaisVendidosFinanceiro | Tenant: ${tenantId} | Erro: ${err?.message}`,
        err?.stack,
      );
      produtosFinanceiros = {
        produtos: [],
        metadata: {
          movimentacoesSemComandaId: 0,
          comandasFinanceirasConsideradas: 0,
          produtosFinanceirosConsiderados: 0,
          totalVendidoNoPeriodo: 0,
        },
      };
    }

    const resultado = {
      periodo: {
        inicio: dataInicio.toISOString(),
        fim: dataFim.toISOString(),
        timezone: 'America/Sao_Paulo',
      },
      financeiro: {
        totalVendas,
        quantidadeVendas,
        ticketMedio,
        maiorVenda,
        menorVenda,
        ultimaVendaEm: ultimaVenda?.data
          ? this.combineDateAndTimeToIso(ultimaVenda.data, ultimaVenda.hora)
          : null,
      },
      porFormaPagamento,
      porDia,
      porHora,
      porSemana,
      porMes,
      porCaixa,
      porFuncionario,
      produtosMaisVendidos: produtosFinanceiros.produtos,
      comparativo,
      metadata: {
        tenantId,
        geradoEm: new Date().toISOString(),
        versao: '2.0.0',
        totalRegistros: vendasFiltradas.length,
        produtos: produtosFinanceiros.metadata,
      },
    };

    this.logger.log(
      `✅ Relatório Financeiro | Total: R$ ${totalVendas.toFixed(2)} | Vendas: ${quantidadeVendas} | Ticket Médio: R$ ${ticketMedio.toFixed(2)}`,
    );

    return resultado;
  }

  /**
   * Agrupa vendas por forma de pagamento
   */
  private agruparVendasPorFormaPagamento(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { formaPagamento: string; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const fp = venda.formaPagamento || 'DESCONHECIDO';
      if (!grupos.has(fp)) {
        grupos.set(fp, { formaPagamento: fp, quantidade: 0, total: 0 });
      }
      const grupo = grupos.get(fp)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => b.total - a.total);
  }

  /**
   * Agrupa vendas por dia
   */
  private agruparVendasPorDia(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { data: string; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const dataStr = this.toDateOnlyString(venda.data) ?? ''; // YYYY-MM-DD
      if (!grupos.has(dataStr)) {
        grupos.set(dataStr, { data: dataStr, quantidade: 0, total: 0 });
      }
      const grupo = grupos.get(dataStr)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => a.data.localeCompare(b.data));
  }

  /**
   * Agrupa vendas por hora
   */
  private agruparVendasPorHora(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { hora: string; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const hora = venda.hora.substring(0, 2) + ':00'; // Agrupar por hora cheia
      if (!grupos.has(hora)) {
        grupos.set(hora, { hora, quantidade: 0, total: 0 });
      }
      const grupo = grupos.get(hora)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => a.hora.localeCompare(b.hora));
  }

  /**
   * Agrupa vendas por caixa/abertura
   */
  private agruparVendasPorCaixa(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { caixaId: string; aberturaCaixaId: string; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const key = venda.aberturaCaixaId || 'sem_caixa';
      if (!grupos.has(key)) {
        grupos.set(key, { 
          caixaId: venda.aberturaCaixa?.id || 'N/A',
          aberturaCaixaId: key,
          quantidade: 0, 
          total: 0 
        });
      }
      const grupo = grupos.get(key)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => b.total - a.total);
  }

  /**
   * Agrupa vendas por semana
   */
  private agruparVendasPorSemana(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { semana: string; ano: number; semanaDoAno: number; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const data = new Date(this.toDateOnlyString(venda.data) ?? '');
      const ano = data.getFullYear();
      // Calcular semana do ano (simplificada)
      const inicioAno = new Date(ano, 0, 1);
      const diff = data.getTime() - inicioAno.getTime();
      const semanaDoAno = Math.ceil((diff / (1000 * 60 * 60 * 24) + inicioAno.getDay() + 1) / 7);
      const key = `${ano}-W${semanaDoAno.toString().padStart(2, '0')}`;
      
      if (!grupos.has(key)) {
        grupos.set(key, { semana: key, ano, semanaDoAno, quantidade: 0, total: 0 });
      }
      const grupo = grupos.get(key)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => a.semana.localeCompare(b.semana));
  }

  /**
   * Agrupa vendas por mês
   */
  private agruparVendasPorMes(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { mes: string; ano: number; mesNumero: number; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const data = new Date(this.toDateOnlyString(venda.data) ?? '');
      const ano = data.getFullYear();
      const mes = data.getMonth() + 1;
      const key = `${ano}-${mes.toString().padStart(2, '0')}`;
      
      if (!grupos.has(key)) {
        grupos.set(key, { mes: key, ano, mesNumero: mes, quantidade: 0, total: 0 });
      }
      const grupo = grupos.get(key)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => a.mes.localeCompare(b.mes));
  }

  /**
   * Agrupa vendas por funcionário
   */
  private agruparVendasPorFuncionario(vendas: MovimentacaoCaixa[]): any[] {
    const grupos = new Map<string, { funcionarioId: string; funcionarioNome: string; quantidade: number; total: number }>();

    vendas.forEach(venda => {
      const funcId = venda.funcionarioId || 'sem_funcionario';
      if (!grupos.has(funcId)) {
        grupos.set(funcId, { 
          funcionarioId: funcId, 
          funcionarioNome: venda.funcionario?.nome || 'Desconhecido',
          quantidade: 0, 
          total: 0 
        });
      }
      const grupo = grupos.get(funcId)!;
      grupo.quantidade++;
      grupo.total += Number(venda.valor);
    });

    return Array.from(grupos.values())
      .sort((a, b) => b.total - a.total);
  }

  /**
   * Calcula comparativo com período anterior do mesmo tamanho
   */
  private async calcularComparativoFinanceiro(
    tenantId: string,
    whereBase: any,
    dataInicio: Date,
    dataFim: Date,
  ): Promise<{ periodoAnteriorTotal: number; variacaoPercentual: number }> {
    // Usar helper de timezone para calcular período anterior
    const { dataInicio: dataInicioAnterior, dataFim: dataFimAnterior } = resolvePreviousPeriod(
      dataInicio,
      dataFim,
      DEFAULT_TIMEZONE,
    );

    const movimentacoesAnterior = await this.movimentacaoRepository.find({
      where: {
        ...whereBase,
        data: Between(dataInicioAnterior, dataFimAnterior),
      },
    });

    const totalAnterior = movimentacoesAnterior.reduce((sum, m) => sum + Number(m.valor), 0);
    const totalAtual = await this.calcularTotalFinanceiro(tenantId, whereBase, dataInicio, dataFim);

    const variacaoPercentual = totalAnterior > 0 
      ? ((totalAtual - totalAnterior) / totalAnterior) * 100 
      : 0;

    return {
      periodoAnteriorTotal: totalAnterior,
      variacaoPercentual,
    };
  }

  /**
   * Calcula total do período atual
   */
  private async calcularTotalFinanceiro(
    tenantId: string,
    whereBase: any,
    dataInicio: Date,
    dataFim: Date,
  ): Promise<number> {
    const movimentacoes = await this.movimentacaoRepository.find({
      where: {
        ...whereBase,
        data: Between(dataInicio, dataFim),
      },
    });

    return movimentacoes.reduce((sum, m) => sum + Number(m.valor), 0);
  }

  /**
   * Busca produtos mais vendidos com base financeira (vendas confirmadas no caixa).
   * Fonte: MovimentacaoCaixa tipo=VENDA -> Comanda -> Pedido -> ItemPedido -> Produto
   */
  async getProdutosMaisVendidosFinanceiro(
    tenantId: string,
    filtros: {
      dataInicio: Date;
      dataFim: Date;
      formaPagamento?: string;
      formasPagamento?: string[];
      produtoId?: string;
      categoriaId?: string;
      mesaId?: string;
      ambienteId?: string;
      garcomId?: string;
      funcionarioId?: string;
      comandaId?: string;
      pedidoId?: string;
      caixaId?: string;
      aberturaCaixaId?: string;
      limit?: number;
    },
  ): Promise<{
    produtos: Array<{
      produtoId: string;
      nome: string;
      categoriaId: string;
      categoriaNome: string;
      quantidadeVendida: number;
      totalVendido: number;
      precoMedio: number;
      participacaoPercentual: number;
      quantidadeComandas: number;
      quantidadePedidos: number;
    }>;
    metadata: {
      movimentacoesSemComandaId: number;
      comandasFinanceirasConsideradas: number;
      produtosFinanceirosConsiderados: number;
      totalVendidoNoPeriodo: number;
    };
  }> {
    this.logger.log(
      `📊 Produtos Mais Vendidos Financeiros | Tenant: ${tenantId} | Período: ${filtros.dataInicio.toISOString()} até ${filtros.dataFim.toISOString()}`,
    );

    // 1. Buscar movimentações de venda no período com comandaId
    const whereMovimentacao: any = {
      tenantId,
      tipo: TipoMovimentacao.VENDA,
      data: Between(filtros.dataInicio, filtros.dataFim),
    };

    // Filtros adicionais de movimentação
    if (filtros.formaPagamento) whereMovimentacao.formaPagamento = filtros.formaPagamento;
    if (filtros.formasPagamento?.length) whereMovimentacao.formaPagamento = In(filtros.formasPagamento);
    // CORREÇÃO: MovimentacaoCaixa usa aberturaCaixaId, não caixaId
    if (filtros.aberturaCaixaId) whereMovimentacao.aberturaCaixaId = filtros.aberturaCaixaId;
    else if (filtros.caixaId) whereMovimentacao.aberturaCaixaId = filtros.caixaId;
    if (filtros.funcionarioId) whereMovimentacao.funcionarioId = filtros.funcionarioId;
    if (filtros.comandaId) whereMovimentacao.comandaId = filtros.comandaId;

    const movimentacoes = await this.movimentacaoRepository.find({
      where: whereMovimentacao,
      select: ['id', 'comandaId', 'valor', 'formaPagamento'],
    });

    // 2. Separar movimentações com e sem comandaId
    const movimentacoesComComanda = movimentacoes.filter(m => m.comandaId);
    const movimentacoesSemComanda = movimentacoes.filter(m => !m.comandaId);

    if (movimentacoesComComanda.length === 0) {
      this.logger.warn(`⚠️ Nenhuma movimentação de venda vinculada a comanda no período`);
      return {
        produtos: [],
        metadata: {
          movimentacoesSemComandaId: movimentacoesSemComanda.length,
          comandasFinanceirasConsideradas: 0,
          produtosFinanceirosConsiderados: 0,
          totalVendidoNoPeriodo: movimentacoes.reduce((sum, m) => sum + Number(m.valor), 0),
        },
      };
    }

    // 3. Extrair comandas únicas (remover duplicados)
    const comandaIds = [...new Set(movimentacoesComComanda.map(m => m.comandaId!))];

    this.logger.log(`🔍 Buscando pedidos de ${comandaIds.length} comandas financeiras`);

    // 4. Buscar pedidos e itens via QueryBuilder para evitar N+1
    const queryBuilder = this.dataSource
      .getRepository('Pedido')
      .createQueryBuilder('pedido')
      .leftJoinAndSelect('pedido.itens', 'item')
      .leftJoinAndSelect('item.produto', 'produto')
      .leftJoinAndSelect('pedido.comanda', 'comanda')
      .where('comanda.id IN (:...comandaIds)', { comandaIds })
      .andWhere('comanda.tenantId = :tenantId', { tenantId })
      .andWhere('pedido.tenantId = :tenantId', { tenantId });

    // Aplicar filtros adicionais
    if (filtros.pedidoId) {
      queryBuilder.andWhere('pedido.id = :pedidoId', { pedidoId: filtros.pedidoId });
    }
    if (filtros.produtoId) {
      queryBuilder.andWhere('produto.id = :produtoId', { produtoId: filtros.produtoId });
    }
    if (filtros.categoriaId) {
      queryBuilder.andWhere('produto.categoria = :categoriaId', { categoriaId: filtros.categoriaId });
    }
    // CORREÇÃO: garcomId não existe em Pedido; rastreamento via criadoPorId+criadoPorTipo
    if (filtros.garcomId) {
      queryBuilder
        .andWhere('pedido.criadoPorId = :garcomId', { garcomId: filtros.garcomId })
        .andWhere('pedido.criadoPorTipo = :tipo', { tipo: 'GARCOM' });
    }
    // CORREÇÃO: mesaId/ambienteId não existem como colunas diretas em Comanda
    // Mesa é relacionamento sem FK @Column explícita; filtro removido para evitar 500
    // TODO: Adicionar @JoinColumn com @Column('uuid', name: 'mesa_id') em Comanda para habilitar este filtro
    if (filtros.mesaId) {
      this.logger.warn(`⚠️ Filtro mesaId ignorado: coluna 'mesaId' não existe diretamente em comandas`);
    }
    if (filtros.ambienteId) {
      this.logger.warn(`⚠️ Filtro ambienteId ignorado: coluna 'ambienteId' não existe diretamente em comandas`);
    }

    const pedidos = await queryBuilder.getMany();

    // 5. Agrupar itens por produto
    const produtoMap = new Map<
      string,
      {
        produtoId: string;
        nome: string;
        categoriaId: string;
        categoriaNome: string;
        quantidadeVendida: number;
        totalVendido: number;
        precos: number[];
        comandas: Set<string>;
        pedidos: Set<string>;
      }
    >();

    let totalGeralVendido = 0;

    for (const pedido of pedidos) {
      // Verificar se comanda tem movimentação de venda
      const comandaTemVenda = movimentacoesComComanda.some(m => m.comandaId === pedido.comanda?.id);
      if (!comandaTemVenda) continue;

      for (const item of (pedido as any).itens || []) {
        const produto = item.produto;
        if (!produto) continue;

        // Verificar se item não está cancelado (se houver campo)
        if (item.status === 'CANCELADO' || item.cancelado === true) continue;

        const produtoId = produto.id;
        const quantidade = Number(item.quantidade) || 1;
        const precoUnitario = Number(item.precoUnitario || item.preco_unitario || produto.preco || 0);
        const totalItem = quantidade * precoUnitario;

        if (!produtoMap.has(produtoId)) {
          produtoMap.set(produtoId, {
            produtoId,
            nome: produto.nome,
            categoriaId: produto.categoria || 'sem_categoria',
            categoriaNome: produto.categoria || 'Sem Categoria',
            quantidadeVendida: 0,
            totalVendido: 0,
            precos: [],
            comandas: new Set(),
            pedidos: new Set(),
          });
        }

        const produtoData = produtoMap.get(produtoId)!;
        produtoData.quantidadeVendida += quantidade;
        produtoData.totalVendido += totalItem;
        produtoData.precos.push(precoUnitario);
        produtoData.comandas.add(pedido.comanda?.id);
        produtoData.pedidos.add(pedido.id);

        totalGeralVendido += totalItem;
      }
    }

    // 6. Converter para array e calcular métricas
    let produtosArray = Array.from(produtoMap.values()).map(p => ({
      produtoId: p.produtoId,
      nome: p.nome,
      categoriaId: p.categoriaId,
      categoriaNome: p.categoriaNome,
      quantidadeVendida: p.quantidadeVendida,
      totalVendido: p.totalVendido,
      precoMedio: p.precos.length > 0
        ? p.precos.reduce((a, b) => a + b, 0) / p.precos.length
        : 0,
      participacaoPercentual: totalGeralVendido > 0
        ? Math.round((p.totalVendido / totalGeralVendido) * 10000) / 100
        : 0,
      quantidadeComandas: p.comandas.size,
      quantidadePedidos: p.pedidos.size,
    }));

    // 7. Ordenar por total vendido DESC
    produtosArray.sort((a, b) => b.totalVendido - a.totalVendido);

    // 8. Aplicar limit
    const totalProdutos = produtosArray.length;
    if (filtros.limit && filtros.limit > 0) {
      produtosArray = produtosArray.slice(0, filtros.limit);
    }

    this.logger.log(
      `✅ Produtos Financeiros | ${produtosArray.length} produtos | Total: R$ ${totalGeralVendido.toFixed(2)}`,
    );

    return {
      produtos: produtosArray,
      metadata: {
        movimentacoesSemComandaId: movimentacoesSemComanda.length,
        comandasFinanceirasConsideradas: comandaIds.length,
        produtosFinanceirosConsiderados: totalProdutos,
        totalVendidoNoPeriodo: totalGeralVendido,
      },
    };
  }

  /**
   * Normaliza um valor Date|string para string 'YYYY-MM-DD'.
   * Necessário pois a coluna 'date' do PostgreSQL é retornada como string pelo driver,
   * mas o TypeScript declara o tipo como Date — chamadas a .toISOString() falhariam.
   */
  private toDateOnlyString(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    if (typeof value === 'string') {
      return value.substring(0, 10); // 'YYYY-MM-DD' já é o formato retornado pelo driver
    }
    // É um objeto Date real
    const iso = value.toISOString();
    return iso.substring(0, 10);
  }

  /**
   * Combina um campo 'date' (Date|string) com uma hora 'HH:mm:ss' para ISO string completo.
   * Necessário pois movimentacao.data pode ser string retornada pelo driver PostgreSQL.
   */
  private combineDateAndTimeToIso(
    data: Date | string | null | undefined,
    hora?: string | null,
  ): string | null {
    const dateStr = this.toDateOnlyString(data);
    if (!dateStr) return null;
    return new Date(`${dateStr}T${hora ?? '00:00:00'}`).toISOString();
  }

  private getTenantId(): string | null {
    // Implementação similar ao ComandaService - extrair do contexto
    try {
      // Acessar via request scope se disponível
      const request = (this as any).request;
      if (request?.tenant?.id) return request.tenant.id;
      if (request?.user?.tenantId) return request.user.tenantId;
    } catch {
      // Ignorar erros de contexto
    }
    return null;
  }
}
