import { ApiProperty } from '@nestjs/swagger';

/**
 * Projeção mínima usada pelas rotas públicas de cliente.
 * Cliente continua sendo uma identidade global por CPF, mas a entidade
 * completa não deve atravessar a fronteira pública.
 */
export class PublicClienteIdentityDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador global do cliente.',
  })
  id: string;

  @ApiProperty({ description: 'Nome público do cliente.' })
  nome: string;

  @ApiProperty({ description: 'CPF normalizado do cliente.' })
  cpf: string;
}
