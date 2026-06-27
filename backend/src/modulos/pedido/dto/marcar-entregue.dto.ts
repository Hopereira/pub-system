import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class MarcarEntregueDto {
  @ApiProperty({
    description: 'Payload reservado para futuras extensões da entrega',
    required: false,
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacao?: string;
}
