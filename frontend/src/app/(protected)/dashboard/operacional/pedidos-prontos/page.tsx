'use client';

import { Dispatch, SetStateAction, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { RefreshCw, Package, Filter, WifiOff, Wifi, Clock, Truck, CheckCircle, HandHeart } from 'lucide-react';
import {
  getItensDeixadosNoAmbiente,
  getPedidos,
  getPedidosProntos,
  ItemDeixadoNoAmbiente,
  marcarComoEntregue,
  retirarItem,
} from '@/services/pedidoService';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { logger } from '@/lib/logger';
import { toast } from 'sonner';
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';
import { Pedido, ItemPedido, PedidoStatus } from '@/types/pedido';
import { itemDeixadoFromEvento } from '@/utils/pedidoRealtime';
import { getAbaInicialPedidosProntos } from '@/utils/normalizePedidoOperacional';
import { shouldBlockPedidoOperationalRead } from '@/utils/operationalPedidoAccess';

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
    retiradoPorGarcomId?: string | null;
    retiradoPorGarcom?: { id: string; nome: string } | null;
    garcomEntregaId?: string | null;
    garcomEntrega?: { id: string; nome: string } | null;
    deixadoPorGarcomId?: string | null;
    deixadoPorGarcom?: { id: string; nome: string } | null;
    deixadoNoAmbienteEm?: string | Date | null;
    tempoReacaoMinutos?: number | null;
    tempoEntregaFinalMinutos?: number | null;
    ambienteRetirada?: { id: string; nome: string } | null;
  }>;
  tempoEspera: string;
  data: Date;
}

