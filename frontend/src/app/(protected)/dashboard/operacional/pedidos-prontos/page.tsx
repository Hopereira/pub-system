'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { RefreshCw, Package, Filter, WifiOff, Wifi, Clock } from 'lucide-react';
import { getPedidosProntos, marcarComoEntregue, retirarItem } from '@/services/pedidoService';
import { getAmbientes } from '@/services/ambienteService';
import { useAuth } from '@/context/AuthContext';
import { useTurno } from '@/context/TurnoContext';
import { CardCheckIn } from '@/components/turno/CardCheckIn';
import { Ambiente } from '@/types/ambiente';
import { PedidoProntoCard } from '@/components/pedidos/PedidoProntoCard';
import { DeixarNoAmbienteModal } from '@/components/pedidos/DeixarNoAmbienteModal';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { logger } from '@/lib/logger';
import { toast } from 'sonner';
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';

interface PedidoPronto {
  pedidoId: string;
  comandaId: string;
  cliente: string;
  local: {
    tipo: 'MESA' | 'PONTO_ENTREGA';
    mesa?: { numero: number; ambiente: string };
    pontoEntrega?: { nome: string; mesaProxima?: number; ambientePreparo: string };
  };
  itens: Array<{
    id: string;
    produto: { nome: string };
    quantidade: number;
    observacao?: string;
    status?: string;
  }>;
  tempoEspera: string;
  data: Date;
}

