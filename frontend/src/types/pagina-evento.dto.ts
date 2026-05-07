export interface CreatePaginaEventoDto {
  titulo: string;
  corPrimaria?: string;
  fonte?: string;
  tamanhoFonte?: number;
}

export interface UpdatePaginaEventoDto {
  titulo?: string;
  ativa?: boolean;
  corPrimaria?: string;
  fonte?: string;
  tamanhoFonte?: number;
}