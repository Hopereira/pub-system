export class PublicComandaAccessDto {
  constructor(
    public readonly comandaId: string,
    public readonly publicAccessToken: string,
    public readonly expiresAt: string,
  ) {}
}
