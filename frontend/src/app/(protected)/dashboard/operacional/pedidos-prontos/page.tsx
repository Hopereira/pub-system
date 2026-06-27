'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { RefreshCw, Package, Filter, WifiOff, Wifi, Clock } from 'lucide-react';
import { getPedidos, getPedidosProntos, marcarComoEntregue, retirarItem } from '@/services/pedidoService';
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
import { Pedido, ItemPedido, PedidoStatus } from '@/types/pedido';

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
    prontoEm?: string | Date;
    retiradoEm?: string | Date | null;
    entregueEm?: string | Date | null;
    retiradoPorGarcom?: { id: string; nome: string } | null;
    garcomEntrega?: { id: string; nome: string } | null;
    tempoReacaoMinutos?: number | null;
    tempoEntregaFinalMinutos?: number | null;
    ambienteRetirada?: { id: string; nome: string } | null;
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
  const [retirandoIds, setRetirandoIds] = useState<Set<string>>(new Set());
  const didInitialLoadRef = useRef(false);
  const fallbackRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ✅ CORREÇÃO: Usa SocketContext autenticado (com JWT) ao invés de io() manual sem auth
  const { pedidoAtualizado, novoPedido, isConnected } = usePedidosSubscription();

  // Estado do modal
  const [modalOpen, setModalOpen] = useState(false);
  const [itemSelecionado, setItemSelecionado] = useState<{
    id: string;
    produtoNome: string;
    localEntrega: string;
  } | null>(null);

  const normalizePedidoOperacional = (
    pedido: Pedido,
    status: PedidoStatus,
    ambienteId?: string,
  ): PedidoPronto | null => {
    const itens = (pedido.itens || []).filter((item) => {
      if (item.status !== status) return false;
      if (!ambienteId) return true;
      return item.produto?.ambiente?.id === ambienteId;
    });
    if (itens.length === 0) return null;

    const comanda = pedido.comanda;
    const mesa = comanda?.mesa;
    const pontoEntrega = comanda?.pontoEntrega;
    const primeiraDataStatus =
      itens
        .map((item) => item.prontoEm || item.retiradoEm || pedido.data)
        .filter(Boolean)
        .map((data) => new Date(data as string).getTime())
        .filter((time) => !Number.isNaN(time))
        .sort((a, b) => a - b)[0] || new Date(pedido.data).getTime();
    const tempoEspera = Math.max(0, Math.floor((Date.now() - primeiraDataStatus) / 60000));

    return {
      pedidoId: pedido.id,
      comandaId: comanda?.id || pedido.id,
      cliente: comanda?.cliente?.nome || 'Cliente Avulso',
      local: mesa
        ? {
            tipo: 'MESA',
            mesa: {
              numero: mesa.numero,
              ambiente: mesa.ambiente?.nome || 'N/A',
            },
          }
        : {
            tipo: 'PONTO_ENTREGA',
            pontoEntrega: {
              nome: pontoEntrega?.nome || 'Balcão',
              ambientePreparo: 'N/A',
            },
          },
      itens: itens.map((item: ItemPedido) => ({
        id: item.id,
        produto: { nome: item.produto?.nome || 'Item' },
        quantidade: item.quantidade,
        observacao: item.observacao || undefined,
        status: item.status,
        prontoEm: item.prontoEm || undefined,
        retiradoEm: item.retiradoEm,
        entregueEm: item.entregueEm,
        retiradoPorGarcom: item.retiradoPorGarcom,
        garcomEntrega: item.garcomEntrega,
        tempoReacaoMinutos: item.tempoReacaoMinutos,
        tempoEntregaFinalMinutos: item.tempoEntregaFinalMinutos,
        ambienteRetirada: item.ambienteRetirada,
      })),
      tempoEspera: `${tempoEspera} min`,
      data: new Date(pedido.data),
    };
  };

  const loadPedidos = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const ambienteId = ambienteSelecionado === 'todos' ? undefined : ambienteSelecionado;
      const [prontosData, retiradosData] = await Promise.all([
        getPedidosProntos(ambienteId),
        getPedidos({ status: PedidoStatus.RETIRADO }),
      ]);
      const retiradosNormalizados = (retiradosData as Pedido[])
        .map((pedido) => normalizePedidoOperacional(pedido, PedidoStatus.RETIRADO, ambienteId))
        .filter(Boolean) as PedidoPronto[];
      const data = [
        ...((prontosData as unknown as PedidoPronto[]) || []),
        ...retiradosNormalizados,
      ];
      setPedidos(data);
      logger.log(`✅ ${data.length} pedidos prontos/a caminho carregados`, {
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

  const cancelFallbackRefresh = useCallback(() => {
    if (fallbackRefreshRef.current) {
      clearTimeout(fallbackRefreshRef.current);
      fallbackRefreshRef.current = null;
    }
  }, []);

  const scheduleFallbackRefresh = useCallback(() => {
    cancelFallbackRefresh();
    fallbackRefreshRef.current = setTimeout(() => {
      loadPedidos();
      fallbackRefreshRef.current = null;
    }, 1500);
  }, [cancelFallbackRefresh, loadPedidos]);

  const applyPedidoRealtime = useCallback((pedido: Pedido) => {
    cancelFallbackRefresh();
    const ambienteId = ambienteSelecionado === 'todos' ? undefined : ambienteSelecionado;
    const pronto = normalizePedidoOperacional(pedido, PedidoStatus.PRONTO, ambienteId);
    const retirado = normalizePedidoOperacional(pedido, PedidoStatus.RETIRADO, ambienteId);
    const atualizados = [pronto, retirado].filter(Boolean) as PedidoPronto[];

    setPedidos((prev) => {
      const semPedido = prev.filter((item) => item.pedidoId !== pedido.id);
      return [...atualizados, ...semPedido].sort(
        (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime(),
      );
    });
  }, [ambienteSelecionado, cancelFallbackRefresh]);

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    return () => cancelFallbackRefresh();
  }, [cancelFallbackRefresh]);

  useEffect(() => {
    if (!didInitialLoadRef.current) return;
    loadPedidos();
  }, [ambienteSelecionado, loadPedidos]);

  // Atualiza a lista localmente quando status de qualquer pedido muda via WebSocket
  useEffect(() => {
    if (pedidoAtualizado) {
      logger.log('🔄 Status atualizado via WS — aplicando delta em pedidos prontos', {
        module: 'PedidosProntosPage',
        data: { pedidoId: pedidoAtualizado.id },
      });
      applyPedidoRealtime(pedidoAtualizado);
    }
  }, [pedidoAtualizado, applyPedidoRealtime]);

  // Aplica novo pedido localmente quando ele já for relevante para a fila
  useEffect(() => {
    if (novoPedido) {
      applyPedidoRealtime(novoPedido);
    }
  }, [novoPedido, applyPedidoRealtime]);

  const loadInitialData = async () => {
    try {
      setIsLoading(true);
      const [pedidosData, retiradosData, ambientesData] = await Promise.all([
        getPedidosProntos(),
        getPedidos({ status: PedidoStatus.RETIRADO }),
        getAmbientes(),
      ]);
      const retiradosNormalizados = (retiradosData as Pedido[])
        .map((pedido) => normalizePedidoOperacional(pedido, PedidoStatus.RETIRADO))
        .filter(Boolean) as PedidoPronto[];
      setPedidos([
        ...((pedidosData as unknown as PedidoPronto[]) || []),
        ...retiradosNormalizados,
      ]);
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
      didInitialLoadRef.current = true;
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
    scheduleFallbackRefresh();
  };

  const handleRetirarItem = async (itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }

    if (user.cargo !== 'GARCOM') {
      toast.error('Apenas garçons podem retirar pedidos');
      return;
    }

    if (retirandoIds.has(itemId)) return;
    setRetirandoIds(prev => new Set(prev).add(itemId));

    try {
      logger.log('🛍️ Retirando item da cozinha...', {
        module: 'PedidosProntosPage',
        data: { itemId }
      });
      await retirarItem(itemId);
      toast.success('Item retirado da cozinha. Agora entregue ao cliente ou registre cliente não encontrado.');
      scheduleFallbackRefresh();
    } catch (error: any) {
      const mensagem = error.response?.data?.message || '';
      const errorCode = error.response?.data?.errorCode || error.response?.data?.cause || '';
      logger.error('Erro ao retirar item', {
        module: 'PedidosProntosPage',
        data: {
          itemId,
          status: error.response?.status,
          message: mensagem,
          errorCode,
          cause: error.response?.data?.cause || '',
          responseData: error.response?.data,
        },
        error: error as Error,
      });

      if (
        mensagem.toLowerCase().includes('turno') ||
        mensagem.toLowerCase().includes('check-in') ||
        errorCode === 'NO_ACTIVE_SHIFT'
      ) {
        toast.error(mensagem || 'Faça check-in antes de retirar pedidos.');
      } else {
        toast.error(mensagem || 'Erro ao retirar item');
      }
    } finally {
      setRetirandoIds(prev => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  };

  const handleMarcarEntregue = async (itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }

    if (user.cargo !== 'GARCOM') {
      toast.error('Apenas garçons podem entregar pedidos');
      return;
    }

    if (entregandoIds.has(itemId)) return;
    setEntregandoIds(prev => new Set(prev).add(itemId));

    try {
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
      scheduleFallbackRefresh();
    } catch (error: any) {
      logger.error('Erro ao entregar item', {
        module: 'PedidosProntosPage',
        error: error as Error,
      });
      const mensagemErro = error.response?.data?.message || 'Erro ao entregar item';
      toast.error(mensagemErro);
      scheduleFallbackRefresh();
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
                onRetirar={handleRetirarItem}
                onDeixarNoAmbiente={(itemId) => handleDeixarNoAmbiente(itemId, pedido)}
                onMarcarEntregue={handleMarcarEntregue}
                isDestacado={comandasDestacadas.has(pedido.comandaId)}
                entregandoIds={entregandoIds}
                retirandoIds={retirandoIds}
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
