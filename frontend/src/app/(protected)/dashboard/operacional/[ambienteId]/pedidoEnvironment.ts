import { Pedido } from '@/types/pedido';

/** Retorna uma cópia do pedido contendo apenas itens destinados ao ambiente. */
export function filtrarPedidoPorAmbiente(pedido: Pedido, ambienteId: string): Pedido {
  return {
    ...pedido,
    itens: pedido.itens.filter(item => item.produto?.ambiente?.id === ambienteId),
  };
}
