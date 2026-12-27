'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { CardCheckIn } from '@/components/turno/CardCheckIn';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Clock, Bell, Package, Plus, ClipboardList, CheckCircle, Wifi, WifiOff, HandHeart, Truck, Trophy } from 'lucide-react';
import * as pedidoService from '@/services/pedidoService';
import { ItemDeixadoNoAmbiente } from '@/services/pedidoService';
import { Pedido, ItemPedido } from '@/types/pedido';
import { toast } from 'sonner';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { useAuth } from '@/context/AuthContext';
import { useTurno } from '@/context/TurnoContext';
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';
import { Feature, usePlanFeatures } from '@/hooks/usePlanFeatures';
import { PedidoProntoCard } from '@/components/pedidos/PedidoProntoCard';
import { DeixarNoAmbienteModal } from '@/components/pedidos/DeixarNoAmbienteModal';
import { GarcomRouteGuard } from './GarcomRouteGuard';
import {
  upsertPedido,
  removePedido,
  dedupePedidos,
  temItensProntos,
  temItensRetiradosPorGarcom,
  temItensEntreguesPorGarcom,
  getMesaLabel,
  getClienteLabel,
  getProntoEmLabel,
  getRetiradoEmLabel,
  getRetiradoPorGarcomLabel,
  getEntregueEmLabel,
  getGarcomEntregaItemLabel,
  getTempoReacaoItemLabel,
  getTempoEntregaItemLabel,
  canEntregar,
  canDeixarNoAmbiente,
} from '@/utils/normalizePedidoOperacional';
import { itemDeixadoFromEvento } from '@/utils/pedidoRealtime';

type PedidoCardGarcom = {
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
    status?: PedidoStatus | string;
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
};

type ItemSelecionadoAmbiente = {
  id: string;
  produtoNome: string;
  localEntrega: string;
  pedido: Pedido;
  item: ItemPedido;
};

function getTempoEsperaPedidoCard(itens: ItemPedido[], pedido: Pedido): string {
  const primeiraDataStatus =
    itens
      .map((item) => item.prontoEm || item.retiradoEm || pedido.data)
      .filter(Boolean)
      .map((data) => new Date(data as string).getTime())
      .filter((time) => !Number.isNaN(time))
      .sort((a, b) => a - b)[0] || new Date(pedido.data).getTime();
  return `${Math.max(0, Math.floor((Date.now() - primeiraDataStatus) / 60000))} min`;
}

function getLatestDeliveredAtForGarcom(pedido: Pedido, garcomId: string): number {
  const timestamps = (pedido.itens || [])
    .filter((item) => item.status === PedidoStatus.ENTREGUE && item.garcomEntregaId === garcomId)
    .map((item) => new Date(item.entregueEm || '').getTime())
    .filter((timestamp) => Number.isFinite(timestamp));

  return timestamps.length > 0 ? Math.max(...timestamps) : Number.NEGATIVE_INFINITY;
}

function compareLatestDeliveredPedidos(a: Pedido, b: Pedido, garcomId: string): number {
  const deliveredAtA = getLatestDeliveredAtForGarcom(a, garcomId);
  const deliveredAtB = getLatestDeliveredAtForGarcom(b, garcomId);
  if (deliveredAtA !== deliveredAtB) return deliveredAtA > deliveredAtB ? -1 : 1;

  const orderDateDifference = new Date(b.data).getTime() - new Date(a.data).getTime();
  if (Number.isFinite(orderDateDifference) && orderDateDifference !== 0) return orderDateDifference;

  return b.id.localeCompare(a.id);
}

function latestThreeDeliveredForGarcom(pedidos: Pedido[], garcomId: string): Pedido[] {
  return dedupePedidos(pedidos.filter((pedido) => temItensEntreguesPorGarcom(pedido, garcomId)))
    .sort((a, b) => compareLatestDeliveredPedidos(a, b, garcomId))
    .slice(0, 3);
}

