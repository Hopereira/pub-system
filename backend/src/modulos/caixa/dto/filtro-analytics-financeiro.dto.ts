import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsDateString, IsString, IsNumberString, IsArray, IsBooleanString } from 'class-validator';
import { Transform } from 'class-transformer';

export enum PeriodoFinanceiro {
  HOJE = 'hoje',
  ONTEM = 'ontem',
  SEMANA = '7d',
  QUINZE_DIAS = '15d',
  TRINTA_DIAS = '30d',
  NOVENTA_DIAS = '90d',
  MES_ATUAL = 'mes_atual',
  MES_ANTERIOR = 'mes_anterior',
  ANO_ATUAL = 'ano_atual',
  PERSONALIZADO = 'personalizado',
}

export enum AgrupamentoFinanceiro {
  DIA = 'dia',
  HORA = 'hora',
  SEMANA = 'semana',
  MES = 'mes',
  FORMA_PAGAMENTO = 'formaPagamento',
  PRODUTO = 'produto',
  CATEGORIA = 'categoria',
  FUNCIONARIO = 'funcionario',
  MESA = 'mesa',
  AMBIENTE = 'ambiente',
  CAIXA = 'caixa',
}

export class FiltroAnalyticsFinanceiroDto {
  @ApiProperty({
    description: 'Período do relatório',
    enum: PeriodoFinanceiro,
    default: PeriodoFinanceiro.HOJE,
    required: false,
  })
  @IsEnum(PeriodoFinanceiro)
  @IsOptional()
  periodo?: PeriodoFinanceiro = PeriodoFinanceiro.HOJE;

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
    description: 'Hora inicial (HH:mm)',
    required: false,
  })
  @IsString()
  @IsOptional()
  horaInicio?: string;

  @ApiProperty({
    description: 'Hora final (HH:mm)',
    required: false,
  })
  @IsString()
  @IsOptional()
  horaFim?: string;

  @ApiProperty({
    description: 'Forma de pagamento',
    required: false,
  })
  @IsString()
  @IsOptional()
  formaPagamento?: string;

  @ApiProperty({
    description: 'Lista de formas de pagamento',
    required: false,
    type: [String],
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value === 'string') return value.split(',');
    return value;
  })
  formasPagamento?: string[];

  @ApiProperty({
    description: 'ID do caixa',
    required: false,
  })
  @IsString()
  @IsOptional()
  caixaId?: string;

  @ApiProperty({
    description: 'ID da abertura de caixa',
    required: false,
  })
  @IsString()
  @IsOptional()
  aberturaCaixaId?: string;

  @ApiProperty({
    description: 'ID do funcionário',
    required: false,
  })
  @IsString()
  @IsOptional()
  funcionarioId?: string;

  @ApiProperty({
    description: 'ID do garçom',
    required: false,
  })
  @IsString()
  @IsOptional()
  garcomId?: string;

  @ApiProperty({
    description: 'ID da mesa',
    required: false,
  })
  @IsString()
  @IsOptional()
  mesaId?: string;

  @ApiProperty({
    description: 'ID do ambiente',
    required: false,
  })
  @IsString()
  @IsOptional()
  ambienteId?: string;

  @ApiProperty({
    description: 'ID do produto',
    required: false,
  })
  @IsString()
  @IsOptional()
  produtoId?: string;

  @ApiProperty({
    description: 'ID da categoria',
    required: false,
  })
  @IsString()
  @IsOptional()
  categoriaId?: string;

  @ApiProperty({
    description: 'ID da comanda',
    required: false,
  })
  @IsString()
  @IsOptional()
  comandaId?: string;

  @ApiProperty({
    description: 'ID do pedido',
    required: false,
  })
  @IsString()
  @IsOptional()
  pedidoId?: string;

  @ApiProperty({
    description: 'ID do turno',
    required: false,
  })
  @IsString()
  @IsOptional()
  turnoId?: string;

  @ApiProperty({
    description: 'Valor mínimo da venda',
    required: false,
  })
  @IsNumberString()
  @IsOptional()
  valorMinimo?: string;

  @ApiProperty({
    description: 'Valor máximo da venda',
    required: false,
  })
  @IsNumberString()
  @IsOptional()
  valorMaximo?: string;

  @ApiProperty({
    description: 'Agrupar resultados por',
    enum: AgrupamentoFinanceiro,
    required: false,
  })
  @IsEnum(AgrupamentoFinanceiro)
  @IsOptional()
  agruparPor?: AgrupamentoFinanceiro;

  @ApiProperty({
    description: 'Comparar com período anterior',
    default: false,
    required: false,
  })
  @IsBooleanString()
  @IsOptional()
  compararComPeriodoAnterior?: string;

  @ApiProperty({
    description: 'Limite de resultados',
    default: 100,
    required: false,
  })
  @IsNumberString()
  @IsOptional()
  limit?: string;
}