const PedidosProntosPage = () => {
  const { user } = useAuth();
  const { temCheckIn, verificando: verificandoTurno } = useTurno();
  const [pedidos, setPedidos] = useState<PedidoPronto[]>([]);
  const [ambientes, setAmbientes] = useState<Ambiente[]>([]);
  const [ambienteSelecionado, setAmbienteSelecionado] = useState<string>('todos');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [comandasDestacadas, setComandasDestacadas] = useState<Set<string>>(new Set());
  const timeoutsRef = useRef<Map<string, NodeJS.Timeout>>(new Map());
  const [entregandoIds, setEntregandoIds] = useState<Set<string>>(new Set());

  // ✅ CORREÇÃO: Usa SocketContext autenticado (com JWT) ao invés de io() manual sem auth
  const { pedidoAtualizado, novoPedido, isConnected } = usePedidosSubscription();

  // Estado do modal
  const [modalOpen, setModalOpen] = useState(false);
  const [itemSelecionado, setItemSelecionado] = useState<{
    id: string;
    produtoNome: string;
    localEntrega: string;
  } | null>(null);

  const loadPedidos = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const ambienteId = ambienteSelecionado === 'todos' ? undefined : ambienteSelecionado;
      const data = await getPedidosProntos(ambienteId);
      setPedidos((data as unknown as PedidoPronto[]) || []);
      logger.log(`✅ ${data.length} pedidos prontos carregados`, {
        module: 'PedidosProntosPage',
      });
    } catch (error) {
      logger.error('❌ Erro ao atualizar pedidos', {
        module: 'PedidosProntosPage',
        error: error as Error,
      });
    } finally {
      setIsRefreshing(false);
    }
  }, [ambienteSelecionado]);

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    loadPedidos();
  }, [ambienteSelecionado, loadPedidos]);

  // ✅ CORREÇÃO: Recarrega lista quando status de qualquer pedido é atualizado via WebSocket
  useEffect(() => {
    if (pedidoAtualizado) {
      logger.log('🔄 Status atualizado via WS — recarregando pedidos prontos', {
        module: 'PedidosProntosPage',
        data: { pedidoId: pedidoAtualizado.id },
      });
      loadPedidos();
    }
  }, [pedidoAtualizado, loadPedidos]);

  // ✅ Recarrega quando novo pedido chega (pode ser novo pedido já pronto)
  useEffect(() => {
    if (novoPedido) {
      loadPedidos();
    }
  }, [novoPedido, loadPedidos]);

  const loadInitialData = async () => {
    try {
      setIsLoading(true);
      const [pedidosData, ambientesData] = await Promise.all([
        getPedidosProntos(),
        getAmbientes(),
      ]);
      setPedidos((pedidosData as unknown as PedidoPronto[]) || []);
      // Filtrar apenas ambientes de preparo
      const ambientesPreparo = ambientesData?.filter((amb) => amb.tipo === 'PREPARO') || [];
      setAmbientes(ambientesPreparo);
    } catch (error) {
      logger.error('❌ Erro ao carregar dados', {
        module: 'PedidosProntosPage',
        error: error as Error,
      });
      toast.error('Erro ao carregar pedidos prontos');
    } finally {
      setIsLoading(false);
    }
  };


  const handleDeixarNoAmbiente = (itemId: string, pedido: PedidoPronto) => {
    const item = pedido.itens.find((i) => i.id === itemId);
    if (!item) return;

    let localEntrega = '';
    if (pedido.local.tipo === 'MESA' && pedido.local.mesa) {
      localEntrega = `Mesa ${pedido.local.mesa.numero} - ${pedido.local.mesa.ambiente}`;
    } else if (pedido.local.tipo === 'PONTO_ENTREGA' && pedido.local.pontoEntrega) {
      localEntrega = pedido.local.pontoEntrega.nome;
    }

    setItemSelecionado({
      id: itemId,
      produtoNome: item.produto.nome,
      localEntrega,
    });
    setModalOpen(true);
  };

  const handleModalSuccess = () => {
    loadPedidos(); // Recarregar lista após sucesso
  };

  const handleMarcarEntregue = async (itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }

    // Verifica se é garçom
    if (user.cargo !== 'GARCOM') {
      toast.error('Apenas garçons podem entregar pedidos');
      return;
    }

    // Anti-duplo-clique
    if (entregandoIds.has(itemId)) return;
    setEntregandoIds(prev => new Set(prev).add(itemId));

    try {
      // 1º Passo: RETIRAR (PRONTO → RETIRADO)
      logger.log('🛍️ Retirando item...', {
        module: 'PedidosProntosPage',
        data: { itemId }
      });
      
      try {
        await retirarItem(itemId);
      } catch (retirarError: any) {
        const mensagem = retirarError.response?.data?.message || '';
        const cause = retirarError.response?.data?.cause || '';
        const errorCode = retirarError.response?.data?.errorCode || cause || '';
        const lower = mensagem.toLowerCase();
        const porOutroGarcom =
          lower.includes('por outro garçom') ||
          cause === 'POSSE_VIOLADA' ||
          errorCode === 'ITEM_ALREADY_TAKEN';
        const jaRetirado = lower.includes('já retirado') || mensagem.includes('Status atual: RETIRADO');

        logger.error('Erro ao retirar item antes da entrega', {
          module: 'PedidosProntosPage',
          data: {
            itemId,
            status: retirarError.response?.status,
            message: mensagem,
            errorCode,
            cause,
            responseData: retirarError.response?.data,
          },
          error: retirarError as Error,
        });

        if (jaRetirado && !porOutroGarcom) {
          // Item já retirado pelo mesmo garçom: segue para entrega
          logger.log('⏭️ Item já retirado, seguindo para entrega', {
            module: 'PedidosProntosPage',
            data: { itemId }
          });
        } else if (porOutroGarcom) {
          toast.error(mensagem || 'Item retirado por outro garçom. Apenas quem retirou pode marcar como entregue.');
          return;
        } else if (
          lower.includes('turno') ||
          lower.includes('check-in') ||
          errorCode === 'NO_ACTIVE_SHIFT'
        ) {
          toast.error(mensagem || 'Faça check-in antes de retirar pedidos.');
          return;
        } else {
          throw retirarError;
        }
      }
      
      // 2º Passo: ENTREGAR (RETIRADO → ENTREGUE)
      logger.log('📦 Marcando como entregue...', {
        module: 'PedidosProntosPage',
        data: { itemId }
      });
      
      try {
        await marcarComoEntregue(itemId);
      } catch (entregarError: any) {
        const mensagem = entregarError.response?.data?.message || '';
        const errorCode = entregarError.response?.data?.errorCode || entregarError.response?.data?.cause || '';
        logger.error('Erro ao marcar item como entregue', {
          module: 'PedidosProntosPage',
          data: {
            itemId,
            status: entregarError.response?.status,
            message: mensagem,
            errorCode,
            cause: entregarError.response?.data?.cause || '',
            responseData: entregarError.response?.data,
          },
          error: entregarError as Error,
        });
        if (
          mensagem.toLowerCase().includes('turno') ||
          mensagem.toLowerCase().includes('check-in') ||
          errorCode === 'NO_ACTIVE_SHIFT'
        ) {
          toast.error(mensagem || 'Faça check-in antes de entregar pedidos.');
          return;
        }
        throw entregarError;
      }
      
      toast.success('✅ Item entregue com sucesso!');
      // Remove o pedido que contém o item otimisticamente (WS confirma depois)
      setPedidos(prev => prev.filter(p => !p.itens.some(i => i.id === itemId)));
    } catch (error: any) {
      logger.error('Erro ao entregar item', {
        module: 'PedidosProntosPage',
        error: error as Error,
      });
      const mensagemErro = error.response?.data?.message || 'Erro ao entregar item';
      toast.error(mensagemErro);
      // Em caso de erro, recarrega para garantir consistência
      loadPedidos();
    } finally {
      setEntregandoIds(prev => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-lg">Carregando pedidos prontos...</div>
      </div>
    );
  }

  if (!verificandoTurno && !temCheckIn) {
    return (
      <div className="p-6">
        {user && <div className="mb-4"><CardCheckIn funcionarioId={user.id} funcionarioNome={user.nome} /></div>}
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <Clock className="h-16 w-16 text-amber-400" />
          <h2 className="text-2xl font-bold text-gray-700 dark:text-gray-200">Check-in obrigatório</h2>
          <p className="text-gray-500 dark:text-gray-400 max-w-sm">Faça seu check-in para começar a trabalhar e acessar este painel.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Package className="w-8 h-8" />
            Pedidos Prontos
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <p className="text-muted-foreground">
              {pedidos.length} {pedidos.length === 1 ? 'pedido aguardando' : 'pedidos aguardando'}{' '}
              entrega
            </p>
            {isConnected ? (
              <Badge variant="outline" className="text-xs text-green-600 border-green-400 flex items-center gap-1">
                <Wifi className="h-3 w-3" /> Ao vivo
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-red-600 border-red-400 flex items-center gap-1">
                <WifiOff className="h-3 w-3" /> Desconectado
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Filtro por Ambiente */}
          <Select value={ambienteSelecionado} onValueChange={setAmbienteSelecionado}>
            <SelectTrigger className="w-[200px]">
              <Filter className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Filtrar por ambiente" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Ambientes</SelectItem>
              {ambientes.map((ambiente) => (
                <SelectItem key={ambiente.id} value={ambiente.id}>
                  {ambiente.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Botão Atualizar */}
          <Button
            variant="outline"
            size="icon"
            onClick={loadPedidos}
            disabled={isRefreshing}
            title="Atualizar lista"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Lista de Pedidos */}
      {pedidos.length === 0 ? (
        <Alert>
          <Package className="w-4 h-4" />
          <AlertDescription>
            Nenhum pedido pronto no momento.
            {ambienteSelecionado !== 'todos' && ' Tente remover o filtro de ambiente.'}
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {pedidos.map((pedido) => (
            <div
              key={pedido.pedidoId}
              className={`transition-all duration-500 ${
                comandasDestacadas.has(pedido.comandaId)
                  ? 'ring-4 ring-blue-500 ring-offset-2 shadow-2xl scale-105'
                  : ''
              }`}
            >
              <PedidoProntoCard
                pedidoId={pedido.pedidoId}
                comandaId={pedido.comandaId}
                cliente={pedido.cliente}
                local={pedido.local}
                itens={pedido.itens}
                tempoEspera={pedido.tempoEspera}
                data={pedido.data}
                onDeixarNoAmbiente={(itemId) => handleDeixarNoAmbiente(itemId, pedido)}
                onMarcarEntregue={handleMarcarEntregue}
                isDestacado={comandasDestacadas.has(pedido.comandaId)}
                entregandoIds={entregandoIds}
              />
            </div>
          ))}
        </div>
      )}

      {/* Modal Deixar no Ambiente */}
      <DeixarNoAmbienteModal
        itemId={itemSelecionado?.id || null}
        produtoNome={itemSelecionado?.produtoNome}
        localEntrega={itemSelecionado?.localEntrega}
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSuccess={handleModalSuccess}
      />
    </div>
  );
};

export default PedidosProntosPage;
