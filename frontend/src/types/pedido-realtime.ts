import { PedidoStatus } from './pedido-status.enum';

export interface PedidoItemStatusAtualizado {
  tenantId: string;
  pedidoId: string;
  itemPedidoId: string;
  itemId?: string;
  statusAnterior?: PedidoStatus;
  statusNovo: PedidoStatus;
  statusAtual?: PedidoStatus;
  pedidoStatus?: PedidoStatus;
  timestamps?: {
    prontoEm?: string | Date | null;
    retiradoEm?: string | Date | null;
    entregueEm?: string | Date | null;
    deixadoNoAmbienteEm?: string | Date | null;
  };
  garcom?: {
    id: string;
    nome: string;
  } | null;
  garcomId?: string;
  garcomNome?: string;
  produto?: {
    id?: string;
    nome?: string;
    ambiente?: { id?: string; nome?: string } | null;
  } | null;
  produtoNome?: string;
  ambienteRetirada?: {
    id?: string;
    nome?: string;
  } | null;
  ambienteId?: string;
  ambienteNome?: string;
  comanda?: {
    id: string;
    cliente?: { id?: string; nome?: string } | null;
    mesa?: { id?: string; numero?: number; nome?: string; ambiente?: string } | null;
    pontoEntrega?: { id?: string; nome?: string; mesaProxima?: number } | null;
  } | null;
  motivo?: string;
  tempoReacaoMinutos?: number | null;
  tempoEntregaFinalMinutos?: number | null;
  tempoEntregaMinutos?: number | null;
}
