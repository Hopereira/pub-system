// backend/src/modulos/cliente/dto/create-cliente.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { IsCpf, IsBrazilianPhone } from '../../../common/validators/pii.decorators';

export class CreateClienteDto {
  @ApiProperty({
    description: 'O nome completo do cliente.',
    example: 'João da Silva',
  })
  @IsString()
  @IsNotEmpty({ message: 'O nome não pode ser vazio.' })
  nome: string;

  @ApiProperty({
    description: 'O CPF do cliente, apenas números.',
    example: '12345678901',
  })
  @IsString()
  @IsNotEmpty({ message: 'Informe o CPF para continuar.' })
  @IsCpf({ message: 'O CPF informado não parece estar correto. Confira os números e tente novamente.' })
  cpf: string;

  @ApiProperty({
    description: 'O email opcional do cliente.',
    example: 'joao.silva@email.com',
    required: false,
  })
  @IsEmail({}, { message: 'O e-mail informado não parece estar correto. Confira e tente novamente.' })
  @IsOptional()
  email?: string;

  @ApiProperty({
    description: 'O celular opcional do cliente.',
    example: '21999998888',
    required: false,
  })
  @IsString()
  @IsOptional()
  @IsBrazilianPhone({ message: 'O celular informado não parece estar correto. Use um número com DDD (ex: 21999998888).' })
  celular?: string;
}
