import { ApiProperty } from '@nestjs/swagger';

export class RetirarItemDto {
  @ApiProperty({
    description: 'Payload reservado para futuras extensões da retirada',
    required: false,
  })
  observacao?: string;
}
