'use client';

import { useEffect, useState, useCallback } from 'react';
import { CardCheckIn } from '@/components/turno/CardCheckIn';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Clock, Bell, Package, Plus, ClipboardList, CheckCircle, User, Wifi, WifiOff } from 'lucide-react';
import * as pedidoService from '@/services/pedidoService';
import { Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { useAuth } from '@/context/AuthContext';
import { useTurno } from '@/context/TurnoContext';
import { usePedidosSubscription } from '@/hooks/usePedidosSubscription';
import {
  upsertPedido,
  removePedido,
  dedupePedidos,
  temItensProntos,
  temItensEntregues,
  getGarcomEntregaLabel,
  getGarcomCriouLabel,
  getTempoEntregaLabel,
  getMesaLabel,
  getClienteLabel,
  getItensResumo,
  getHorarioEntregaLabel,
  getModoEntrega,
  getAmbienteRetiradaLabel,
} from '@/utils/normalizePedidoOperacional';


// ─── componente ─────────────────────────────────────────────────────────────

export default function GarcomPage() {
  const { user } = useAuth();
  const { temCheckIn, verificando: verificandoTurno } = useTurno();
  const [pedidosProntos, setPedidosProntos] = useState<Pedido[]>([]);
  const [pedidosEntregues, setPedidosEntregues] = useState<Pedido[]>([]);
  const [horaAtual, setHoraAtual] = useState<string>('');
  const [dataAtual, setDataAtual] = useState<string>('');

  // ✅ Usa SocketContext autenticado (com JWT → entra no room do tenant)
  const { pedidoAtualizado, novoPedido, isConnected } = usePedidosSubscription();

  // ── carga inicial ────────────────────────────────────────────────────────
  const carregarDados = useCallback(async () => {
    try {
      const [prontos, todos] = await Promise.all([
        pedidoService.getPedidosProntos().catch(() => []),
        pedidoService.getPedidos({ status: PedidoStatus.ENTREGUE }).catch(() => []),
      ]);
      // prontos: converte PedidoPronto[] → Pedido[] e deduplicar
      setPedidosProntos(dedupePedidos(prontos as unknown as Pedido[]));
      // entregues: filtrar apenas pedidos com itens entregues, dedupar, últimos 5
      const entregues = dedupePedidos(
        (todos as Pedido[]).filter(p =>
          p.itens?.some(i => i.status === PedidoStatus.ENTREGUE)
        )
      ).reverse().slice(0, 3);
      setPedidosEntregues(entregues);
    } catch (error) {
      console.error('Erro ao carregar dados do garçom:', error);
    }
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

    const entregue = temItensEntregues(pedidoAtualizado);
    const pronto = temItensProntos(pedidoAtualizado);

    // Move entre listas sem reload
    if (entregue) {
      setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
      setPedidosEntregues(prev => upsertPedido(prev, pedidoAtualizado).slice(0, 3));
    } else if (pronto) {
      setPedidosProntos(prev => upsertPedido(prev, pedidoAtualizado));
    } else {
      // status intermediário ou cancelado: remove de prontos
      setPedidosProntos(prev => removePedido(prev, pedidoAtualizado.id));
    }
  }, [pedidoAtualizado]);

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
                  ? `${pedidosProntos.length} aguardando entrega` 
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
                const garcomCriou = getGarcomCriouLabel(pedido);
                return (
                  <div
                    key={pedido.id}
                    className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <p className="font-semibold text-sm">
                          {getMesaLabel(pedido)}
                        </p>
                        {getClienteLabel(pedido) !== 'Cliente Avulso' && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {getClienteLabel(pedido)}
                          </p>
                        )}
                        <div className="flex items-center gap-1 mt-0.5">
                          <User className="h-3 w-3 text-muted-foreground" />
                          <p className="text-xs text-muted-foreground">
                            Garçom: <span className="font-medium text-foreground">{garcomCriou}</span>
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 text-yellow-700">
                          {getItensResumo(pedido)}
                        </p>
                      </div>
                      <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-yellow-300">
                        PRONTO
                      </Badge>
                    </div>
                  </div>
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
                const modo = getModoEntrega(pedido);
                const clienteNome = getClienteLabel(pedido);
                const garcomNome = getGarcomEntregaLabel(pedido);
                const ambienteRetirada = getAmbienteRetiradaLabel(pedido);
                const horario = getHorarioEntregaLabel(pedido);
                const tempo = getTempoEntregaLabel(pedido);
                return (
                  <div
                    key={pedido.id}
                    className="p-3 bg-green-50 border border-green-200 rounded-lg"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">

                        {/* Local • Cliente */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-semibold text-sm">
                            {getMesaLabel(pedido)}
                          </p>
                          {clienteNome !== 'Cliente Avulso' && (
                            <span className="text-xs text-muted-foreground">
                              • {clienteNome}
                            </span>
                          )}
                        </div>

                        {/* Modo de entrega */}
                        <div className="flex items-center gap-1 mt-1">
                          <User className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          {modo === 'retirada' ? (
                            <p className="text-xs text-muted-foreground">
                              Retirado no ambiente:
                              <span className="font-medium text-foreground ml-1">
                                {ambienteRetirada ?? 'Desconhecido'}
                              </span>
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Entregue por:
                              <span className="font-medium text-foreground ml-1">
                                {garcomNome}
                              </span>
                            </p>
                          )}
                        </div>

                        {/* Itens */}
                        {pedido.itens && pedido.itens.length > 0 && (
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {getItensResumo(pedido)}
                          </p>
                        )}

                        {/* Tempo + Hora */}
                        <div className="flex items-center gap-3 mt-0.5">
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">
                              Tempo: <span className="font-medium text-green-700">{tempo}</span>
                            </span>
                          </div>
                          {horario && (
                            <span className="text-xs text-muted-foreground">
                              Entregue às <span className="font-medium">{horario}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300 flex-shrink-0 self-start">
                        ENTREGUE
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
      </div>)}
    </div>
  );
}
