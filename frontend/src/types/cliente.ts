// Caminho: frontend/src/types/cliente.ts
// Tipo baseado na entidade backend: cliente.entity.ts

import { Ambiente } from './ambiente';
import { PontoEntrega } from './ponto-entrega';
import { Mesa } from './mesa';

export interface Cliente {
  id: string;
  cpf: string;
  nome: string;
  email?: string;
  telefone?: string;
  celular?: string;
  ambienteId?: string;
  ambiente?: Ambiente;
  pontoEntregaId?: string;
  pontoEntrega?: PontoEntrega;
  comandas?: Array<{
    id: string;
    status: string;
    mesa?: Mesa | null;
    pontoEntrega?: PontoEntrega | null;
  }>;
  criadoEm?: string;
  atualizadoEm?: string;
}

// Re-exportar para compatibilidade com imports existentes
export type { Cliente as ClienteType };
