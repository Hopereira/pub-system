import { Comanda } from '../../modulos/comanda/entities/comanda.entity';

export class PublicComandaCreateResponseDto {
  constructor(
    public readonly comanda: Comanda,
    public readonly publicAccessToken: string,
    public readonly expiresAt: string,
  ) {}
}
