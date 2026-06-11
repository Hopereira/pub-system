import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsDateString } from 'class-validator';

export enum PeriodoAuditoria {
  HOJE = 'hoje',
  MES = 'mes',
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
  periodo?: PeriodoAuditoria = PeriodoAuditoria.HOJE;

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
}

export interface AuditoriaVendasResponseDto {
  periodo: {
    tipo: string;
    inicio: string;
    fim: string;
  };
  caixa: {
    totalVendas: number;
    quantidadeMovimentacoesVenda: number;
    aberturasCaixaIds: string[];
  };
  pedidos: {
    totalPedidosFechados: number;
    quantidadePedidosFechados: number;
    comandasFechadasIds: string[];
  };
  divergencia: {
    valor: number;
    temDivergencia: boolean;
    percentualDiferenca: number;
  };
  possiveisProblemas: string[];
  comandasComPedidoSemVendaNoCaixa: Array<{
    comandaId: string;
    valor: number;
    formaPagamento: string;
    dataFechamento: string;
    funcionarioId: string;
  }>;
  vendasNoCaixaSemPedidoRelacionado: Array<{
    movimentacaoId: string;
    valor: number;
    formaPagamento: string;
    dataMovimentacao: string;
    comandaId?: string;
  }>;
  metadata: {
    tenantId: string;
    geradoEm: string;
    versaoAuditoria: string;
  };
}
