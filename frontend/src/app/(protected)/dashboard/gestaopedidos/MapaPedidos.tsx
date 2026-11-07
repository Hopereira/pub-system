'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { RefreshCw, Package, Filter, Clock, Flame, CheckCircle, AlertCircle, Ban, MapPin, ShoppingBag, CheckCheck, WifiOff, Truck, PackageX } from 'lucide-react';
import { getPedidos, retirarItem, marcarComoEntregue } from '@/services/pedidoService';
import { getAmbientes } from '@/services/ambienteService';
import { Ambiente } from '@/types/ambiente';
import { useAuth } from '@/context/AuthContext';
import { Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { logger } from '@/lib/logger';
import { toast } from 'sonner';
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';
import { DeixarNoAmbienteModal } from '@/components/pedidos/DeixarNoAmbienteModal';

/**
 * Componente de Supervisão de Pedidos para ADMIN/GERENTE
 * 
 * Características:
 * - Visão completa de todos os pedidos
 * - Filtros por ambiente dinâmico
 * - Tabs por status
 * - Métricas em tempo real
 */
export default function MapaPedidos() {
  const { user } = useAuth();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [ambientes, setAmbientes] = useState<Ambiente[]>([]);
  const [ambienteSelecionado, setAmbienteSelecionado] = useState<string>('todos');
  const [statusFiltro, setStatusFiltro] = useState<PedidoStatus | 'todos' | 'ENTREGUES'>('todos');
  const [isLoading, setIsLoading] = useState(true);
  const isGarcom = user?.cargo === 'GARCOM';
  const isAdmin = user?.cargo === 'ADMIN' || user?.cargo === 'GERENTE';
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pedidosProntosAnteriores, setPedidosProntosAnteriores] = useState<Set<string>>(new Set());
  const [modalOpen, setModalOpen] = useState(false);
  const [itemSelecionado, setItemSelecionado] = useState<{
    id: string;
    produtoNome: string;
    localEntrega: string;
  } | null>(null);

  // Hook de WebSocket para atualizações em tempo real
  const { novoPedido, pedidoAtualizado, isConnected } = usePedidosSubscription();

  // Definir loadPedidos antes dos useEffects que o utilizam
  const loadPedidos = useCallback(async () => {
    try {
      const data = await getPedidos();
      setPedidos(data);
      
      logger.debug('Pedidos carregados', { 
        module: 'MapaPedidos',
        data: { total: data.length }
      });
    } catch (error) {
      logger.error('Erro ao carregar pedidos', { 
        module: 'MapaPedidos',
        error: error as Error 
      });
      toast.error('Erro ao carregar pedidos');
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    try {
      setIsLoading(true);

      // Carrega ambientes
      const ambientesData = await getAmbientes();
      const ambientesPreparo = ambientesData?.filter((amb) => amb.tipo === 'PREPARO') || [];
      setAmbientes(ambientesPreparo);

      // Carrega pedidos iniciais
      const pedidosData = await getPedidos();
      setPedidos(pedidosData);

      logger.log('✅ Dados iniciais carregados', {
        module: 'SupervisaoPedidos',
        data: {
          ambientes: ambientesPreparo.length,
          pedidos: pedidosData.length
        }
      });
    } catch (error) {
      logger.error('Erro ao carregar dados iniciais', {
        module: 'SupervisaoPedidos',
        error: error as Error
      });
      toast.error('Erro ao carregar dados');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // ✅ OTIMIZADO: Atualização incremental ao invés de recarregar tudo
  useEffect(() => {
    if (novoPedido) {
      setPedidos((prev) => {
        // Evita duplicatas
        const exists = prev.some(p => p.id === novoPedido.id);
        if (exists) return prev;
        return [novoPedido, ...prev];
      });
    }
  }, [novoPedido]);

  // ✅ OTIMIZADO: Atualiza apenas o pedido modificado
  useEffect(() => {
    if (pedidoAtualizado) {
      setPedidos((prev) => {
        const exists = prev.some(p => p.id === pedidoAtualizado.id);
        
        if (exists) {
          // Atualiza o pedido existente
          return prev.map((p) => 
            p.id === pedidoAtualizado.id ? pedidoAtualizado : p
          );
        }
        
        // Se não existe, adiciona (caso raro)
        return [pedidoAtualizado, ...prev];
      });
    }
  }, [pedidoAtualizado]);

  // Detecta novos pedidos prontos e toca som
  useEffect(() => {
    const pedidosProntos = pedidos.filter((pedido) =>
      pedido.itens.some((item) => item.status === PedidoStatus.PRONTO || item.status === PedidoStatus.QUASE_PRONTO)
    );

    const idsProntos = new Set(pedidosProntos.map((p) => p.id));

    // Verifica se há novos pedidos prontos
    const novosProntos = pedidosProntos.filter(
      (pedido) => !pedidosProntosAnteriores.has(pedido.id)
    );

    if (novosProntos.length > 0 && pedidosProntosAnteriores.size > 0) {
      // ✅ CORREÇÃO: Toca som com tratamento de erro melhorado
      const audio = new Audio('/sounds/notification.mp3');
      audio.play().catch((e) => {
        logger.warn('⚠️ Som de notificação não disponível', {
          module: 'MapaPedidos',
          error: e
        });
      });

      // Mostra toast
      toast.success(`🔔 ${novosProntos.length} pedido(s) pronto(s) para entrega!`, {
        duration: 5000,
      });
    }

    setPedidosProntosAnteriores(idsProntos);
  }, [pedidos]);

  // ✅ OTIMIZADO: Polling apenas se desconectado (60s ao invés de 30s)
  useEffect(() => {
    if (!isConnected && !isLoading) {
      const intervalId = setInterval(() => {
        loadPedidos();
      }, 60000); // 60 segundos
      
      return () => clearInterval(intervalId);
    }
  }, [isConnected, isLoading, loadPedidos]);



  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadPedidos();
    setIsRefreshing(false);
    toast.success('Pedidos atualizados!');
  };

  // Função para retirar item
  const handleRetirarItem = async (itemId: string) => {
    if (!user?.id) {
      toast.error('Você precisa estar autenticado para retirar pedidos');
      return;
    }

    // Verifica se é garçom
    if (user.cargo !== 'GARCOM') {
      toast.error('Apenas garçons podem retirar pedidos');
      return;
    }

    try {
      await retirarItem(itemId);
      toast.success('Item retirado com sucesso!');
    } catch (error) {
      logger.error('Erro ao retirar item', { 
        module: 'MapaPedidos',
        error: error as Error 
      });
      const errorMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || '';
      if (errorMessage.toLowerCase().includes('turno') || errorMessage.toLowerCase().includes('check-in')) {
        toast.error('⏰ Faça check-in antes de retirar pedidos. Acesse a Área do Garçom para iniciar seu turno.');
      } else {
        toast.error(errorMessage || 'Erro ao retirar item');
      }
    }
  };

  // Função para marcar como entregue
  const handleMarcarEntregue = async (itemId: string) => {
    if (!user?.id) {
      toast.error('Você precisa estar autenticado para entregar pedidos');
      return;
    }

    // Verifica se é garçom
    if (user.cargo !== 'GARCOM') {
      toast.error('Apenas garçons podem entregar pedidos');
      return;
    }

    try {
      await marcarComoEntregue(itemId);
      toast.success('✅ Item marcado como entregue!');
    } catch (error) {
      logger.error('Erro ao marcar item como entregue', { 
        module: 'MapaPedidos',
        error: error as Error 
      });
      const errorMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || '';
      if (errorMessage.toLowerCase().includes('turno') || errorMessage.toLowerCase().includes('check-in')) {
        toast.error('⏰ Faça check-in antes de entregar pedidos. Acesse a Área do Garçom para iniciar seu turno.');
      } else {
        toast.error(errorMessage || 'Erro ao marcar como entregue');
      }
    }
  };

  const handleDeixarNoAmbiente = (itemId: string, pedido: Pedido) => {
    const item = pedido.itens.find((i) => i.id === itemId);
    if (!item) return;

    if (item.status !== PedidoStatus.RETIRADO) {
      toast.error('Retire o item antes de registrar cliente não encontrado.');
      return;
    }

    const localEntrega = pedido.comanda?.mesa
      ? `Mesa ${pedido.comanda.mesa.numero}`
      : pedido.comanda?.pontoEntrega?.nome || 'Balcão';

    setItemSelecionado({
      id: itemId,
      produtoNome: item.produto?.nome || 'Item',
      localEntrega,
    });
    setModalOpen(true);
  };

  // ✅ OTIMIZADO: useMemo para filtros (só recalcula quando dependências mudam)
  const pedidosFiltrados = useMemo(() => {
    return pedidos
      .filter((pedido) => {
        // ✅ CORREÇÃO: Garçom vê TODOS os pedidos (igual ao ADM)
        // Removido filtro restritivo - garçom precisa acompanhar todos os pedidos

        // Filtro por ambiente
        if (ambienteSelecionado !== 'todos') {
          const temItemDoAmbiente = pedido.itens.some(
            (item) => item.produto?.ambiente?.id === ambienteSelecionado
          );
          if (!temItemDoAmbiente) return false;
        }

        // Filtro por status
        if (statusFiltro !== 'todos') {
          if (statusFiltro === 'ENTREGUES') {
            // Filtra por todos os tipos de entrega
            const temItemEntregue = pedido.itens.some((item) => 
              item.status === PedidoStatus.ENTREGUE || item.status === PedidoStatus.DEIXADO_NO_AMBIENTE
            );
            if (!temItemEntregue) return false;
          } else {
            // Filtra por status específico
            const temItemComStatus = pedido.itens.some((item) => item.status === statusFiltro);
            if (!temItemComStatus) return false;
          }
        }

        return true;
      })
      // Ordena do mais recente para o mais antigo
      .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
  }, [pedidos, ambienteSelecionado, statusFiltro]);

  // ✅ OTIMIZADO: useMemo para métricas (só recalcula quando pedidos filtrados mudam)
  const metricas = useMemo(() => ({
    total: pedidosFiltrados.length,
    feito: pedidosFiltrados.filter((p) => p.itens.some((i) => i.status === PedidoStatus.FEITO)).length,
    emPreparo: pedidosFiltrados.filter((p) => p.itens.some((i) => i.status === PedidoStatus.EM_PREPARO)).length,
    quasePronto: pedidosFiltrados.filter((p) => p.itens.some((i) => i.status === PedidoStatus.QUASE_PRONTO)).length,
    pronto: pedidosFiltrados.filter((p) => p.itens.some((i) => i.status === PedidoStatus.PRONTO)).length,
    retirado: pedidosFiltrados.filter((p) => p.itens.some((i) => i.status === PedidoStatus.RETIRADO)).length,
    entregue: pedidosFiltrados.filter((p) => p.itens.some((i) => 
      i.status === PedidoStatus.ENTREGUE || i.status === PedidoStatus.DEIXADO_NO_AMBIENTE
    )).length,
  }), [pedidosFiltrados]);

  const getStatusIcon = (status: PedidoStatus) => {
    switch (status) {
      case PedidoStatus.FEITO:
        return <Clock className="h-4 w-4" />;
      case PedidoStatus.EM_PREPARO:
        return <Flame className="h-4 w-4" />;
      case PedidoStatus.QUASE_PRONTO:
        return <Clock className="h-4 w-4" />;
      case PedidoStatus.PRONTO:
        return <CheckCircle className="h-4 w-4" />;
      case PedidoStatus.RETIRADO:
        return <ShoppingBag className="h-4 w-4" />;
      case PedidoStatus.ENTREGUE:
        return <Package className="h-4 w-4" />;
      case PedidoStatus.DEIXADO_NO_AMBIENTE:
        return <Package className="h-4 w-4" />;
      case PedidoStatus.CANCELADO:
        return <Ban className="h-4 w-4" />;
      default:
        return <AlertCircle className="h-4 w-4" />;
    }
  };

  const getStatusColor = (status: PedidoStatus) => {
    switch (status) {
      case PedidoStatus.FEITO:
        return 'bg-gray-100 text-gray-800 border-gray-300';
      case PedidoStatus.EM_PREPARO:
        return 'bg-orange-100 text-orange-800 border-orange-300';
      case PedidoStatus.QUASE_PRONTO:
        return 'bg-yellow-100 text-yellow-800 border-yellow-300';
      case PedidoStatus.PRONTO:
        return 'bg-green-100 text-green-800 border-green-300';
      case PedidoStatus.RETIRADO:
        return 'bg-purple-100 text-purple-800 border-purple-300';
      case PedidoStatus.ENTREGUE:
        return 'bg-blue-100 text-blue-800 border-blue-300';
      case PedidoStatus.DEIXADO_NO_AMBIENTE:
        return 'bg-blue-100 text-blue-800 border-blue-300';
      case PedidoStatus.CANCELADO:
        return 'bg-red-100 text-red-800 border-red-300';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  const formatarMinutos = (minutos: number | null | undefined): string => {
    if (!minutos || minutos <= 0) return '';
    if (minutos < 60) return `${minutos}min`;
    const h = Math.floor(minutos / 60);
    const m = minutos % 60;
    return m > 0 ? `${h}h ${m}min` : `${h}h`;
  };

  const getTempoDecorrido = (dataPedido: string) => {
    const agora = new Date();
    const pedidoData = new Date(dataPedido);
    const diffMs = agora.getTime() - pedidoData.getTime();
    const diffMinutos = Math.floor(diffMs / 60000);
    
    if (diffMinutos < 1) return 'Agora mesmo';
    if (diffMinutos === 1) return '1 minuto';
    if (diffMinutos < 60) return `${diffMinutos} minutos`;
    
    const diffHoras = Math.floor(diffMinutos / 60);
    const minutosRestantes = diffMinutos % 60;
    
    if (diffHoras === 1) {
      return minutosRestantes > 0 ? `1h ${minutosRestantes}min` : '1 hora';
    }
    
    return minutosRestantes > 0 ? `${diffHoras}h ${minutosRestantes}min` : `${diffHoras} horas`;
  };

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-12 bg-gray-200 rounded"></div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-gray-200 rounded"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Gestão de Pedidos</h1>
          <p className="text-muted-foreground mt-1">
            Acompanhe todos os pedidos e localize seus clientes
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* ✅ CORREÇÃO: Indicador visual de conexão WebSocket */}
          {!isConnected && (
            <Badge variant="destructive" className="animate-pulse flex items-center gap-1">
              <WifiOff className="h-3 w-3" />
              Offline - Atualizando a cada 60s
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Filtros */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Filter className="h-5 w-5" />
            Filtros
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col md:flex-row gap-4">
          <div className="flex-1">
            <label className="text-sm font-medium mb-2 block">Ambiente de Preparo</label>
            <Select value={ambienteSelecionado} onValueChange={setAmbienteSelecionado}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione o ambiente" />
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
          </div>

          <div className="flex-1">
            <label className="text-sm font-medium mb-2 block">Status</label>
            <Select
              value={statusFiltro}
              onValueChange={(value) => setStatusFiltro(value as PedidoStatus | 'todos' | 'ENTREGUES')}
            >
              <SelectTrigger>
                <SelectValue placeholder="Selecione o status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os Status</SelectItem>
                <SelectItem value={PedidoStatus.FEITO}>Aguardando</SelectItem>
                <SelectItem value={PedidoStatus.EM_PREPARO}>Em Preparo</SelectItem>
                <SelectItem value={PedidoStatus.QUASE_PRONTO}>Quase Pronto</SelectItem>
                <SelectItem value={PedidoStatus.PRONTO}>Pronto</SelectItem>
                <SelectItem value={PedidoStatus.RETIRADO}>Retirado (a caminho)</SelectItem>
                <SelectItem value="ENTREGUES">Entregues (Todos)</SelectItem>
                <SelectItem value={PedidoStatus.ENTREGUE}>Entregue (Garçom)</SelectItem>
                <SelectItem value={PedidoStatus.DEIXADO_NO_AMBIENTE}>Retirado (Cliente)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Métricas - Clicáveis como Filtros */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === 'todos' ? 'ring-2 ring-primary' : ''
          }`}
          onClick={() => setStatusFiltro('todos')}
        >
          <CardHeader className="pb-2">
            <CardDescription>Total</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metricas.total}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === PedidoStatus.FEITO ? 'ring-2 ring-gray-500' : ''
          }`}
          onClick={() => setStatusFiltro(PedidoStatus.FEITO)}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Clock className="h-3 w-3" /> Aguardando
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-gray-700">{metricas.feito}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === PedidoStatus.EM_PREPARO ? 'ring-2 ring-orange-500' : ''
          }`}
          onClick={() => setStatusFiltro(PedidoStatus.EM_PREPARO)}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Flame className="h-3 w-3" /> Em Preparo
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">{metricas.emPreparo}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === PedidoStatus.QUASE_PRONTO ? 'ring-2 ring-yellow-500' : ''
          }`}
          onClick={() => setStatusFiltro(PedidoStatus.QUASE_PRONTO)}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Clock className="h-3 w-3" /> Quase Pronto
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">{metricas.quasePronto}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === PedidoStatus.PRONTO ? 'ring-2 ring-green-500' : ''
          }`}
          onClick={() => setStatusFiltro(PedidoStatus.PRONTO)}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <CheckCircle className="h-3 w-3" /> Prontos
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{metricas.pronto}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === PedidoStatus.RETIRADO ? 'ring-2 ring-purple-500' : ''
          }`}
          onClick={() => setStatusFiltro(PedidoStatus.RETIRADO)}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Truck className="h-3 w-3" /> A caminho
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">{metricas.retirado}</div>
          </CardContent>
        </Card>

        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFiltro === 'ENTREGUES' ? 'ring-2 ring-blue-500' : ''
          }`}
          onClick={() => setStatusFiltro('ENTREGUES')}
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Package className="h-3 w-3" /> Entregues
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{metricas.entregue}</div>
          </CardContent>
        </Card>
      </div>

      {/* Lista de Pedidos */}
      {pedidosFiltrados.length === 0 ? (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Nenhum pedido encontrado com os filtros selecionados.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {pedidosFiltrados.map((pedido) => (
            <Card key={pedido.id} className="hover:shadow-lg transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <CardTitle className="text-base">
                      Pedido #{pedido.id.slice(0, 8)}
                    </CardTitle>
                    <CardDescription className="text-xs mt-1 space-y-1">
                      {pedido.comanda?.cliente && (
                        <div className="flex items-center gap-1 font-medium text-foreground">
                          👤 {pedido.comanda.cliente.nome}
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {pedido.comanda?.mesa
                          ? `Mesa ${pedido.comanda.mesa.numero}`
                          : pedido.comanda?.pontoEntrega
                          ? pedido.comanda.pontoEntrega.nome
                          : 'Balcão'}
                      </div>
                      <div className="flex items-center gap-1 text-orange-600">
                        ⏱️ {getTempoDecorrido(pedido.data)}
                      </div>
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {pedido.itens.length} {pedido.itens.length === 1 ? 'item' : 'itens'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {pedido.itens.map((item) => {
                  const retiradoPorUsuario = Boolean(user?.id && item.retiradoPorGarcomId === user.id);
                  const retiradoPorOutroGarcom = item.status === PedidoStatus.RETIRADO && !retiradoPorUsuario;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 border-b pb-2 last:border-0"
                    >
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="font-medium text-sm">{item.produto?.nome || 'Produto removido'}</p>
                        <p className="text-xs text-muted-foreground">
                          Qtd: {item.quantidade} | {item.produto?.ambiente?.nome || 'N/A'}
                        </p>
                        {/* Garçom que retirou (A caminho) */}
                        {item.retiradoPorGarcom && item.status === PedidoStatus.RETIRADO && (
                          <p className="text-xs text-purple-600 font-medium mt-1">
                            🛍️ A caminho — {item.retiradoPorGarcom.nome}
                          </p>
                        )}
                        {/* Quem entregou (ENTREGUE) */}
                        {item.status === PedidoStatus.ENTREGUE && item.garcomEntrega?.nome && (
                          <p className="text-xs text-blue-600 font-medium mt-1">
                            ✅ Entregue por: {item.garcomEntrega.nome}
                          </p>
                        )}
                        {item.status === PedidoStatus.ENTREGUE && !item.garcomEntrega?.nome && (
                          <p className="text-xs text-green-600 font-medium mt-1">
                            ✅ Cliente retirou
                          </p>
                        )}
                        {/* Tempos de preparo e entrega */}
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                          {item.tempoPreparoMinutos != null && item.tempoPreparoMinutos > 0 && (
                            <span className="text-xs text-muted-foreground">
                              🍳 Preparo: {formatarMinutos(item.tempoPreparoMinutos)}
                            </span>
                          )}
                          {item.tempoEntregaMinutos != null && item.tempoEntregaMinutos > 0 && (
                            <span className="text-xs text-muted-foreground">
                              � Entrega: {formatarMinutos(item.tempoEntregaMinutos)}
                            </span>
                          )}
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-xs flex items-center gap-1 ${getStatusColor(item.status)}`}
                      >
                        {getStatusIcon(item.status)}
                        {item.status.replace('_', ' ')}
                      </Badge>
                    </div>
                    
                    {/* ✅ CORREÇÃO: Botões de Ação - desabilitados se produto removido */}
                    <div className="flex gap-2">
                      {item.produto && item.status === PedidoStatus.PRONTO && isGarcom && (
                        <Button
                          size="sm"
                          variant="default"
                          className="flex-1 bg-green-600 hover:bg-green-700"
                          onClick={() => handleRetirarItem(item.id)}
                        >
                          <ShoppingBag className="h-3 w-3 mr-1" />
                          Retirar
                        </Button>
                      )}
                      
                      {item.produto && item.status === PedidoStatus.RETIRADO && retiradoPorUsuario && (
                        <>
                          <Button
                            size="sm"
                            variant="default"
                            className="flex-1 bg-blue-600 hover:bg-blue-700"
                            onClick={() => handleMarcarEntregue(item.id)}
                          >
                            <CheckCheck className="h-3 w-3 mr-1" />
                            Entregar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 border-orange-300 text-orange-700 hover:bg-orange-50"
                            onClick={() => handleDeixarNoAmbiente(item.id, pedido)}
                          >
                            <PackageX className="h-3 w-3 mr-1" />
                            Cliente não encontrado
                          </Button>
                        </>
                      )}
                      {retiradoPorOutroGarcom && (
                        <span className="text-xs text-purple-700 font-medium">
                          A caminho com {item.retiradoPorGarcom?.nome || 'outro garçom'}
                        </span>
                      )}
                      {item.status === PedidoStatus.ENTREGUE && (
                        <span className="text-xs text-blue-700 font-medium">Entrega finalizada</span>
                      )}
                      {item.status === PedidoStatus.DEIXADO_NO_AMBIENTE && (
                        <span className="text-xs text-orange-700 font-medium">Deixado no ambiente</span>
                      )}
                      {/* Aviso se produto foi removido */}
                      {!item.produto && (
                        <span className="text-xs text-red-500 italic">Produto indisponível</span>
                      )}
                    </div>
                  </div>
                  );
                })}

              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <DeixarNoAmbienteModal
        itemId={itemSelecionado?.id || null}
        produtoNome={itemSelecionado?.produtoNome}
        localEntrega={itemSelecionado?.localEntrega}
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSuccess={loadPedidos}
      />
    </div>
  );
}