function upsertPedidoPronto(
  setter: Dispatch<SetStateAction<PedidoPronto[]>>,
  pedidoId: string,
  pedido: PedidoPronto | null,
) {
  setter((prev) => {
    const semPedido = prev.filter((item) => item.pedidoId !== pedidoId);
    if (!pedido) return semPedido;
    return [pedido, ...semPedido].sort(
      (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime(),
    );
  });
}

const PedidosProntosPage = () => {
  const { user } = useAuth();
  const { temCheckIn, verificando: verificandoTurno } = useTurno();
  const [pedidosProntos, setPedidosProntos] = useState<PedidoPronto[]>([]);
  const [minhasEntregas, setMinhasEntregas] = useState<PedidoPronto[]>([]);
  const [pedidosEntregues, setPedidosEntregues] = useState<PedidoPronto[]>([]);
  const [itensDeixados, setItensDeixados] = useState<ItemDeixadoNoAmbiente[]>([]);
  const [ambientes, setAmbientes] = useState<Ambiente[]>([]);
  const [ambienteSelecionado, setAmbienteSelecionado] = useState<string>('todos');
  const [abaAtiva, setAbaAtiva] = useState('prontos');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [comandasDestacadas] = useState<Set<string>>(new Set());
  const [entregandoIds, setEntregandoIds] = useState<Set<string>>(new Set());
  const [retirandoIds, setRetirandoIds] = useState<Set<string>>(new Set());
  const didInitialLoadRef = useRef(false);
  const fallbackRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldBlockRead = shouldBlockPedidoOperationalRead({ user, verificandoTurno, temCheckIn });

  // ✅ CORREÇÃO: Usa SocketContext autenticado (com JWT) ao invés de io() manual sem auth
  const { pedidoAtualizado, novoPedido, itemStatusAtualizado, isConnected } = usePedidosSubscription();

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
    itemPredicate?: (item: ItemPedido) => boolean,
  ): PedidoPronto | null => {
    const itens = (pedido.itens || []).filter((item) => {
      if (item.status !== status) return false;
      if (ambienteId && item.produto?.ambiente?.id !== ambienteId) return false;
      return itemPredicate ? itemPredicate(item) : true;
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
        retiradoPorGarcomId: item.retiradoPorGarcomId,
        retiradoPorGarcom: item.retiradoPorGarcom,
        garcomEntregaId: item.garcomEntregaId,
        garcomEntrega: item.garcomEntrega,
        deixadoPorGarcomId: item.deixadoPorGarcomId,
        deixadoPorGarcom: item.deixadoPorGarcom,
        deixadoNoAmbienteEm: item.deixadoNoAmbienteEm,
        tempoReacaoMinutos: item.tempoReacaoMinutos,
        tempoEntregaFinalMinutos: item.tempoEntregaFinalMinutos,
        ambienteRetirada: item.ambienteRetirada,
      })),
      tempoEspera: `${tempoEspera} min`,
      data: new Date(pedido.data),
    };
  };

  const itemFoiRetiradoPorUsuario = useCallback((item: ItemPedido) => {
    return Boolean(user?.id && item.retiradoPorGarcomId === user.id);
  }, [user]);

  const itemFoiEntreguePorUsuario = useCallback((item: ItemPedido) => {
    return Boolean(user?.id && item.garcomEntregaId === user.id);
  }, [user]);

  const itemFoiDeixadoPorUsuario = useCallback((item: ItemDeixadoNoAmbiente) => {
    return !user?.id || item.deixadoPorGarcom?.id === user.id;
  }, [user]);

  const loadPedidos = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const ambienteId = ambienteSelecionado === 'todos' ? undefined : ambienteSelecionado;
      const [prontosData, retiradosData, entreguesData, deixadosData] = await Promise.all([
        getPedidosProntos(ambienteId),
        getPedidos({ status: PedidoStatus.RETIRADO }),
        getPedidos({ status: PedidoStatus.ENTREGUE }),
        getItensDeixadosNoAmbiente(),
      ]);
      const retiradosNormalizados = (retiradosData as Pedido[])
        .map((pedido) =>
          normalizePedidoOperacional(pedido, PedidoStatus.RETIRADO, ambienteId, itemFoiRetiradoPorUsuario),
        )
        .filter(Boolean) as PedidoPronto[];
      const entreguesNormalizados = (entreguesData as Pedido[])
        .map((pedido) =>
          normalizePedidoOperacional(pedido, PedidoStatus.ENTREGUE, ambienteId, itemFoiEntreguePorUsuario),
        )
        .filter(Boolean) as PedidoPronto[];
      const prontosDisponiveis = ((prontosData as unknown as PedidoPronto[]) || [])
        .map((pedido) => ({
          ...pedido,
          itens: pedido.itens.filter(
            (item) => item.status === PedidoStatus.PRONTO && !item.retiradoPorGarcomId,
          ),
        }))
        .filter((pedido) => pedido.itens.length > 0);
      setPedidosProntos(prontosDisponiveis);
      setMinhasEntregas(retiradosNormalizados);
      setPedidosEntregues(entreguesNormalizados);
      setItensDeixados((deixadosData || []).filter(itemFoiDeixadoPorUsuario));
      setAbaAtiva((abaAtual) => {
        const abaInicial = getAbaInicialPedidosProntos(
          prontosDisponiveis.length,
          retiradosNormalizados.length,
          entreguesNormalizados.length,
        );
        if (!didInitialLoadRef.current) return abaInicial;
        if (abaAtual === 'prontos' && prontosDisponiveis.length === 0 && retiradosNormalizados.length > 0) {
          return 'caminho';
        }
        return abaAtual;
      });
      logger.log('✅ Filas de entrega carregadas', {
        module: 'PedidosProntosPage',
        data: {
          prontos: prontosDisponiveis.length,
          minhasEntregas: retiradosNormalizados.length,
          entregues: entreguesNormalizados.length,
          deixados: deixadosData.length,
        },
      });
    } catch (error) {
      logger.error('❌ Erro ao atualizar pedidos', {
        module: 'PedidosProntosPage',
        error: error as Error,
      });
    } finally {
      setIsRefreshing(false);
    }
  }, [ambienteSelecionado, itemFoiDeixadoPorUsuario, itemFoiEntreguePorUsuario, itemFoiRetiradoPorUsuario]);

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
    }, 900);
  }, [cancelFallbackRefresh, loadPedidos]);

  const applyPedidoRealtime = useCallback((pedido: Pedido) => {
    cancelFallbackRefresh();
    const ambienteId = ambienteSelecionado === 'todos' ? undefined : ambienteSelecionado;
    const pronto = normalizePedidoOperacional(
      pedido,
      PedidoStatus.PRONTO,
      ambienteId,
      (item) => !item.retiradoPorGarcomId,
    );
    const retirado = normalizePedidoOperacional(
      pedido,
      PedidoStatus.RETIRADO,
      ambienteId,
      itemFoiRetiradoPorUsuario,
    );
    const entregue = normalizePedidoOperacional(
      pedido,
      PedidoStatus.ENTREGUE,
      ambienteId,
      itemFoiEntreguePorUsuario,
    );

    upsertPedidoPronto(setPedidosProntos, pedido.id, pronto);
    upsertPedidoPronto(setMinhasEntregas, pedido.id, retirado);
    upsertPedidoPronto(setPedidosEntregues, pedido.id, entregue);
  }, [
    ambienteSelecionado,
    cancelFallbackRefresh,
    itemFoiEntreguePorUsuario,
    itemFoiRetiradoPorUsuario,
  ]);

  const loadInitialData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [ambientesData] = await Promise.all([
        getAmbientes(),
      ]);
      // Filtrar apenas ambientes de preparo
      const ambientesPreparo = ambientesData?.filter((amb) => amb.tipo === 'PREPARO') || [];
      setAmbientes(ambientesPreparo);
      await loadPedidos();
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
  }, [loadPedidos]);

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

  useEffect(() => {
    if (!itemStatusAtualizado) return;
    const garcomEventoId = itemStatusAtualizado.garcom?.id || itemStatusAtualizado.garcomId;
    const eventoDoUsuario = Boolean(user?.id && garcomEventoId === user.id);

    if (itemStatusAtualizado.statusNovo === PedidoStatus.RETIRADO) {
      let movido: PedidoPronto | null = null;
      setPedidosProntos((prev) => {
        const next = prev
          .map((pedido) => {
            if (pedido.pedidoId !== itemStatusAtualizado.pedidoId) return pedido;
            const itensRestantes = pedido.itens.filter(
              (item) => item.id !== itemStatusAtualizado.itemPedidoId,
            );
            const itensMovidos = pedido.itens
              .filter((item) => item.id === itemStatusAtualizado.itemPedidoId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.RETIRADO,
                retiradoEm: itemStatusAtualizado.timestamps?.retiradoEm || new Date(),
                retiradoPorGarcomId: garcomEventoId,
                retiradoPorGarcom: itemStatusAtualizado.garcom || null,
                tempoReacaoMinutos: itemStatusAtualizado.tempoReacaoMinutos,
              }));
            if (itensMovidos.length > 0) {
              movido = { ...pedido, itens: itensMovidos };
            }
            return { ...pedido, itens: itensRestantes };
          })
          .filter((pedido) => pedido.itens.length > 0);
        return next;
      });
      const pedidoMovido = movido as PedidoPronto | null;
      if (eventoDoUsuario && pedidoMovido) {
        upsertPedidoPronto(setMinhasEntregas, pedidoMovido.pedidoId, pedidoMovido);
        setAbaAtiva('caminho');
      }
      return;
    }

    if (itemStatusAtualizado.statusNovo === PedidoStatus.ENTREGUE) {
      let entregue: PedidoPronto | null = null;
      setMinhasEntregas((prev) =>
        prev
          .map((pedido) => {
            if (pedido.pedidoId !== itemStatusAtualizado.pedidoId) return pedido;
            const itensRestantes = pedido.itens.filter(
              (item) => item.id !== itemStatusAtualizado.itemPedidoId,
            );
            const itensEntregues = pedido.itens
              .filter((item) => item.id === itemStatusAtualizado.itemPedidoId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.ENTREGUE,
                entregueEm: itemStatusAtualizado.timestamps?.entregueEm || new Date(),
                garcomEntregaId: garcomEventoId,
                garcomEntrega: itemStatusAtualizado.garcom || null,
                tempoEntregaFinalMinutos: itemStatusAtualizado.tempoEntregaFinalMinutos,
              }));
            if (itensEntregues.length > 0) {
              entregue = { ...pedido, itens: itensEntregues };
            }
            return { ...pedido, itens: itensRestantes };
          })
          .filter((pedido) => pedido.itens.length > 0),
      );
      const pedidoEntregue = entregue as PedidoPronto | null;
      if (eventoDoUsuario && pedidoEntregue) {
        upsertPedidoPronto(setPedidosEntregues, pedidoEntregue.pedidoId, pedidoEntregue);
        setAbaAtiva('entregues');
      }
      setItensDeixados((prev) =>
        prev.filter((item) => item.itemId !== itemStatusAtualizado.itemPedidoId),
      );
      return;
    }

    if (itemStatusAtualizado.statusNovo === PedidoStatus.DEIXADO_NO_AMBIENTE) {
      setMinhasEntregas((prev) =>
        prev
          .map((pedido) => ({
            ...pedido,
            itens: pedido.itens.filter((item) => item.id !== itemStatusAtualizado.itemPedidoId),
          }))
          .filter((pedido) => pedido.itens.length > 0),
      );
      if (eventoDoUsuario) {
        const itemDeixado = itemDeixadoFromEvento(itemStatusAtualizado);
        if (itemDeixado) {
          setItensDeixados((prev) => [
            itemDeixado,
            ...prev.filter((item) => item.itemId !== itemDeixado.itemId),
          ]);
          setAbaAtiva('deixados');
        }
      }
    }
  }, [itemStatusAtualizado, user?.id]);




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
      let movido: PedidoPronto | null = null;
      setPedidosProntos((prev) =>
        prev
          .map((pedido) => {
            const itensMovidos = pedido.itens
              .filter((item) => item.id === itemId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.RETIRADO,
                retiradoEm: new Date(),
                retiradoPorGarcomId: user.id,
                retiradoPorGarcom: { id: user.id, nome: user.nome },
              }));
            if (itensMovidos.length > 0) {
              movido = { ...pedido, itens: itensMovidos };
            }
            return {
              ...pedido,
              itens: pedido.itens.filter((item) => item.id !== itemId),
            };
          })
          .filter((pedido) => pedido.itens.length > 0),
      );
      const pedidoMovido = movido as PedidoPronto | null;
      if (pedidoMovido) {
        upsertPedidoPronto(setMinhasEntregas, pedidoMovido.pedidoId, pedidoMovido);
        setAbaAtiva('caminho');
      }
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
      
      let entregue: PedidoPronto | null = null;
      setMinhasEntregas((prev) =>
        prev
          .map((pedido) => {
            const itensEntregues = pedido.itens
              .filter((item) => item.id === itemId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.ENTREGUE,
                entregueEm: new Date(),
                garcomEntregaId: user.id,
                garcomEntrega: { id: user.id, nome: user.nome },
              }));
            if (itensEntregues.length > 0) {
              entregue = { ...pedido, itens: itensEntregues };
            }
            return {
              ...pedido,
              itens: pedido.itens.filter((item) => item.id !== itemId),
            };
          })
          .filter((pedido) => pedido.itens.length > 0),
      );
      const pedidoEntregue = entregue as PedidoPronto | null;
      if (pedidoEntregue) {
        upsertPedidoPronto(setPedidosEntregues, pedidoEntregue.pedidoId, pedidoEntregue);
        setAbaAtiva('entregues');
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

  const totalItensProntos = useMemo(
    () => pedidosProntos.reduce((total, pedido) => total + pedido.itens.length, 0),
    [pedidosProntos],
  );
  const totalMinhasEntregas = useMemo(
    () => minhasEntregas.reduce((total, pedido) => total + pedido.itens.length, 0),
    [minhasEntregas],
  );
  const totalEntregues = useMemo(
    () => pedidosEntregues.reduce((total, pedido) => total + pedido.itens.length, 0),
    [pedidosEntregues],
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-lg">Carregando pedidos prontos...</div>
      </div>
    );
  }

  if (shouldBlockRead) {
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
              {totalItensProntos} {totalItensProntos === 1 ? 'item pronto disponível' : 'itens prontos disponíveis'}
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

      <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4 h-auto">
          <TabsTrigger value="prontos" className="flex items-center gap-2">
            <Package className="h-4 w-4" />
            Prontos
            <Badge variant="secondary">{totalItensProntos}</Badge>
          </TabsTrigger>
          <TabsTrigger value="caminho" className="flex items-center gap-2">
            <Truck className="h-4 w-4" />
            Minhas entregas
            <Badge variant="secondary">{totalMinhasEntregas}</Badge>
          </TabsTrigger>
          <TabsTrigger value="entregues" className="flex items-center gap-2">
            <CheckCircle className="h-4 w-4" />
            Entregues
            <Badge variant="secondary">{totalEntregues}</Badge>
          </TabsTrigger>
          <TabsTrigger value="deixados" className="flex items-center gap-2">
            <HandHeart className="h-4 w-4" />
            Deixados
            <Badge variant="secondary">{itensDeixados.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="prontos">
          <ListaPedidos
            pedidos={pedidosProntos}
            emptyText="Nenhum pedido pronto disponível no momento."
            comandasDestacadas={comandasDestacadas}
            onRetirar={handleRetirarItem}
            onDeixarNoAmbiente={handleDeixarNoAmbiente}
            onMarcarEntregue={handleMarcarEntregue}
            entregandoIds={entregandoIds}
            retirandoIds={retirandoIds}
            usuarioAtual={user}
          />
        </TabsContent>

        <TabsContent value="caminho">
          <ListaPedidos
            pedidos={minhasEntregas}
            emptyText="Nenhuma entrega a caminho com você."
            comandasDestacadas={comandasDestacadas}
            onRetirar={handleRetirarItem}
            onDeixarNoAmbiente={handleDeixarNoAmbiente}
            onMarcarEntregue={handleMarcarEntregue}
            entregandoIds={entregandoIds}
            retirandoIds={retirandoIds}
            usuarioAtual={user}
          />
        </TabsContent>

        <TabsContent value="entregues">
          <ListaPedidos
            pedidos={pedidosEntregues}
            emptyText="Nenhuma entrega finalizada por você."
            comandasDestacadas={comandasDestacadas}
            onRetirar={handleRetirarItem}
            onDeixarNoAmbiente={handleDeixarNoAmbiente}
            onMarcarEntregue={handleMarcarEntregue}
            entregandoIds={entregandoIds}
            retirandoIds={retirandoIds}
            usuarioAtual={user}
          />
        </TabsContent>

        <TabsContent value="deixados">
          {itensDeixados.length === 0 ? (
            <Alert>
              <HandHeart className="w-4 h-4" />
              <AlertDescription>Nenhum item deixado no ambiente por você.</AlertDescription>
            </Alert>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
              {itensDeixados.map((item) => {
                const local = item.comanda?.mesa
                  ? `Mesa ${item.comanda.mesa.numero}`
                  : item.comanda?.pontoEntrega?.nome ?? 'Balcão';
                const horario = item.deixadoEm
                  ? new Date(item.deixadoEm).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Não registrado';
                return (
                  <div key={item.itemId} className="border rounded-lg p-4 bg-orange-50 border-orange-200 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{local}</p>
                        <p className="text-sm text-muted-foreground">
                          {item.comanda?.cliente?.nome ?? 'Cliente Avulso'}
                        </p>
                      </div>
                      <Badge variant="outline" className="bg-orange-100 text-orange-800 border-orange-300">
                        DEIXADO NO AMBIENTE
                      </Badge>
                    </div>
                    <p className="text-sm font-medium">
                      {item.quantidade}x {item.produto?.nome ?? 'Item'}
                    </p>
                    <div className="text-xs text-muted-foreground space-y-1">
                      <p>Ambiente: {item.ambienteRetirada?.nome ?? 'N/A'}</p>
                      <p>Horário: {horario}</p>
                      <p>Garçom responsável: {item.deixadoPorGarcom?.nome ?? 'N/A'}</p>
                      {item.motivo && <p className="text-orange-700">Motivo: {item.motivo}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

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

function ListaPedidos({
  pedidos,
  emptyText,
  comandasDestacadas,
  onRetirar,
  onDeixarNoAmbiente,
  onMarcarEntregue,
  entregandoIds,
  retirandoIds,
  usuarioAtual,
}: {
  pedidos: PedidoPronto[];
  emptyText: string;
  comandasDestacadas: Set<string>;
  onRetirar: (itemId: string) => void;
  onDeixarNoAmbiente: (itemId: string, pedido: PedidoPronto) => void;
  onMarcarEntregue: (itemId: string) => void;
  entregandoIds: Set<string>;
  retirandoIds: Set<string>;
  usuarioAtual?: { id?: string | null } | null;
}) {
  if (pedidos.length === 0) {
    return (
      <Alert>
        <Package className="w-4 h-4" />
        <AlertDescription>{emptyText}</AlertDescription>
      </Alert>
    );
  }

  return (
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
            onRetirar={onRetirar}
            onDeixarNoAmbiente={(itemId) => onDeixarNoAmbiente(itemId, pedido)}
            onMarcarEntregue={onMarcarEntregue}
            isDestacado={comandasDestacadas.has(pedido.comandaId)}
            entregandoIds={entregandoIds}
            retirandoIds={retirandoIds}
            usuarioAtual={usuarioAtual}
          />
        </div>
      ))}
    </div>
  );
}

export default PedidosProntosPage;
