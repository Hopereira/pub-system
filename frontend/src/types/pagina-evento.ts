// Caminho: frontend/src/types/pagina-evento.ts
// Tipo baseado na entidade backend: pagina-evento.entity.ts

export interface PaginaEvento {
  id: string;
  titulo: string;
  urlImagem?: string | null;
  ativa: boolean;
  // Campos de tema para customização visual
  corPrimaria?: string;
  fonte?: string;
  tamanhoFonte?: number;
  criadoEm: string; // ISO date string do backend
  atualizadoEm: string; // ISO date string do backend
}
