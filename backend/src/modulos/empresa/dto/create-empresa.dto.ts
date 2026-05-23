import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsCnpj, IsBrazilianPhone } from '../../../common/validators/pii.decorators';

export class CreateEmpresaDto {
  @ApiProperty({
    description: 'O CNPJ da empresa, apenas números.',
    example: '11222333000181',
  })
  @IsString()
  @IsNotEmpty({ message: 'Informe o CNPJ para continuar.' })
  @IsCnpj({ message: 'O CNPJ informado não parece estar correto. Confira os números e tente novamente.' })
  cnpj: string;

  @ApiProperty({
    description: 'O nome fantasia do estabelecimento.',
    example: 'Pub do Zé',
  })
  @IsString()
  @IsNotEmpty({ message: 'O nome fantasia é obrigatório.' })
  nomeFantasia: string;

  @ApiProperty({
    description: 'A razão social oficial da empresa.',
    example: 'JOSE DA SILVA RESTAURANTE LTDA',
  })
  @IsString()
  @IsNotEmpty({ message: 'A razão social é obrigatória.' })
  razaoSocial: string;

  @ApiProperty({
    description: 'Telefone de contato opcional do estabelecimento.',
    example: '2422223333',
    required: false,
  })
  @IsString()
  @IsOptional()
  @IsBrazilianPhone({ message: 'Informe um celular com DDD para contato (ex: 11987654321).' })
  telefone?: string;

  @ApiProperty({
    description: 'Endereço físico opcional do estabelecimento.',
    example: 'Rua das Flores, 123 - Centro, Petrópolis - RJ',
    required: false,
  })
  @IsString()
  @IsOptional()
  endereco?: string;
}
