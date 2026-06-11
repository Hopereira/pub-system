import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsDateString, IsString } from 'class-validator';

export enum PeriodoAuditoria {
  HOJE = 'hoje',
  ONTEM = 'ontem',
  SETE_DIAS = '7d',
  QUINZE_DIAS = '15d',
  TRINTA_DIAS = '30d',
  NOVENTA_DIAS = '90d',
  MES_ATUAL = 'mes_atual',
  MES_ANTERIOR = 'mes_anterior',
  ANO_ATUAL = 'ano_atual',
  PERSONALIZADO = 'personalizado',
}

export class AuditoriaVendasQueryDto {
  @ApiProperty({
    description: 'Período da auditoria',
    enum: PeriodoAuditoria,
    default: PeriodoAuditoria.HOJE,
    required: false,
  })
  @IsEnum(PeriodoAuditoria)
  @IsOptional()
  periodo?: string = PeriodoAuditoria.HOJE;

  @ApiProperty({
    description: 'Data inicial (YYYY-MM-DD) - obrigatório se período=personalizado',
    required: false,
  })
  @IsDateString()
  @IsOptional()
  dataInicio?: string;

  @ApiProperty({
    description: 'Data final (YYYY-MM-DD) - obrigatório se período=personalizado',
    required: false,
  })
  @IsDateString()
  @IsOptional()
  dataFim?: string;

  @ApiProperty({
    description: 'Hora inicial (HH:mm) para filtrar movimentações',
    required: false,
  })
  @IsString()
  @IsOptional()
  horaInicio?: string;

  @ApiProperty({
    description: 'Hora final (HH:mm) para filtrar movimentações',
    required: false,
  })
  @IsString()
  @IsOptional()
  horaFim?: string;
}

export interface AuditoriaVendasResponseDto {
  periodo: {
    inicio: string;
    fim: string;
    timezone: string;
  };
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
    vendasNoCaixaSemComanda: Array<{
      movimentacaoId: string;
      data: Date;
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
      dataAbertura: Date;
      valorTotal: number;
      movimentacaoId: string;
    }>;
    comandasSemDataFechamentoPersistida: Array<{
      comandaId: string;
      status: string;
      dataAbertura: Date;
      observacao: string;
    }>;
  };
  diagnostico: Array<{
    codigo: string;
    severidade: string;
    mensagem: string;
  }>;
  metadata: {
    tenantId: string;
    geradoEm: string;
    versao: string;
  };
}
