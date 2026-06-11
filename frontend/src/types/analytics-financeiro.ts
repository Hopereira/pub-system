// Tipos para Analytics Financeiro V2 (Dashboard/Relatórios Híbrido)
// Fonte: MovimentacaoCaixa tipo=VENDA

export interface PeriodoRelatorio {
  inicio: string;
  fim: string;
  timezone: string;
}

export interface ResumoFinanceiro {
  totalVendas: number;
  quantidadeVendas: number;
  ticketMedio: number;
  maiorVenda: number;
  menorVenda: number;
  ultimaVendaEm: string | null;
}

export interface ComparativoPeriodo {
  periodoAnteriorTotal: number;
  variacaoPercentual: number;
}

export interface AgrupamentoFormaPagamento {
  formaPagamento: string;
  quantidade: number;
  total: number;
}

export interface AgrupamentoDia {
  data: string;
  quantidade: number;
  total: number;
}

export interface AgrupamentoHora {
  hora: string;
  quantidade: number;
  total: number;
}

export interface AgrupamentoSemana {
  semana: string;
  ano: number;
  semanaDoAno: number;
  quantidade: number;
  total: number;
}

export interface AgrupamentoMes {
  mes: string;
  ano: number;
  mesNumero: number;
  quantidade: number;
  total: number;
}

export interface AgrupamentoCaixa {
  caixaId: string;
  aberturaCaixaId: string;
  quantidade: number;
  total: number;
}

export interface AgrupamentoFuncionario {
  funcionarioId: string;
  funcionarioNome: string;
  quantidade: number;
  total: number;
}

export interface ProdutoVendidoFinanceiro {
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
}

export interface MetadataProdutos {
  movimentacoesSemComandaId: number;
  comandasFinanceirasConsideradas: number;
  produtosFinanceirosConsiderados: number;
  totalVendidoNoPeriodo: number;
}

export interface MetadataRelatorio {
  tenantId: string;
  geradoEm: string;
  versao: string;
  totalRegistros: number;
  produtos: MetadataProdutos;
}

export interface RelatorioFinanceiroCompleto {
  periodo: PeriodoRelatorio;
  financeiro: ResumoFinanceiro;
  porFormaPagamento: AgrupamentoFormaPagamento[];
  porDia: AgrupamentoDia[];
  porHora: AgrupamentoHora[];
  porSemana: AgrupamentoSemana[];
  porMes: AgrupamentoMes[];
  porCaixa: AgrupamentoCaixa[];
  porFuncionario: AgrupamentoFuncionario[];
  produtosMaisVendidos: ProdutoVendidoFinanceiro[];
  comparativo: ComparativoPeriodo | null;
  metadata: MetadataRelatorio;
}

// Filtros para relatório financeiro
export interface FiltroRelatorioFinanceiro {
  periodo?: 'hoje' | 'ontem' | '7d' | '15d' | '30d' | '90d' | 'mes_atual' | 'mes_anterior' | 'ano_atual' | 'personalizado';
  dataInicio?: string;
  dataFim?: string;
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
  agruparPor?: 'dia' | 'hora' | 'semana' | 'mes' | 'formaPagamento' | 'produto' | 'categoria' | 'funcionario' | 'mesa' | 'ambiente' | 'caixa';
  compararComPeriodoAnterior?: boolean;
  limit?: number;
}

// Auditoria
export interface DiagnosticoAuditoria {
  codigo: string;
  severidade: 'info' | 'warning' | 'error';
  mensagem: string;
}

export interface CaixaAuditoria {
  totalVendas: number;
  quantidadeMovimentacoesVenda: number;
  movimentacoesSemComandaId: number;
}

export interface OperacionalAuditoria {
  totalPedidosCriados: number;
  quantidadePedidosCriados: number;
  quantidadeComandasAbertasNoPeriodo: number;
  quantidadeComandasFechadasAtualmente: number;
}

export interface ProdutosAuditoria {
  totalProdutosVendidosFinanceiro: number;
  quantidadeProdutosVendidosFinanceiro: number;
}

export interface DivergenciaAuditoria {
  temDivergencia: boolean;
  valorDiferencaCaixaVsPedidosCriados: number;
  vendasNoCaixaSemComanda: Array<{
    movimentacaoId: string;
    data: string;
    hora: string;
    valor: number;
    formaPagamento: string;
  }>;
  pedidosCriadosForaDoPeriodoMasPagosNoPeriodo: Array<{
    pedidoId: string;
    comandaId: string;
    pedidoCriadoEm: string;
    vendaRegistradaEm: string | null;
    valorPedido: number;
    valorCaixa: number;
  }>;
  pedidosCriadosNoPeriodoMasNaoPagos: Array<{
    pedidoId: string;
    comandaId: string;
    pedidoCriadoEm: string;
    statusPedido: string;
    statusComanda: string;
    valorPedido: number;
  }>;
  comandasComVendaNoCaixa: Array<{
    comandaId: string;
    status: string;
    dataAbertura: string;
    valorTotal: number;
    movimentacaoId: string;
  }>;
  comandasSemDataFechamentoPersistida: Array<{
    comandaId: string;
    status: string;
    dataAbertura: string;
    observacao: string;
  }>;
}

export interface AuditoriaVendasDashboard {
  periodo: PeriodoRelatorio;
  caixa: CaixaAuditoria;
  operacional: OperacionalAuditoria;
  produtos: ProdutosAuditoria;
  divergencias: DivergenciaAuditoria;
  diagnostico: DiagnosticoAuditoria[];
  metadata: {
    tenantId: string;
    geradoEm: string;
    versao: string;
  };
}

export interface FiltroAuditoria {
  periodo?: string;
  dataInicio?: string;
  dataFim?: string;
  horaInicio?: string;
  horaFim?: string;
}
