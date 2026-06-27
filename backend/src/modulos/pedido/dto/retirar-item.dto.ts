import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RetirarItemDto {
  @ApiProperty({
    description: 'Payload reservado para futuras extensões da retirada',
    required: false,
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacao?: string;
}