function getPedidoCardGarcom(pedido: Pedido, itens: ItemPedido[]): PedidoCardGarcom | null {
  if (itens.length === 0) return null;
  const mesa = pedido.comanda?.mesa;
  const pontoEntrega = pedido.comanda?.pontoEntrega;

  return {
    pedidoId: pedido.id,
    comandaId: pedido.comanda?.id || pedido.id,
    cliente: getClienteLabel(pedido),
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
    itens: itens.map((item) => ({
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
    tempoEspera: getTempoEsperaPedidoCard(itens, pedido),
    data: new Date(pedido.data),
  };
}

// ─── componente ─────────────────────────────────────────────────────────────

export default function GarcomPage() {
  return (
    <GarcomRouteGuard>
      <GarcomPageContent />
    </GarcomRouteGuard>
  );
}

function GarcomPageContent() {
  const { user } = useAuth();
  const { temCheckIn, verificando: verificandoTurno } = useTurno();
  const { hasFeature } = usePlanFeatures();
  const [pedidosProntos, setPedidosProntos] = useState<Pedido[]>([]);
  const [minhasEntregas, setMinhasEntregas] = useState<Pedido[]>([]);
  const [pedidosEntregues, setPedidosEntregues] = useState<Pedido[]>([]);
  const [itensDeixados, setItensDeixados] = useState<ItemDeixadoNoAmbiente[]>([]);
  const [retirandoIds, setRetirandoIds] = useState<Set<string>>(new Set());
  const [entregandoIds, setEntregandoIds] = useState<Set<string>>(new Set());
  const [modalOpen, setModalOpen] = useState(false);
  const [itemSelecionado, setItemSelecionado] = useState<ItemSelecionadoAmbiente | null>(null);
  const [horaAtual, setHoraAtual] = useState<string>('');
  const [dataAtual, setDataAtual] = useState<string>('');
  const fallbackRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canSeeMeuDesempenho = hasFeature(Feature.ANALYTICS);

  // ✅ Usa SocketContext autenticado (com JWT → entra no room do tenant)
  const { pedidoAtualizado, novoPedido, itemStatusAtualizado, isConnected } = usePedidosSubscription();

  // ── carga inicial ────────────────────────────────────────────────────────
  const carregarDados = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [prontos, retirados, entreguesResponse, deixados] = await Promise.all([
        pedidoService.getPedidos({ status: PedidoStatus.PRONTO }).catch(() => []),
        pedidoService.getPedidos({ status: PedidoStatus.RETIRADO }).catch(() => []),
        pedidoService.getPedidos({ status: PedidoStatus.ENTREGUE }).catch(() => []),
        pedidoService.getItensDeixadosNoAmbiente().catch(() => []),
      ]);

      const prontosDisponiveis = dedupePedidos(
        (prontos as Pedido[]).filter(temItensProntos),
      );
      const aCaminho = dedupePedidos(
        (retirados as Pedido[]).filter((pedido) => temItensRetiradosPorGarcom(pedido, user.id)),
      );
      const entregues = latestThreeDeliveredForGarcom(entreguesResponse as Pedido[], user.id);
      const deixadosDoGarcom = deixados.filter(
        (item) => !item.deixadoPorGarcom?.id || item.deixadoPorGarcom.id === user.id,
      );

      setPedidosProntos(prontosDisponiveis);
      setMinhasEntregas(aCaminho);
      setPedidosEntregues(entregues);
      setItensDeixados(deixadosDoGarcom);
    } catch (error) {
      console.error('Erro ao carregar dados do garçom:', error);
    }
  }, [user?.id]);

  const scheduleFallbackRefresh = useCallback(() => {
    if (fallbackRefreshRef.current) {
      clearTimeout(fallbackRefreshRef.current);
    }
    fallbackRefreshRef.current = setTimeout(() => {
      carregarDados();
      fallbackRefreshRef.current = null;
    }, 900);
  }, [carregarDados]);

  useEffect(() => {
    return () => {
      if (fallbackRefreshRef.current) {
        clearTimeout(fallbackRefreshRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (user?.id) carregarDados();
  }, [user?.id, carregarDados]);

  // ── realtime: novo pedido ────────────────────────────────────────────────
  useEffect(() => {
    if (!novoPedido) return;
    if (temItensProntos(novoPedido)) {
      setPedidosProntos(prev => upsertPedido(prev, novoPedido));
    }
  }, [novoPedido]);

  // ── realtime: pedido atualizado ──────────────────────────────────────────
  useEffect(() => {
    if (!pedidoAtualizado) return;

    const pronto = temItensProntos(pedidoAtualizado);
    const retiradoPorUsuario = temItensRetiradosPorGarcom(pedidoAtualizado, user?.id);
    const entreguePorUsuario = temItensEntreguesPorGarcom(pedidoAtualizado, user?.id);

    // Move entre listas sem reload
    if (entreguePorUsuario) {
      setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
      setMinhasEntregas(prev => removePedido(prev, pedidoAtualizado.id));
      setPedidosEntregues((prev) => latestThreeDeliveredForGarcom(
        upsertPedido(prev, pedidoAtualizado),
        user?.id || '',
      ));
    } else if (pronto) {
      setPedidosProntos(prev => upsertPedido(prev, pedidoAtualizado));
      setMinhasEntregas(prev => removePedido(prev, pedidoAtualizado.id));
    } else if (retiradoPorUsuario) {
      setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
      setMinhasEntregas(prev => upsertPedido(prev, pedidoAtualizado));
    } else {
      setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
      setMinhasEntregas(prev => removePedido(prev, pedidoAtualizado.id));
    }
  }, [pedidoAtualizado, user?.id]);

  // ── realtime: fila de itens deixados no ambiente ──────────────────────────
  useEffect(() => {
    if (!itemStatusAtualizado) return;

    if (itemStatusAtualizado.statusNovo === PedidoStatus.DEIXADO_NO_AMBIENTE) {
      const itemDeixado = itemDeixadoFromEvento(itemStatusAtualizado);
      if (itemDeixado && (!itemDeixado.deixadoPorGarcom?.id || itemDeixado.deixadoPorGarcom.id === user?.id)) {
        setItensDeixados((prev) => [
          itemDeixado,
          ...prev.filter((item) => item.itemId !== itemDeixado.itemId),
        ]);
      }
      setPedidosProntos((prev) => removePedido(prev, itemStatusAtualizado.pedidoId));
      setMinhasEntregas((prev) => removePedido(prev, itemStatusAtualizado.pedidoId));
      return;
    }

    if (itemStatusAtualizado.statusNovo === PedidoStatus.RETIRADO) {
      setPedidosProntos((prev) => removePedido(prev, itemStatusAtualizado.pedidoId));
      return;
    }

    if (itemStatusAtualizado.statusNovo === PedidoStatus.ENTREGUE) {
      setItensDeixados((prev) =>
        prev.filter((item) => item.itemId !== itemStatusAtualizado.itemPedidoId),
      );
      // Remove apenas o item entregue; mantém o pedido se ainda houver itens pendentes
      setMinhasEntregas((prev) =>
        prev
          .map((pedido) => {
            if (pedido.id !== itemStatusAtualizado.pedidoId) {
              return pedido;
            }

            const itensRestantes = (pedido.itens || []).filter(
              (item) => item.id !== itemStatusAtualizado.itemPedidoId,
            );

            return {
              ...pedido,
              itens: itensRestantes,
            };
          })
          .filter((pedido) => (pedido.itens || []).length > 0),
      );
    }
  }, [itemStatusAtualizado, user?.id]);

  // ── relógio ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setHoraAtual(now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDataAtual(now.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // ── ação: cliente retirou item deixado no ambiente ─────────────────────────
  const handleClienteRetirou = useCallback(async (itemId: string) => {
    if (retirandoIds.has(itemId)) return;
    setRetirandoIds(prev => new Set(prev).add(itemId));
    try {
      await pedidoService.clienteRetirouItem(itemId);
      toast.success('Item marcado como retirado pelo cliente');
      setItensDeixados(prev => prev.filter(i => i.itemId !== itemId));
    } catch (error) {
      toast.error('Erro ao registrar retirada pelo cliente');
      console.error(error);
    } finally {
      setRetirandoIds(prev => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  }, [retirandoIds]);

  const handleRetirarItem = useCallback(async (itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }
    if (retirandoIds.has(itemId)) return;
    setRetirandoIds((prev) => new Set(prev).add(itemId));

    try {
      await pedidoService.retirarItem(itemId);
      let movido: Pedido | null = null;
      setPedidosProntos((prev) =>
        prev
          .map((pedido) => {
            const itensMoved = (pedido.itens || [])
              .filter((item) => item.id === itemId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.RETIRADO,
                retiradoEm: new Date().toISOString(),
                retiradoPorGarcomId: user.id,
                retiradoPorGarcom: { id: user.id, nome: user.nome },
              }));
            if (itensMoved.length > 0) {
              movido = { ...pedido, itens: itensMoved };
            }
            return {
              ...pedido,
              itens: (pedido.itens || []).filter((item) => item.id !== itemId),
            };
          })
          .filter((pedido) => (pedido.itens || []).length > 0),
      );
      if (movido) {
        setMinhasEntregas((prev) => dedupePedidos([(movido as Pedido), ...prev]));
      }
      toast.success('Item retirado. Agora entregue ao cliente ou registre cliente não encontrado.');
      scheduleFallbackRefresh();
    } catch (error: any) {
      const mensagem = error.response?.data?.message || '';
      const errorCode = error.response?.data?.errorCode || error.response?.data?.cause || '';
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
      setRetirandoIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  }, [retirandoIds, scheduleFallbackRefresh, user]);

  const handleMarcarEntregue = useCallback(async (itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }

    const pedidoComItem = minhasEntregas.find((pedido) =>
      pedido.itens?.some((item) => item.id === itemId && canEntregar(item, user)),
    );
    if (!pedidoComItem) {
      toast.error('Somente o garçom que retirou o item pode entregar');
      return;
    }

    if (entregandoIds.has(itemId)) return;
    setEntregandoIds((prev) => new Set(prev).add(itemId));

    try {
      const persistedItem = await pedidoService.marcarComoEntregue(itemId);
      const persistedGarcomId = persistedItem.garcomEntregaId || user.id;
      let entregue: Pedido | null = null;

      setMinhasEntregas((prev) =>
        prev
          .map((pedido) => {
            const itensEntregues = (pedido.itens || [])
              .filter((item) => item.id === itemId)
              .map((item) => ({
                ...item,
                status: PedidoStatus.ENTREGUE,
                entregueEm: persistedItem.entregueEm || new Date().toISOString(),
                garcomEntregaId: persistedGarcomId,
                garcomEntrega: persistedItem.garcomEntrega ?? (
                  persistedGarcomId === user.id ? { id: user.id, nome: user.nome } : item.garcomEntrega
                ),
              }));
            if (itensEntregues.length > 0) {
              entregue = { ...pedido, status: PedidoStatus.ENTREGUE, itens: itensEntregues };
            }
            return {
              ...pedido,
              itens: (pedido.itens || []).filter((item) => item.id !== itemId),
            };
          })
          .filter((pedido) => (pedido.itens || []).length > 0),
      );

      if (entregue) {
        setPedidosEntregues((prev) => latestThreeDeliveredForGarcom(
          [entregue as Pedido, ...prev],
          user.id,
        ));
      }
      toast.success('Item entregue com sucesso');
      scheduleFallbackRefresh();
    } catch (error: any) {
      const mensagem = error.response?.data?.message || 'Erro ao entregar item';
      toast.error(mensagem);
      scheduleFallbackRefresh();
    } finally {
      setEntregandoIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  }, [entregandoIds, minhasEntregas, scheduleFallbackRefresh, user]);

  const handleDeixarNoAmbiente = useCallback((itemId: string) => {
    if (!user?.id) {
      toast.error('Usuário não autenticado');
      return;
    }

    const pedido = minhasEntregas.find((entrega) =>
      entrega.itens?.some((item) => item.id === itemId),
    );
    const item = pedido?.itens?.find((entregaItem) => entregaItem.id === itemId);
    if (!pedido || !item || !canDeixarNoAmbiente(item, user)) {
      toast.error('Somente o garçom que retirou o item pode deixá-lo no ambiente');
      return;
    }

    setItemSelecionado({
      id: itemId,
      produtoNome: item.produto?.nome || 'Item',
      localEntrega: getMesaLabel(pedido),
      pedido,
      item,
    });
    setModalOpen(true);
  }, [minhasEntregas, user]);

  const handleDeixarNoAmbienteSuccess = useCallback(() => {
    if (!itemSelecionado || !user?.id) {
      scheduleFallbackRefresh();
      return;
    }

    const { item, pedido } = itemSelecionado;
    const deixadoEm = new Date().toISOString();

    setMinhasEntregas((prev) =>
      prev
        .map((entrega) => ({
          ...entrega,
          itens: (entrega.itens || []).filter((entregaItem) => entregaItem.id !== item.id),
        }))
        .filter((entrega) => (entrega.itens || []).length > 0),
    );
    setItensDeixados((prev) => [
      {
        itemId: item.id,
        tenantId: user.empresaId || '',
        status: PedidoStatus.DEIXADO_NO_AMBIENTE,
        quantidade: item.quantidade,
        observacao: item.observacao || undefined,
        deixadoEm,
        deixadoPorGarcom: { id: user.id, nome: user.nome },
        ambienteRetirada: item.ambienteRetirada || null,
        produto: item.produto
          ? {
              id: item.produto.id,
              nome: item.produto.nome,
              ambiente: item.produto.ambiente?.nome,
            }
          : null,
        pedido: { id: pedido.id, data: pedido.data, status: PedidoStatus.DEIXADO_NO_AMBIENTE },
        comanda: pedido.comanda
          ? {
              id: pedido.comanda.id,
              cliente: pedido.comanda.cliente || null,
              mesa: pedido.comanda.mesa
                ? {
                    id: pedido.comanda.mesa.id,
                    numero: pedido.comanda.mesa.numero,
                    ambiente: pedido.comanda.mesa.ambiente?.nome,
                  }
                : null,
              pontoEntrega: pedido.comanda.pontoEntrega
                ? {
                    id: pedido.comanda.pontoEntrega.id,
                    nome: pedido.comanda.pontoEntrega.nome,
                  }
                : null,
            }
          : null,
      },
      ...prev.filter((deixado) => deixado.itemId !== item.id),
    ]);
    setItemSelecionado(null);
    scheduleFallbackRefresh();
  }, [itemSelecionado, scheduleFallbackRefresh, user]);

  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  // Verifica se o user tem ID (novo token JWT)
  if (!user.id) {
    return (
      <div className="flex flex-col items-center justify-center h-screen gap-4 p-4">
        <div className="text-center space-y-2">
          <h2 className="text-2xl font-bold text-red-600">⚠️ Token Desatualizado</h2>
          <p className="text-muted-foreground max-w-md">
            Seu token de autenticação está desatualizado. Por favor, faça logout e login novamente para continuar.
          </p>
        </div>
        <button
          onClick={() => {
            window.location.href = '/login';
          }}
          className="px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors"
        >
          Fazer Logout
        </button>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Olá, {user.nome}! 👋</h1>
          <div className="flex items-center gap-2 mt-1">
            <p className="text-muted-foreground">
              Área do Garçom - Pedidos Prontos para Entrega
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
        <div className="text-right">
          <p className="text-sm text-muted-foreground capitalize mb-1">{dataAtual}</p>
          <div className="flex items-center gap-2 justify-end">
            <Clock className="h-5 w-5 text-primary" />
            <p className="text-3xl font-bold tabular-nums text-primary">{horaAtual}</p>
          </div>
        </div>
      </div>

      {/* Card de Check-In */}
      <CardCheckIn
        funcionarioId={user.id}
        funcionarioNome={user.nome}
      />

      {/* Bloqueio: sem check-in ativo, não permite operar o painel */}
      {!verificandoTurno && !temCheckIn && (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <Clock className="h-16 w-16 text-amber-400" />
          <h2 className="text-2xl font-bold text-gray-700 dark:text-gray-200">Check-in obrigatório</h2>
          <p className="text-gray-500 dark:text-gray-400 max-w-sm">
            Faça seu check-in acima para começar a trabalhar e visualizar os pedidos.
          </p>
        </div>
      )}

      {/* Ações Rápidas — visível apenas com check-in ativo */}
      {temCheckIn && (<div className="contents">
      <Card>
        <CardHeader>
          <CardTitle>Ações Rápidas</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4">
            <a
              href="/garcom/novo-pedido"
              className="p-4 border-2 border-primary rounded-lg hover:shadow-lg transition-all text-center group bg-primary/5"
            >
              <Plus className="h-8 w-8 mx-auto mb-2 text-primary" />
              <h3 className="font-semibold text-primary">Novo Pedido</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Fazer pedido para cliente
              </p>
            </a>

            <a
              href="/garcom/mapa-visual"
              className="p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
            >
              <Package className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
              <h3 className="font-semibold">Mapa Visual</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Layout do ambiente
              </p>
            </a>

            <a
              href="/dashboard/operacional/pedidos-prontos"
              className={`p-4 border-2 rounded-lg hover:shadow-md transition-all text-center group ${
                pedidosProntos.length > 0 
                  ? 'border-yellow-500 bg-yellow-50 animate-pulse' 
                  : 'hover:border-primary'
              }`}
            >
              <Bell className={`h-8 w-8 mx-auto mb-2 ${
                pedidosProntos.length > 0 
                  ? 'text-yellow-600' 
                  : 'text-muted-foreground group-hover:text-primary'
              }`} />
              <h3 className={`font-semibold ${pedidosProntos.length > 0 ? 'text-yellow-800' : ''}`}>
                Pedidos Prontos
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                {pedidosProntos.length > 0
                  ? `${pedidosProntos.length} disponíveis para retirada`
                  : 'Nenhum no momento'
                }
              </p>
              {pedidosProntos.length > 0 && (
                <Badge variant="destructive" className="mt-2">
                  {pedidosProntos.length}
                </Badge>
              )}
            </a>

            <a
              href="/dashboard/gestaopedidos"
              className="p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
            >
              <ClipboardList className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
              <h3 className="font-semibold">Gestão de Pedidos</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Organizar entregas
              </p>
            </a>

            {canSeeMeuDesempenho && (
              <a
                href="/garcom/ranking"
                className="p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
              >
                <Trophy className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
                <h3 className="font-semibold">Meu Desempenho</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Ver minha pontuação e medalhas
                </p>
              </a>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Pedidos Prontos */}
      <Card className={`${
        pedidosProntos.length > 0 
          ? 'border-2 border-yellow-500 shadow-lg' 
          : ''
      }`}>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className={`h-5 w-5 ${
                pedidosProntos.length > 0 ? 'text-yellow-600 animate-pulse' : ''
              }`} />
              Pedidos Prontos
            </div>
            {pedidosProntos.length > 0 && (
              <Badge variant="destructive" className="text-lg px-3 py-1">
                {pedidosProntos.length}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pedidosProntos.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>Nenhum pedido pronto no momento</p>
            </div>
          ) : (
            <div className="space-y-3">
              {pedidosProntos.slice(0, 3).map((pedido) => {
                const itensProntos = pedido.itens?.filter(
                  (item) => item.status === PedidoStatus.PRONTO && !item.retiradoPorGarcomId,
                ) ?? [];
                const pedidoCard = getPedidoCardGarcom(pedido, itensProntos);
                if (!pedidoCard) return null;
                return (
                  <PedidoProntoCard
                    key={pedido.id}
                    pedidoId={pedidoCard.pedidoId}
                    comandaId={pedidoCard.comandaId}
                    cliente={pedidoCard.cliente}
                    local={pedidoCard.local}
                    itens={pedidoCard.itens}
                    tempoEspera={pedidoCard.tempoEspera}
                    data={pedidoCard.data}
                    onRetirar={handleRetirarItem}
                    onDeixarNoAmbiente={() => undefined}
                    onMarcarEntregue={() => undefined}
                    retirandoIds={retirandoIds}
                    entregandoIds={entregandoIds}
                    usuarioAtual={user}
                  />
                );
              })}
              {pedidosProntos.length > 3 && (
                <p className="text-center text-sm text-muted-foreground">
                  + {pedidosProntos.length - 3} pedidos
                </p>
              )}
              <a
                href="/dashboard/operacional/pedidos-prontos"
                className="block w-full mt-4 p-3 bg-primary text-white text-center rounded-lg hover:bg-primary/90 transition-colors font-semibold"
              >
                Ver Todos os Pedidos Prontos
              </a>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Minhas entregas a caminho */}
      <Card className={minhasEntregas.length > 0 ? 'border-2 border-blue-200' : ''}>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-blue-600" />
              Minhas entregas
            </div>
            {minhasEntregas.length > 0 && (
              <Badge variant="outline" className="text-lg px-3 py-1 bg-blue-100 text-blue-800 border-blue-300">
                {minhasEntregas.length}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {minhasEntregas.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Truck className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>Nenhum pedido a caminho com você</p>
            </div>
          ) : (
            <div className="space-y-3">
              {minhasEntregas.slice(0, 3).map((pedido) => {
                const itensRetirados = pedido.itens?.filter(
                  (item) => item.status === PedidoStatus.RETIRADO && item.retiradoPorGarcomId === user.id,
                ) ?? [];
                const pedidoCard = getPedidoCardGarcom(pedido, itensRetirados);
                if (!pedidoCard) return null;
                return (
                  <PedidoProntoCard
                    key={pedido.id}
                    pedidoId={pedidoCard.pedidoId}
                    comandaId={pedidoCard.comandaId}
                    cliente={pedidoCard.cliente}
                    local={pedidoCard.local}
                    itens={pedidoCard.itens}
                    tempoEspera={pedidoCard.tempoEspera}
                    data={pedidoCard.data}
                    onRetirar={() => undefined}
                    onDeixarNoAmbiente={handleDeixarNoAmbiente}
                    onMarcarEntregue={handleMarcarEntregue}
                    entregandoIds={entregandoIds}
                    retirandoIds={retirandoIds}
                    usuarioAtual={user}
                  />
                );
              })}
              {minhasEntregas.length > 3 && (
                <p className="text-center text-sm text-muted-foreground">
                  + {minhasEntregas.length - 3} entregas
                </p>
              )}
              <a
                href="/dashboard/operacional/pedidos-prontos"
                className="block w-full mt-4 p-3 bg-blue-600 text-white text-center rounded-lg hover:bg-blue-700 transition-colors font-semibold"
              >
                Ver Minhas Entregas
              </a>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Itens deixados no ambiente - Aguardando retirada pelo cliente */}
      {itensDeixados.length > 0 && (
        <Card className="border-2 border-orange-200">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HandHeart className="h-5 w-5 text-orange-600" />
                Aguardando retirada pelo cliente
              </div>
              <Badge variant="outline" className="text-lg px-3 py-1 bg-orange-100 text-orange-800 border-orange-300">
                {itensDeixados.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {itensDeixados.map((item) => {
                const local = item.comanda?.mesa
                  ? `Mesa ${item.comanda.mesa.numero}`
                  : item.comanda?.pontoEntrega?.nome ?? 'Balcão';
                const cliente = item.comanda?.cliente?.nome ?? 'Cliente Avulso';
                const deixadoEm = item.deixadoEm
                  ? new Date(item.deixadoEm).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : null;
                const minutosParados = item.deixadoEm
                  ? Math.floor((Date.now() - new Date(item.deixadoEm).getTime()) / 60000)
                  : null;
                return (
                  <div
                    key={item.itemId}
                    className={`p-3 bg-orange-50 border border-orange-200 rounded-lg ${
                      minutosParados && minutosParados > 10 ? 'ring-1 ring-red-400' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-semibold text-sm">{local}</p>
                          <span className="text-xs text-muted-foreground">• {cliente}</span>
                        </div>
                        <p className="text-sm font-medium mt-1">
                          {item.quantidade}x {item.produto?.nome ?? 'Item'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Ambiente: {item.ambienteRetirada?.nome ?? 'N/A'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Deixado por: {item.deixadoPorGarcom?.nome ?? 'N/A'}
                          {deixadoEm && ` às ${deixadoEm}`}
                        </p>
                        {item.motivo && (
                          <p className="text-xs text-orange-700 mt-1">Motivo: {item.motivo}</p>
                        )}
                        {minutosParados !== null && (
                          <p className={`text-xs mt-1 ${minutosParados > 10 ? 'text-red-600 font-medium' : 'text-muted-foreground'}`}>
                            Parado há {minutosParados} min
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => handleClienteRetirou(item.itemId)}
                        disabled={retirandoIds.has(item.itemId)}
                        className="flex-shrink-0 px-3 py-2 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {retirandoIds.has(item.itemId) ? 'Registrando...' : 'Cliente retirou'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pedidos Entregues - Últimos 3 */}
      {pedidosEntregues.length > 0 && (
        <Card className="border-2 border-green-200">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-green-600" />
                Pedidos Entregues
              </div>
              <Badge variant="outline" className="text-lg px-3 py-1 bg-green-100 text-green-800 border-green-300">
                {pedidosEntregues.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {pedidosEntregues.map((pedido) => {
                const clienteNome = getClienteLabel(pedido);
                const entregueItens = pedido.itens?.filter(
                  i => i.status === PedidoStatus.ENTREGUE && i.garcomEntregaId === user.id
                ) ?? [];
                return (
                  <div
                    key={pedido.id}
                    className="p-3 bg-green-50 border border-green-200 rounded-lg"
                  >
                    {/* Local • Cliente */}
                    <div className="flex items-center gap-1.5 flex-wrap mb-2">
                      <p className="font-semibold text-sm">
                        {getMesaLabel(pedido)}
                      </p>
                      {clienteNome !== 'Cliente Avulso' && (
                        <span className="text-xs text-muted-foreground">
                          • {clienteNome}
                        </span>
                      )}
                      <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300 text-xs">
                        ENTREGUE
                      </Badge>
                    </div>

                    {/* Itens com rastreabilidade */}
                    <div className="space-y-2">
                      {entregueItens.map((item) => {
                        const pronto = getProntoEmLabel(item);
                        const retirado = getRetiradoEmLabel(item);
                        const entregue = getEntregueEmLabel(item);
                        const retiradoPor = getRetiradoPorGarcomLabel(item);
                        const entreguePor = getGarcomEntregaItemLabel(item);
                        const tempoReacao = getTempoReacaoItemLabel(item);
                        const tempoEntrega = getTempoEntregaItemLabel(item);
                        return (
                          <div
                            key={item.id}
                            className="pl-2 border-l-2 border-green-300 text-sm"
                          >
                            <p className="font-medium text-sm">
                              {item.quantidade}x {item.produto?.nome ?? 'Item'}
                            </p>
                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                              {pronto && (
                                <span>Pronto: <span className="text-foreground font-medium">{pronto}</span></span>
                              )}
                              {retirado && (
                                <span>Retirado: <span className="text-foreground font-medium">{retirado}</span></span>
                              )}
                              {entregue && (
                                <span>Entregue: <span className="text-foreground font-medium">{entregue}</span></span>
                              )}
                              {retiradoPor !== 'Não registrado' && (
                                <span>Retirado por: <span className="text-foreground font-medium">{retiradoPor}</span></span>
                              )}
                              {entreguePor !== 'Não registrado' && (
                                <span>Entregue por: <span className="text-foreground font-medium">{entreguePor}</span></span>
                              )}
                              {tempoReacao !== 'Não registrado' && (
                                <span>Reação: <span className="text-foreground font-medium">{tempoReacao}</span></span>
                              )}
                              {tempoEntrega !== 'Não registrado' && (
                                <span>Entrega: <span className="text-foreground font-medium">{tempoEntrega}</span></span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
      </div>)}

      <DeixarNoAmbienteModal
        itemId={itemSelecionado?.id || null}
        produtoNome={itemSelecionado?.produtoNome}
        localEntrega={itemSelecionado?.localEntrega}
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSuccess={handleDeixarNoAmbienteSuccess}
      />
    </div>
  );
}
