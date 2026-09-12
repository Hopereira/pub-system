import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { IsCpf, IsBrazilianPhone } from '../../../common/validators/pii.decorators';

export class CreateClienteRapidoDto {
  @ApiProperty({
    description: 'Nome do cliente',
    example: 'João Silva',
  })
  @IsNotEmpty({ message: 'O nome é obrigatório' })
  @IsString()
  nome: string;

  @ApiProperty({
    description: 'CPF do cliente (apenas números)',
    example: '12345678900',
    required: false,
  })
  @IsOptional()
  @IsString()
  @IsCpf({ message: 'O CPF informado não parece estar correto. Confira os números e tente novamente.' })
  cpf?: string;

  @ApiProperty({
    description: 'Telefone do cliente',
    example: '11987654321',
    required: false,
  })
  @IsOptional()
  @IsString()
  @IsBrazilianPhone({ message: 'Inclua o DDD no número do celular.' })
  telefone?: string;
}
