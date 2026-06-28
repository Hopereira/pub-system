// Hook para escutar atualizações de TODOS os pedidos via WebSocket
import { useState, useEffect, useCallback } from 'react';
import { Pedido } from '@/types/pedido';
import { PedidoItemStatusAtualizado } from '@/types/pedido-realtime';
import { logger } from '@/lib/logger';
import { useSocket } from '@/context/SocketContext';
import { useAuth } from '@/context/AuthContext';
import { isEventoDoTenant } from '@/utils/pedidoRealtime';

// Envolve o pedido com um timestamp para garantir que o useEffect re-dispara
// mesmo quando dois eventos chegam com o mesmo pedidoId em < 3s
interface PedidoEvento {
  pedido: Pedido;
  ts: number;
}

interface UsePedidosSubscriptionReturn {
  novoPedido: Pedido | null;
  pedidoAtualizado: Pedido | null;
  itemStatusAtualizado: PedidoItemStatusAtualizado | null;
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
  const [itemStatusEvento, setItemStatusEvento] = useState<{
    evento: PedidoItemStatusAtualizado;
    ts: number;
  } | null>(null);
  
  // ✅ Usa socket compartilhado do contexto
  const { isConnected, subscribe, unsubscribe } = useSocket();
  const { user } = useAuth();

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

  const handleItemStatusAtualizado = useCallback((evento: PedidoItemStatusAtualizado) => {
    if (!isEventoDoTenant(evento, user)) {
      logger.warn('Evento de pedido ignorado por tenant divergente', {
        module: 'usePedidosSubscription',
        data: {
          eventTenantId: evento.tenantId,
          userTenantId: user?.empresaId,
          pedidoId: evento.pedidoId,
          itemPedidoId: evento.itemPedidoId,
        },
      });
      return;
    }

    logger.log('🔄 Status de item atualizado via WS', {
      module: 'usePedidosSubscription',
      data: {
        pedidoId: evento.pedidoId,
        itemPedidoId: evento.itemPedidoId,
        statusNovo: evento.statusNovo,
      },
    });
    setItemStatusEvento({ evento, ts: Date.now() });
  }, [user]);

  useEffect(() => {
    // ✅ Inscreve nos eventos usando o socket compartilhado
    subscribe('novo_pedido', handleNovoPedido);
    subscribe('status_atualizado', handlePedidoAtualizado);
    subscribe('pedido_item_status_atualizado', handleItemStatusAtualizado);
    subscribe('item_entregue', handleItemStatusAtualizado);

    // Cleanup ao desmontar
    return () => {
      unsubscribe('novo_pedido', handleNovoPedido);
      unsubscribe('status_atualizado', handlePedidoAtualizado);
      unsubscribe('pedido_item_status_atualizado', handleItemStatusAtualizado);
      unsubscribe('item_entregue', handleItemStatusAtualizado);
    };
  }, [subscribe, unsubscribe, handleNovoPedido, handlePedidoAtualizado, handleItemStatusAtualizado]);

  return {
    novoPedido: novoEvento?.pedido ?? null,
    pedidoAtualizado: atualizadoEvento?.pedido ?? null,
    itemStatusAtualizado: itemStatusEvento?.evento ?? null,
    isConnected,
  };
};
