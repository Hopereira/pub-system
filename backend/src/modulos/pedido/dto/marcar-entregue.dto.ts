import { ApiProperty } from '@nestjs/swagger';

export class MarcarEntregueDto {
  @ApiProperty({
    description: 'Payload reservado para futuras extensões da entrega',
    required: false,
  })
  observacao?: string;
}
