export interface ClienteBuscaDto {
  id: string;
  nome: string;
  cpf: string | null;
  comandas: ClienteBuscaComandaDto[];
}

interface ClienteBuscaComandaDto {
  id: string;
  status: string;
  mesa?: {
    id: string;
    numero: number;
    ambiente?: { id: string; nome: string };
  };
  pontoEntrega?: { id: string; nome: string };
}
