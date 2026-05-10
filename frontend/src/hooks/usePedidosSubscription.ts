// Hook para escutar atualizações de TODOS os pedidos via WebSocket
import { useState, useEffect, useCallback } from 'react';
import { Pedido } from '@/types/pedido';
import { logger } from '@/lib/logger';
import { useSocket } from '@/context/SocketContext';

// Envolve o pedido com um timestamp para garantir que o useEffect re-dispara
// mesmo quando dois eventos chegam com o mesmo pedidoId em < 3s
interface PedidoEvento {
  pedido: Pedido;
  ts: number;
}

interface UsePedidosSubscriptionReturn {
  novoPedido: Pedido | null;
  pedidoAtualizado: Pedido | null;
  isConnected: boolean;
}

/**
 * Hook para escutar atualizações de TODOS os pedidos via WebSocket
 * Usado na página de Supervisão de Pedidos (ADMIN/GERENTE)
 * 
 * ✅ OTIMIZADO: Usa SocketContext único ao invés de criar nova conexão
 */
export const usePedidosSubscription = (): UsePedidosSubscriptionReturn => {
  const [novoEvento, setNovoEvento] = useState<PedidoEvento | null>(null);
  const [atualizadoEvento, setAtualizadoEvento] = useState<PedidoEvento | null>(null);
  
  // ✅ Usa socket compartilhado do contexto
  const { isConnected, subscribe, unsubscribe } = useSocket();

  // Handler para novo pedido
  const handleNovoPedido = useCallback((pedido: Pedido) => {
    logger.log('🆕 Novo pedido recebido (supervisão)', {
      module: 'usePedidosSubscription',
      data: { pedidoId: pedido.id, itens: pedido.itens?.length },
    });
    setNovoEvento({ pedido, ts: Date.now() });
  }, []);

  // Handler para pedido atualizado
  const handlePedidoAtualizado = useCallback((pedido: Pedido) => {
    logger.log('🔄 Status atualizado (supervisão)', {
      module: 'usePedidosSubscription',
      data: { pedidoId: pedido.id },
    });
    setAtualizadoEvento({ pedido, ts: Date.now() });
  }, []);

  useEffect(() => {
    // ✅ Inscreve nos eventos usando o socket compartilhado
    subscribe('novo_pedido', handleNovoPedido);
    subscribe('status_atualizado', handlePedidoAtualizado);

    // Cleanup ao desmontar
    return () => {
      unsubscribe('novo_pedido', handleNovoPedido);
      unsubscribe('status_atualizado', handlePedidoAtualizado);
    };
  }, [subscribe, unsubscribe, handleNovoPedido, handlePedidoAtualizado]);

  return {
    novoPedido: novoEvento?.pedido ?? null,
    pedidoAtualizado: atualizadoEvento?.pedido ?? null,
    isConnected,
  };
};
