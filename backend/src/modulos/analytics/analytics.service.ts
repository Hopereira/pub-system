import { Injectable, Logger } from '@nestjs/common';
import { Between, MoreThanOrEqual, LessThanOrEqual } from 'typeorm';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';
import { PedidoRepository } from '../pedido/pedido.repository';
import { ItemPedidoRepository } from '../pedido/item-pedido.repository';
import { ComandaRepository } from '../comanda/comanda.repository';

interface FiltroRelatorio {
  dataInicio?: Date;
  dataFim?: Date;
  ambienteId?: string;
  funcionarioId?: string;
  limite?: number;
}

export interface BreakdownPontuacaoGarcom {
  entregasValidas: number;
  pontosEntregas: number;
  entregasDentroSLA: number;
  pontosSLA: number;
  entregasRapidas: number;
  pontosRapidez: number;
  bonusVolume: number;
  bonusSLA: number;
  penalidadeAtraso: number;
  total: number;
  explicacao: string[];
}

export interface PontuacaoGarcom {
  pontos: number;
  breakdownPontuacao: BreakdownPontuacaoGarcom;
}

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private pedidoRepository: PedidoRepository,
    private itemPedidoRepository: ItemPedidoRepository,
    private comandaRepository: ComandaRepository,
  ) {}

  private getDataInicioPeriodo(periodo?: 'hoje' | 'semana' | 'mes') {
    const agora = new Date();
    let dataInicio: Date;

    switch (periodo) {
      case 'semana':
        dataInicio = new Date(agora);
        dataInicio.setDate(agora.getDate() - 7);
        break;
      case 'mes':
        dataInicio = new Date(agora);
        dataInicio.setDate(agora.getDate() - 30);
        break;
      case 'hoje':
      default:
        dataInicio = new Date(agora);
        dataInicio.setHours(0, 0, 0, 0);
        break;
    }

    return { agora, dataInicio };
  }

  private isEntregaValidaGarcom(item: ItemPedido, garcomId?: string): boolean {
    if (item.status !== PedidoStatus.ENTREGUE) return false;
    if (!item.garcomEntregaId) return false;
    if (garcomId && item.garcomEntregaId !== garcomId) return false;
    if (item.deixadoNoAmbienteEm || item.deixadoPorGarcomId) return false;
    return item.retiradoPorGarcomId === item.garcomEntregaId;
  }

  private calcularPontuacaoGarcom(itens: ItemPedido[]): PontuacaoGarcom {
    const entregasValidas = itens.filter((item) =>
      this.isEntregaValidaGarcom(item),
    );
    const entregasDentroSLA = entregasValidas.filter(
      (item) =>
        item.tempoReacaoMinutos !== null &&
        item.tempoReacaoMinutos !== undefined &&
        item.tempoReacaoMinutos < 2,
    ).length;

    const pontosEntregas = entregasValidas.length * 10;
    const pontosSLA = entregasDentroSLA * 5;
    const pontosRapidez = 0;
    const bonusVolume = 0;
    const bonusSLA = 0;
    const penalidadeAtraso = 0;
    const total =
      pontosEntregas +
      pontosSLA +
      pontosRapidez +
      bonusVolume +
      bonusSLA -
      penalidadeAtraso;

    return {
      pontos: total,
      breakdownPontuacao: {
        entregasValidas: entregasValidas.length,
        pontosEntregas,
        entregasDentroSLA,
        pontosSLA,
        entregasRapidas: 0,
        pontosRapidez,
        bonusVolume,
        bonusSLA,
        penalidadeAtraso,
        total,
        explicacao: [
          'Entrega valida feita pelo garcom: +10 pontos.',
          'Entrega dentro do SLA de reacao menor que 2 minutos: +5 pontos.',
          'Retirada feita pelo proprio cliente nao pontua para garcom.',
          'Pedido ou item cancelado nao pontua.',
          'Medalhas sao reconhecimento visual e nao alteram os pontos.',
        ],
      },
    };
  }

  async getRelatorioGeral(filtro: FiltroRelatorio) {
    this.logger.log(
      `📊 Gerando relatório geral | Filtro: ${JSON.stringify(filtro)}`,
    );

    const whereClause: any = {};

    if (filtro.dataInicio && filtro.dataFim) {
      whereClause.data = Between(filtro.dataInicio, filtro.dataFim);
    } else if (filtro.dataInicio) {
      whereClause.data = MoreThanOrEqual(filtro.dataInicio);
    } else if (filtro.dataFim) {
      whereClause.data = LessThanOrEqual(filtro.dataFim);
    }

    // Buscar pedidos
    const pedidos = await this.pedidoRepository.find({
      where: whereClause,
      relations: [
        'itens',
        'itens.produto',
        'comanda',
        'criadoPor',
        'entreguePor',
      ],
    });

    // Resumo geral
    const totalPedidos = pedidos.length;
    const totalItens = pedidos.reduce((sum, p) => sum + p.itens.length, 0);
    const valorTotal = pedidos.reduce((sum, p) => sum + Number(p.total), 0);

    const pedidosComTempo = pedidos.filter((p) => p.tempoTotalMinutos);
    const tempoMedioEntrega =
      pedidosComTempo.length > 0
        ? Math.round(
            pedidosComTempo.reduce((sum, p) => sum + p.tempoTotalMinutos, 0) /
              pedidosComTempo.length,
          )
        : 0;

    const itensComTempo = await this.itemPedidoRepository.find({
      where: { tempoPreparoMinutos: MoreThanOrEqual(0) },
      order: { prontoEm: 'DESC' },
      take: filtro.limite || 10,
    });
    const tempoMedioPreparo =
      itensComTempo.length > 0
        ? Math.round(
            itensComTempo.reduce((sum, i) => sum + i.tempoPreparoMinutos, 0) /
              itensComTempo.length,
          )
        : 0;

    // Produtos mais vendidos
    const produtosMap = new Map<
      string,
      {
        produtoId: string;
        produtoNome: string;
        quantidadeVendida: number;
        valorTotal: number;
      }
    >();

    pedidos.forEach((pedido) => {
      pedido.itens.forEach((item) => {
        if (item.produto) {
          const key = item.produto.id;
          const existing = produtosMap.get(key) || {
            produtoId: item.produto.id,
            produtoNome: item.produto.nome,
            quantidadeVendida: 0,
            valorTotal: 0,
          };
          existing.quantidadeVendida += item.quantidade;
          existing.valorTotal += Number(item.precoUnitario) * item.quantidade;
          produtosMap.set(key, existing);
        }
      });
    });

    const produtosArray = Array.from(produtosMap.values());
    const produtosMaisVendidos = produtosArray
      .sort((a, b) => b.quantidadeVendida - a.quantidadeVendida)
      .slice(0, filtro.limite || 10);

    const produtosMenosVendidos = produtosArray
      .sort((a, b) => a.quantidadeVendida - b.quantidadeVendida)
      .slice(0, 5);

    // Performance de garçons
    const garconsMap = new Map<
      string,
      {
        funcionarioId: string;
        funcionarioNome: string;
        totalPedidosEntregues: number;
        tempoMedioEntregaMinutos: number;
        totalTempos: number;
      }
    >();

    pedidos.forEach((pedido) => {
      if (pedido.entreguePor && pedido.tempoTotalMinutos) {
        const key = pedido.entreguePor.id;
        const existing = garconsMap.get(key) || {
          funcionarioId: pedido.entreguePor.id,
          funcionarioNome: pedido.entreguePor.nome,
          totalPedidosEntregues: 0,
          tempoMedioEntregaMinutos: 0,
          totalTempos: 0,
        };
        existing.totalPedidosEntregues++;
        existing.totalTempos += pedido.tempoTotalMinutos;
        garconsMap.set(key, existing);
      }
    });

    const garcons = Array.from(garconsMap.values())
      .map((g) => ({
        ...g,
        tempoMedioEntregaMinutos:
          g.totalPedidosEntregues > 0
            ? Math.round(g.totalTempos / g.totalPedidosEntregues)
            : 0,
      }))
      .sort((a, b) => b.totalPedidosEntregues - a.totalPedidosEntregues);

    // Performance de ambientes
    const ambientesMap = new Map<
      string,
      {
        ambienteId: string;
        ambienteNome: string;
        totalPedidosPreparados: number;
        tempoMedioPreparoMinutos: number;
        pedidosEmPreparo: number;
        totalTempos: number;
      }
    >();

    const itens = await this.itemPedidoRepository.find({
      relations: ['produto', 'produto.ambiente'],
    });

    itens.forEach((item) => {
      if (item.produto?.ambiente) {
        const key = item.produto.ambiente.id;
        const existing = ambientesMap.get(key) || {
          ambienteId: item.produto.ambiente.id,
          ambienteNome: item.produto.ambiente.nome,
          totalPedidosPreparados: 0,
          tempoMedioPreparoMinutos: 0,
          pedidosEmPreparo: 0,
          totalTempos: 0,
        };

        if (item.status === 'EM_PREPARO') {
          existing.pedidosEmPreparo++;
        }

        if (item.tempoPreparoMinutos) {
          existing.totalPedidosPreparados++;
          existing.totalTempos += item.tempoPreparoMinutos;
        }

        ambientesMap.set(key, existing);
      }
    });

    const ambientes = Array.from(ambientesMap.values())
      .map((a) => ({
        ...a,
        tempoMedioPreparoMinutos:
          a.totalPedidosPreparados > 0
            ? Math.round(a.totalTempos / a.totalPedidosPreparados)
            : 0,
      }))
      .sort((a, b) => b.totalPedidosPreparados - a.totalPedidosPreparados);

    const relatorio = {
      periodo: {
        inicio: filtro.dataInicio || new Date(0),
        fim: filtro.dataFim || new Date(),
      },
      resumo: {
        totalPedidos,
        totalItens,
        valorTotal,
        tempoMedioPreparo,
        tempoMedioEntrega,
      },
      produtosMaisVendidos,
      produtosMenosVendidos,
      garcons,
      ambientes,
    };

    this.logger.log(
      `✅ Relatório gerado | Pedidos: ${totalPedidos} | Valor: R$ ${valorTotal.toFixed(2)}`,
    );

    return relatorio;
  }

  async getTemposPedidos(filtro: FiltroRelatorio) {
    this.logger.log(
      `⏱️ Buscando tempos de pedidos | Filtro: ${JSON.stringify(filtro)}`,
    );

    const whereClause: any = {};

    if (filtro.dataInicio && filtro.dataFim) {
      whereClause.data = Between(filtro.dataInicio, filtro.dataFim);
    }

    const pedidos = await this.pedidoRepository.find({
      where: whereClause,
      relations: [
        'itens',
        'comanda',
        'comanda.mesa',
        'criadoPor',
        'entreguePor',
      ],
      order: { data: 'DESC' },
      take: filtro.limite || 50,
    });

    const tempos = pedidos.map((pedido) => ({
      pedidoId: pedido.id,
      data: pedido.data,
      mesa: pedido.comanda?.mesa?.numero,
      criadoPor: pedido.criadoPor?.nome || 'Cliente',
      entreguePor: pedido.entreguePor?.nome,
      tempoTotalMinutos: pedido.tempoTotalMinutos,
      entregueEm: pedido.entregueEm,
    }));

    this.logger.log(`✅ Tempos carregados | Total: ${tempos.length}`);

    return tempos;
  }

  async getPerformanceGarcons(filtro: FiltroRelatorio) {
    this.logger.log(`👥 Buscando performance de garçons`);

    const whereClause: any = {};

    if (filtro.dataInicio && filtro.dataFim) {
      whereClause.entregueEm = Between(filtro.dataInicio, filtro.dataFim);
    }

    const pedidos = await this.pedidoRepository.find({
      where: whereClause,
      relations: ['entreguePor', 'itens'],
    });

    const garconsMap = new Map();

    // Buscar itens retirados para calcular tempo de reação
    const itensRetirados = await this.itemPedidoRepository.find({
      where: {
        retiradoPorGarcomId: filtro.funcionarioId || undefined,
        retiradoEm:
          filtro.dataInicio && filtro.dataFim
            ? Between(filtro.dataInicio, filtro.dataFim)
            : undefined,
      },
      relations: ['retiradoPorGarcom'],
    });

    // Mapear itens por garçom para calcular métricas de reação
    const itensRetiradosMap = new Map();
    itensRetirados.forEach((item) => {
      if (item.retiradoPorGarcom) {
        const key = item.retiradoPorGarcom.id;
        if (!itensRetiradosMap.has(key)) {
          itensRetiradosMap.set(key, []);
        }
        itensRetiradosMap.get(key).push(item);
      }
    });

    pedidos.forEach((pedido) => {
      if (pedido.entreguePor) {
        const key = pedido.entreguePor.id;
        const existing = garconsMap.get(key) || {
          funcionarioId: pedido.entreguePor.id,
          funcionarioNome: pedido.entreguePor.nome,
          totalEntregas: 0,
          tempoMedioMinutos: 0,
          totalTempos: 0,
          // Novas métricas
          tempoMedioReacaoMinutos: 0,
          tempoMedioEntregaFinalMinutos: 0,
          totalReacoes: 0,
          totalEntregasFinais: 0,
          somaReacoes: 0,
          somaEntregasFinais: 0,
          percentualSLA: 0,
          totalReacoesDentroSLA: 0,
        };
        existing.totalEntregas++;
        if (pedido.tempoTotalMinutos) {
          existing.totalTempos += pedido.tempoTotalMinutos;
        }

        // Calcular métricas dos itens
        const itensDoGarcom = itensRetiradosMap.get(key) || [];
        itensDoGarcom.forEach((item) => {
          if (
            item.tempoReacaoMinutos !== null &&
            item.tempoReacaoMinutos !== undefined
          ) {
            existing.totalReacoes++;
            existing.somaReacoes += item.tempoReacaoMinutos;
            // SLA: reação < 2min
            if (item.tempoReacaoMinutos < 2) {
              existing.totalReacoesDentroSLA++;
            }
          }
          if (
            item.tempoEntregaFinalMinutos !== null &&
            item.tempoEntregaFinalMinutos !== undefined
          ) {
            existing.totalEntregasFinais++;
            existing.somaEntregasFinais += item.tempoEntregaFinalMinutos;
          }
        });

        garconsMap.set(key, existing);
      }
    });

    const garcons = Array.from(garconsMap.values()).map((g) => ({
      funcionarioId: g.funcionarioId,
      funcionarioNome: g.funcionarioNome,
      totalEntregas: g.totalEntregas,
      tempoMedioMinutos:
        g.totalEntregas > 0 ? Math.round(g.totalTempos / g.totalEntregas) : 0,
      tempoMedioReacaoMinutos:
        g.totalReacoes > 0 ? Math.round(g.somaReacoes / g.totalReacoes) : 0,
      tempoMedioEntregaFinalMinutos:
        g.totalEntregasFinais > 0
          ? Math.round(g.somaEntregasFinais / g.totalEntregasFinais)
          : 0,
      percentualSLA:
        g.totalReacoes > 0
          ? Math.round((g.totalReacoesDentroSLA / g.totalReacoes) * 100)
          : 0,
    }));

    return garcons;
  }

  async getPerformanceAmbientes(_filtro: FiltroRelatorio) {
    this.logger.log(`🍳 Buscando performance de ambientes`);

    const itens = await this.itemPedidoRepository.find({
      relations: ['produto', 'produto.ambiente'],
    });

    const ambientesMap = new Map();

    itens.forEach((item) => {
      if (item.produto?.ambiente) {
        const key = item.produto.ambiente.id;
        const existing = ambientesMap.get(key) || {
          ambienteId: item.produto.ambiente.id,
          ambienteNome: item.produto.ambiente.nome,
          totalPreparados: 0,
          tempoMedioMinutos: 0,
          totalTempos: 0,
        };
        if (item.tempoPreparoMinutos) {
          existing.totalPreparados++;
          existing.totalTempos += item.tempoPreparoMinutos;
        }
        ambientesMap.set(key, existing);
      }
    });

    const ambientes = Array.from(ambientesMap.values()).map((a) => ({
      ...a,
      tempoMedioMinutos:
        a.totalPreparados > 0
          ? Math.round(a.totalTempos / a.totalPreparados)
          : 0,
    }));

    return ambientes;
  }

  async getProdutosMaisVendidos(filtro: FiltroRelatorio) {
    this.logger.log(`📦 Buscando produtos mais vendidos`);

    const whereClause: any = {};

    if (filtro.dataInicio && filtro.dataFim) {
      whereClause.data = Between(filtro.dataInicio, filtro.dataFim);
    }

    const pedidos = await this.pedidoRepository.find({
      where: whereClause,
      relations: ['itens', 'itens.produto'],
    });

    const produtosMap = new Map();

    pedidos.forEach((pedido) => {
      pedido.itens.forEach((item) => {
        if (item.produto) {
          const key = item.produto.id;
          const existing = produtosMap.get(key) || {
            produtoId: item.produto.id,
            produtoNome: item.produto.nome,
            quantidadeVendida: 0,
            valorTotal: 0,
          };
          existing.quantidadeVendida += item.quantidade;
          existing.valorTotal += Number(item.precoUnitario) * item.quantidade;
          produtosMap.set(key, existing);
        }
      });
    });

    const produtos = Array.from(produtosMap.values())
      .sort((a, b) => b.quantidadeVendida - a.quantidadeVendida)
      .slice(0, filtro.limite || 10);

    return produtos;
  }

  async getRankingGarcons(filtro: {
    periodo?: 'hoje' | 'semana' | 'mes';
    ambienteId?: string;
    limite?: number;
  }) {
    this.logger.log(
      `🏆 Gerando ranking de garçons | Período: ${filtro.periodo || 'hoje'}`,
    );

    const { agora, dataInicio } = this.getDataInicioPeriodo(filtro.periodo);

    // Buscar itens entregues no período
    const whereClause: any = {
      status: PedidoStatus.ENTREGUE,
      entregueEm: MoreThanOrEqual(dataInicio),
    };

    const itensEntregues = await this.itemPedidoRepository.find({
      where: whereClause,
      relations: ['garcomEntrega', 'produto', 'produto.ambiente'],
    });

    // Filtrar por ambiente se necessário
    let itensFiltrados = itensEntregues;
    if (filtro.ambienteId) {
      itensFiltrados = itensEntregues.filter(
        (item) => item.produto?.ambiente?.id === filtro.ambienteId,
      );
    }

    // Mapear por garçom
    const garconsMap = new Map();

    itensFiltrados.forEach((item) => {
      if (item.garcomEntregaId && item.garcomEntrega) {
        const key = item.garcomEntregaId;
        const existing = garconsMap.get(key) || {
          funcionarioId: item.garcomEntregaId,
          funcionarioNome: item.garcomEntrega.nome,
          totalEntregas: 0,
          somaReacoes: 0,
          totalReacoes: 0,
          somaEntregasFinais: 0,
          totalEntregasFinais: 0,
          totalReacoesDentroSLA: 0, // < 2min
          totalEntregasRapidas: 0, // reação < 2min
          itens: [],
        };

        if (this.isEntregaValidaGarcom(item, key)) {
          existing.totalEntregas++;
          existing.itens.push(item);

          if (
            item.tempoReacaoMinutos !== null &&
            item.tempoReacaoMinutos !== undefined
          ) {
            existing.totalReacoes++;
            existing.somaReacoes += item.tempoReacaoMinutos;
            if (item.tempoReacaoMinutos < 2) {
              existing.totalReacoesDentroSLA++;
              existing.totalEntregasRapidas++;
            }
          }

          if (
            item.tempoEntregaFinalMinutos !== null &&
            item.tempoEntregaFinalMinutos !== undefined
          ) {
            existing.totalEntregasFinais++;
            existing.somaEntregasFinais += item.tempoEntregaFinalMinutos;
          }
        }

        garconsMap.set(key, existing);
      }
    });

    // Calcular pontuação e ranking
    const garcons = Array.from(garconsMap.values()).filter((g) => g.totalEntregas > 0).map((g) => {
      const tempoMedioReacao =
        g.totalReacoes > 0 ? g.somaReacoes / g.totalReacoes : 0;
      const percentualSLA =
        g.totalReacoes > 0
          ? (g.totalReacoesDentroSLA / g.totalReacoes) * 100
          : 0;

      const pontuacao = this.calcularPontuacaoGarcom(g.itens);

      return {
        funcionarioId: g.funcionarioId,
        funcionarioNome: g.funcionarioNome,
        totalEntregas: g.totalEntregas,
        tempoMedioReacaoMinutos: Math.round(tempoMedioReacao * 10) / 10,
        tempoMedioEntregaFinalMinutos:
          g.totalEntregasFinais > 0
            ? Math.round((g.somaEntregasFinais / g.totalEntregasFinais) * 10) /
              10
            : 0,
        percentualSLA: Math.round(percentualSLA),
        pontos: pontuacao.pontos,
        breakdownPontuacao: pontuacao.breakdownPontuacao,
        entregasRapidas: g.totalEntregasRapidas,
      };
    });

    // Ordenar por pontos (maior para menor)
    garcons.sort((a, b) => b.pontos - a.pontos);

    // Adicionar posição e tendência
    const rankingFinal = garcons
      .slice(0, filtro.limite || 100)
      .map((g, index) => ({
        ...g,
        posicao: index + 1,
        tendencia: 'estavel' as 'subindo' | 'descendo' | 'estavel', // TODO: Comparar com ranking anterior
        medalhas: [], // TODO: Buscar medalhas conquistadas
      }));

    this.logger.log(
      `✅ Ranking gerado | Total garçons: ${rankingFinal.length}`,
    );

    return {
      periodo: filtro.periodo || 'hoje',
      dataInicio,
      dataFim: agora,
      ranking: rankingFinal,
    };
  }

  async getEstatisticasGarcom(
    garcomId: string,
    filtro: { periodo?: 'hoje' | 'semana' | 'mes' },
  ) {
    this.logger.log(`📊 Buscando estatísticas do garçom ${garcomId}`);

    const { agora, dataInicio } = this.getDataInicioPeriodo(filtro.periodo);

    // Buscar itens entregues pelo garçom
    const itens = await this.itemPedidoRepository.find({
      where: {
        status: PedidoStatus.ENTREGUE,
        garcomEntregaId: garcomId,
        entregueEm: MoreThanOrEqual(dataInicio),
      },
      relations: ['produto', 'produto.ambiente'],
      order: { entregueEm: 'ASC' },
    });

    const itensValidos = itens.filter((i) =>
      this.isEntregaValidaGarcom(i, garcomId),
    );
    const pontuacao = this.calcularPontuacaoGarcom(itensValidos);

    // Calcular estatísticas
    const totalEntregas = itensValidos.length;
    const itensComReacao = itensValidos.filter(
      (i) => i.tempoReacaoMinutos !== null,
    );
    const itensComEntregaFinal = itensValidos.filter(
      (i) => i.tempoEntregaFinalMinutos !== null,
    );

    const tempoMedioReacao =
      itensComReacao.length > 0
        ? itensComReacao.reduce((sum, i) => sum + i.tempoReacaoMinutos, 0) /
          itensComReacao.length
        : 0;

    const tempoMedioEntregaFinal =
      itensComEntregaFinal.length > 0
        ? itensComEntregaFinal.reduce(
            (sum, i) => sum + i.tempoEntregaFinalMinutos,
            0,
          ) / itensComEntregaFinal.length
        : 0;

    const entregasRapidas = itensComReacao.filter(
      (i) => i.tempoReacaoMinutos < 2,
    ).length;
    const percentualSLA =
      itensComReacao.length > 0
        ? (entregasRapidas / itensComReacao.length) * 100
        : 0;

    // Evolução por dia (últimos 7 dias)
    const evolucaoDiaria = [];
    for (let i = 6; i >= 0; i--) {
      const dia = new Date(agora);
      dia.setDate(agora.getDate() - i);
      dia.setHours(0, 0, 0, 0);

      const diaFim = new Date(dia);
      diaFim.setHours(23, 59, 59, 999);

      const itensDoDia = itensValidos.filter((item) => {
        const dataItem = new Date(item.entregueEm);
        return dataItem >= dia && dataItem <= diaFim;
      });
      const pontuacaoDia = this.calcularPontuacaoGarcom(itensDoDia);

      evolucaoDiaria.push({
        data: dia.toISOString().split('T')[0],
        totalEntregas: itensDoDia.length,
        pontos: pontuacaoDia.pontos,
      });
    }

    return {
      periodo: filtro.periodo || 'hoje',
      totalEntregas,
      tempoMedioReacaoMinutos: Math.round(tempoMedioReacao * 10) / 10,
      tempoMedioEntregaFinalMinutos:
        Math.round(tempoMedioEntregaFinal * 10) / 10,
      percentualSLA: Math.round(percentualSLA),
      entregasRapidas,
      pontos: pontuacao.pontos,
      breakdownPontuacao: pontuacao.breakdownPontuacao,
      evolucaoDiaria,
    };
  }
}
