import api from './api';
import {
  AberturaCaixa,
  FechamentoCaixa,
  Sangria,
  Suprimento,
  MovimentacaoCaixa,
  ResumoCaixa,
  FormaPagamento,
} from '@/types/caixa';
import {
  RelatorioFinanceiroCompleto,
  FiltroRelatorioFinanceiro,
  AuditoriaVendasDashboard,
  FiltroAuditoria,
} from '@/types/analytics-financeiro';
import { logger } from '@/lib/logger';

export const caixaService = {
  /**
   * Abrir caixa (requer turno ativo)
   */
  async abrirCaixa(data: {
    turnoFuncionarioId?: string;
    valorInicial: number;
    observacao?: string;
  }): Promise<AberturaCaixa> {
    try {
      const response = await api.post('/caixa/abertura', data);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao abrir caixa:', error);
      throw error;
    }
  },

  /**
   * Fechar caixa
   */
  async fecharCaixa(data: {
    aberturaCaixaId: string;
    valorInformadoDinheiro: number;
    valorInformadoPix: number;
    valorInformadoDebito: number;
    valorInformadoCredito: number;
    valorInformadoValeRefeicao: number;
    valorInformadoValeAlimentacao: number;
    observacao?: string;
    forcarFechamento?: boolean;
  }): Promise<FechamentoCaixa> {
    try {
      const response = await api.post('/caixa/fechamento', data);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao fechar caixa:', error);
      throw error;
    }
  },

  /**
   * Registrar sangria
   */
  async registrarSangria(data: {
    aberturaCaixaId: string;
    valor: number;
    motivo: string;
    observacao?: string;
    autorizadoPor?: string;
  }): Promise<Sangria> {
    try {
      const response = await api.post('/caixa/sangria', data);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao registrar sangria:', error);
      throw error;
    }
  },

  /**
   * Registrar suprimento
   */
  async registrarSuprimento(data: {
    aberturaCaixaId: string;
    valor: number;
    motivo: string;
    observacao?: string;
  }): Promise<Suprimento> {
    try {
      const response = await api.post('/caixa/suprimento', data);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao registrar suprimento:', error);
      throw error;
    }
  },

  /**
   * Registrar venda (fechamento de comanda)
   */
  async registrarVenda(data: {
    aberturaCaixaId: string;
    valor: number;
    formaPagamento: FormaPagamento;
    comandaId: string;
    comandaNumero?: string;
    descricao?: string;
  }): Promise<MovimentacaoCaixa> {
    try {
      const response = await api.post('/caixa/venda', data);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao registrar venda:', error);
      throw error;
    }
  },

  /**
   * Obter caixa aberto (com ou sem turnoId)
   * Se não informar turnoId, busca qualquer caixa aberto
   */
  async getCaixaAberto(turnoFuncionarioId?: string): Promise<AberturaCaixa | null> {
    try {
      const url = turnoFuncionarioId 
        ? `/caixa/aberto?turnoId=${turnoFuncionarioId}`
        : '/caixa/aberto';
      const response = await api.get(url);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar caixa aberto:', error);
      return null;
    }
  },

  /**
   * Obter caixa aberto do funcionário específico (isolamento de caixas)
   */
  async getCaixaAbertoPorFuncionario(funcionarioId: string): Promise<AberturaCaixa | null> {
    try {
      const response = await api.get(`/caixa/aberto?funcionarioId=${funcionarioId}`);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar caixa aberto do funcionário:', error);
      return null;
    }
  },

  /**
   * Obter todos os caixas abertos (apenas para admin/gestor)
   */
  async getTodosCaixasAbertos(): Promise<AberturaCaixa[]> {
    try {
      const response = await api.get('/caixa/aberto/todos');
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar todos os caixas abertos:', error);
      return [];
    }
  },

  /**
   * Obter qualquer caixa aberto no momento (não requer turnoId)
   * Alias para getCaixaAberto() sem parâmetros
   * @deprecated Use getCaixaAbertoPorFuncionario para garantir isolamento
   */
  async getCaixaAbertoAtual(): Promise<AberturaCaixa | null> {
    return this.getCaixaAberto();
  },

  /**
   * Obter resumo completo do caixa
   */
  async getResumoCaixa(aberturaCaixaId: string): Promise<ResumoCaixa> {
    try {
      const response = await api.get(`/caixa/${aberturaCaixaId}/resumo`);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar resumo do caixa:', error);
      throw error;
    }
  },

  /**
   * Listar movimentações do caixa
   */
  async getMovimentacoes(aberturaCaixaId: string): Promise<MovimentacaoCaixa[]> {
    try {
      const response = await api.get(`/caixa/${aberturaCaixaId}/movimentacoes`);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar movimentações:', error);
      throw error;
    }
  },

  /**
   * Listar sangrias do caixa
   */
  async getSangrias(aberturaCaixaId: string): Promise<Sangria[]> {
    try {
      const response = await api.get(`/caixa/${aberturaCaixaId}/sangrias`);
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar sangrias:', error);
      throw error;
    }
  },

  /**
   * Histórico de fechamentos
   */
  async getHistoricoFechamentos(params?: {
    funcionarioId?: string;
    dataInicio?: string;
    dataFim?: string;
  }): Promise<FechamentoCaixa[]> {
    try {
      const response = await api.get('/caixa/historico', { params });
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar histórico:', error);
      throw error;
    }
  },

  /**
   * Relatório de vendas por caixa (funcionário)
   * ADMIN vê todos os caixas, CAIXA vê apenas o próprio
   */
  async getRelatorioVendasPorCaixa(params?: {
    periodo?: 'hoje' | 'semana' | 'mes' | 'personalizado';
    dataInicio?: string;
    dataFim?: string;
    funcionarioId?: string;
  }): Promise<RelatorioVendasPorCaixa> {
    try {
      const response = await api.get('/caixa/relatorio/vendas-por-caixa', { params });
      return response.data;
    } catch (error: unknown) {
      console.error('Erro ao buscar relatório de vendas por caixa:', error);
      throw error;
    }
  },

  /**
   * Relatório financeiro completo (V2)
   * Fonte: MovimentacaoCaixa tipo=VENDA
   */
  async getRelatorioFinanceiro(filtro?: FiltroRelatorioFinanceiro): Promise<RelatorioFinanceiroCompleto> {
    try {
      logger.log('💰 Buscando relatório financeiro', {
        module: 'CaixaService',
        data: filtro,
      });

      const params = new URLSearchParams();
      
      if (filtro?.periodo) params.append('periodo', filtro.periodo);
      if (filtro?.dataInicio) params.append('dataInicio', filtro.dataInicio);
      if (filtro?.dataFim) params.append('dataFim', filtro.dataFim);
      if (filtro?.horaInicio) params.append('horaInicio', filtro.horaInicio);
      if (filtro?.horaFim) params.append('horaFim', filtro.horaFim);
      if (filtro?.formaPagamento) params.append('formaPagamento', filtro.formaPagamento);
      if (filtro?.formasPagamento?.length) {
        filtro.formasPagamento.forEach(fp => params.append('formasPagamento', fp));
      }
      if (filtro?.caixaId) params.append('caixaId', filtro.caixaId);
      if (filtro?.aberturaCaixaId) params.append('aberturaCaixaId', filtro.aberturaCaixaId);
      if (filtro?.funcionarioId) params.append('funcionarioId', filtro.funcionarioId);
      if (filtro?.garcomId) params.append('garcomId', filtro.garcomId);
      if (filtro?.mesaId) params.append('mesaId', filtro.mesaId);
      if (filtro?.ambienteId) params.append('ambienteId', filtro.ambienteId);
      if (filtro?.produtoId) params.append('produtoId', filtro.produtoId);
      if (filtro?.categoriaId) params.append('categoriaId', filtro.categoriaId);
      if (filtro?.comandaId) params.append('comandaId', filtro.comandaId);
      if (filtro?.pedidoId) params.append('pedidoId', filtro.pedidoId);
      if (filtro?.turnoId) params.append('turnoId', filtro.turnoId);
      if (filtro?.valorMinimo !== undefined) params.append('valorMinimo', filtro.valorMinimo.toString());
      if (filtro?.valorMaximo !== undefined) params.append('valorMaximo', filtro.valorMaximo.toString());
      if (filtro?.agruparPor) params.append('agruparPor', filtro.agruparPor);
      if (filtro?.compararComPeriodoAnterior) params.append('compararComPeriodoAnterior', 'true');
      if (filtro?.limit) params.append('limit', filtro.limit.toString());

      const response = await api.get<RelatorioFinanceiroCompleto>(
        `/caixa/analytics/resumo?${params.toString()}`
      );

      logger.log('✅ Relatório financeiro carregado', {
        module: 'CaixaService',
        data: {
          totalVendas: response.data.financeiro.totalVendas,
          quantidade: response.data.financeiro.quantidadeVendas,
          versao: response.data.metadata.versao,
        },
      });

      return response.data;
    } catch (error) {
      logger.error('❌ Erro ao buscar relatório financeiro', {
        module: 'CaixaService',
        error: error as Error,
      });
      throw error;
    }
  },

  /**
   * Auditoria de vendas dashboard (V2)
   * Compara vendas financeiras (caixa) vs pedidos operacionais
   */
  async getAuditoriaVendasDashboard(filtro?: FiltroAuditoria): Promise<AuditoriaVendasDashboard> {
    try {
      logger.log('🔍 Buscando auditoria de vendas', {
        module: 'CaixaService',
        data: filtro,
      });

      const params = new URLSearchParams();
      
      if (filtro?.periodo) params.append('periodo', filtro.periodo);
      if (filtro?.dataInicio) params.append('dataInicio', filtro.dataInicio);
      if (filtro?.dataFim) params.append('dataFim', filtro.dataFim);
      if (filtro?.horaInicio) params.append('horaInicio', filtro.horaInicio);
      if (filtro?.horaFim) params.append('horaFim', filtro.horaFim);

      const response = await api.get<AuditoriaVendasDashboard>(
        `/caixa/auditoria/vendas-dashboard?${params.toString()}`
      );

      logger.log('✅ Auditoria carregada', {
        module: 'CaixaService',
        data: {
          totalCaixa: response.data.caixa.totalVendas,
          totalOperacional: response.data.operacional.totalPedidosCriados,
          divergencias: response.data.divergencias.temDivergencia,
          versao: response.data.metadata.versao,
        },
      });

      return response.data;
    } catch (error) {
      logger.error('❌ Erro ao buscar auditoria de vendas', {
        module: 'CaixaService',
        error: error as Error,
      });
      throw error;
    }
  },
};

// Tipos para o relatório de vendas por caixa
export interface CaixaVendas {
  funcionarioId: string;
  funcionarioNome: string;
  totalVendas: number;
  quantidadeVendas: number;
  porFormaPagamento: Record<string, { valor: number; quantidade: number }>;
}

export interface RelatorioVendasPorCaixa {
  periodo: {
    tipo: 'hoje' | 'semana' | 'mes' | 'personalizado';
    dataInicio: string;
    dataFim: string;
  };
  caixas: CaixaVendas[];
  resumo: {
    totalGeral: number;
    quantidadeTotal: number;
    ticketMedio: number;
    quantidadeCaixas: number;
    porFormaPagamento: Record<string, { valor: number; quantidade: number }>;
  };
}

export default caixaService;
