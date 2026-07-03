import { Pedido } from '@/types/pedido';
import { getPedidos, getPedidosPorAmbiente } from '@/services/pedidoService';

export const TODOS_AMBIENTES_VALUE = 'todos';

export const carregarPedidosPorFiltro = (ambienteSelecionado: string): Promise<Pedido[]> => {
  if (ambienteSelecionado === TODOS_AMBIENTES_VALUE) {
    return getPedidos();
  }

  return getPedidosPorAmbiente(ambienteSelecionado);
};
