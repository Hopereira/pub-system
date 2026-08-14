'use client';

import { useState, useEffect } from 'react';
import { MapaVisual } from '@/components/mapa/MapaVisual';
import { useAuth } from '@/context/AuthContext';
import { getAmbientes } from '@/services/ambienteService';
import { getComandasByPontoEntrega } from '@/services/comandaService';
import { Comanda } from '@/types/comanda';
import { MesaMapa, PontoEntregaMapa } from '@/types/mapa';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Clock, MapPin, Package, Plus, User } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { GarcomRouteGuard } from '../GarcomRouteGuard';

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(valor);
}

function calcularTotalComanda(comanda: Comanda): number {
  return (comanda.pedidos || []).reduce((total, pedido) => total + Number(pedido.total || 0), 0);
}

function formatarHorario(valor?: string): string {
  if (!valor) return 'Não registrado';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return 'Não registrado';
  return data.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getAmbientePontoLabel(ponto?: PontoEntregaMapa | null): string {
  return ponto?.ambienteAtendimento?.nome || ponto?.ambientePreparo?.nome || 'Não informado';
}

export default function MapaVisualGarcomPage() {
  return (
    <GarcomRouteGuard>
      <MapaVisualGarcomPageContent />
    </GarcomRouteGuard>
  );
}

function MapaVisualGarcomPageContent() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [mesaSelecionada, setMesaSelecionada] = useState<MesaMapa | null>(null);
  const [pontoSelecionado, setPontoSelecionado] = useState<PontoEntregaMapa | null>(null);
  const [comandasPonto, setComandasPonto] = useState<Comanda[]>([]);
  const [loadingComandasPonto, setLoadingComandasPonto] = useState(false);
  const [ambienteIdResolvido, setAmbienteIdResolvido] = useState<string>('');
  const [ambienteLoading, setAmbienteLoading] = useState(true);

  useEffect(() => {
    const resolverAmbiente = async () => {
      if (user?.ambienteId) {
        setAmbienteIdResolvido(user.ambienteId);
        setAmbienteLoading(false);
        return;
      }
      try {
        const ambientes = await getAmbientes();
        const primeiro = ambientes.find(a => a.tipo === 'ATENDIMENTO') || ambientes[0];
        setAmbienteIdResolvido(primeiro?.id || '');
      } catch {
        setAmbienteIdResolvido('');
      } finally {
        setAmbienteLoading(false);
      }
    };
    if (!isLoading) resolverAmbiente();
  }, [user, isLoading]);

  const ambienteId = ambienteIdResolvido;

  const handleMesaClick = (mesa: MesaMapa) => {
    setMesaSelecionada(mesa);
  };

  const handlePontoClick = async (ponto: PontoEntregaMapa) => {
    setPontoSelecionado(ponto);
    setComandasPonto([]);
    setLoadingComandasPonto(true);

    try {
      const comandas = await getComandasByPontoEntrega(ponto.id);
      setComandasPonto(comandas);
    } catch (error) {
      console.error('Erro ao carregar comandas do ponto de entrega:', error);
      setComandasPonto([]);
    } finally {
      setLoadingComandasPonto(false);
    }
  };

  const handleNovoPedido = (mesaId?: string) => {
    if (mesaId) {
      router.push(`/garcom/novo-pedido?mesaId=${mesaId}`);
    } else {
      router.push('/garcom/novo-pedido');
    }
    setMesaSelecionada(null);
  };

  // Mostrar loading enquanto carrega usuário ou ambiente
  if (isLoading || ambienteLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p>Carregando...</p>
      </div>
    );
  }

  // Validar se tem ambienteId
  if (!ambienteId) {
    return (
      <div className="container mx-auto p-4">
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
          <h2 className="text-lg font-semibold text-yellow-800">Ambiente não encontrado</h2>
          <p className="text-yellow-700 mt-2">
            Seu usuário não está associado a nenhum ambiente. Entre em contato com o administrador.
          </p>
          <Button 
            onClick={() => router.push('/garcom')} 
            className="mt-4"
            variant="outline"
          >
            Voltar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push('/garcom')}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Voltar
            </Button>
            <div>
              <h1 className="text-3xl font-bold">Mapa Visual</h1>
              <p className="text-muted-foreground">
                Visualize mesas e pontos de entrega em tempo real
              </p>
            </div>
          </div>

          <Button onClick={() => handleNovoPedido()}>
            <Plus className="h-4 w-4 mr-2" />
            Novo Pedido
          </Button>
        </div>

        {/* Mapa */}
        <MapaVisual
          ambienteId={ambienteId}
          onMesaClick={handleMesaClick}
          onPontoClick={handlePontoClick}
        />

        {/* Dialog de Detalhes da Mesa */}
        <Dialog open={!!mesaSelecionada} onOpenChange={() => setMesaSelecionada(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Mesa {mesaSelecionada?.numero}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-muted-foreground">Status</p>
                <Badge
                  variant={
                    mesaSelecionada?.status === 'LIVRE'
                      ? 'success'
                      : mesaSelecionada?.status === 'OCUPADA'
                      ? 'warning'
                      : 'default'
                  }
                >
                  {mesaSelecionada?.status}
                </Badge>
              </div>

              {mesaSelecionada?.status === 'OCUPADA' && mesaSelecionada.comanda && (
                <div>
                  <p className="text-sm text-muted-foreground">Cliente</p>
                  <p className="font-medium">{mesaSelecionada.comanda.cliente?.nome || 'Cliente não identificado'}</p>
                  {mesaSelecionada.comanda.cliente?.cpf && (
                    <p className="text-sm text-muted-foreground">CPF: {mesaSelecionada.comanda.cliente.cpf}</p>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2">
                {mesaSelecionada?.status === 'LIVRE' && (
                  <Button onClick={() => handleNovoPedido(mesaSelecionada.id)} className="w-full">
                    <Plus className="h-4 w-4 mr-2" />
                    Abrir Mesa / Criar Pedido
                  </Button>
                )}
                
                {mesaSelecionada?.status === 'OCUPADA' && mesaSelecionada.comanda && (
                  <>
                    <Button 
                      onClick={() => handleNovoPedido(mesaSelecionada.id)}
                      className="w-full"
                      variant="default"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Adicionar Pedido
                    </Button>
                    <Button 
                      onClick={() => router.push(`/dashboard/operacional/pedidos-prontos`)}
                      className="w-full"
                      variant="outline"
                    >
                      Ver Pedidos Prontos
                    </Button>
                  </>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Dialog de Detalhes do Ponto de Entrega */}
        <Dialog
          open={!!pontoSelecionado}
          onOpenChange={(open) => {
            if (!open) {
              setPontoSelecionado(null);
              setComandasPonto([]);
              setLoadingComandasPonto(false);
            }
          }}
        >
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-blue-600" />
                Ponto de entrega: {pontoSelecionado?.nome}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-lg border p-3">
                  <p className="text-sm text-muted-foreground">Ambiente</p>
                  <p className="font-medium">{getAmbientePontoLabel(pontoSelecionado)}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-sm text-muted-foreground">Status</p>
                  <Badge variant={pontoSelecionado?.ativo ? 'success' : 'secondary'}>
                    {pontoSelecionado?.ativo ? 'Ativo' : 'Inativo'}
                  </Badge>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-sm text-muted-foreground">Comandas abertas</p>
                  <p className="font-semibold">{comandasPonto.length}</p>
                </div>
              </div>

              {pontoSelecionado?.descricao && (
                <div>
                  <p className="text-sm text-muted-foreground">Descrição</p>
                  <p>{pontoSelecionado.descricao}</p>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Comandas abertas neste ponto</h3>
                  {loadingComandasPonto && (
                    <span className="text-sm text-muted-foreground">Carregando...</span>
                  )}
                </div>

                {!loadingComandasPonto && comandasPonto.length === 0 && (
                  <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
                    Nenhuma comanda aberta neste ponto de entrega.
                  </div>
                )}

                {comandasPonto.map((comanda) => {
                  const total = calcularTotalComanda(comanda);
                  return (
                    <div key={comanda.id} className="rounded-lg border p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <User className="h-4 w-4 text-muted-foreground" />
                            <p className="font-semibold">
                              {comanda.cliente?.nome || 'Cliente não identificado'}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                            <span>Comanda #{comanda.id.slice(0, 8)}</span>
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              Aberta às {formatarHorario(comanda.criadoEm || comanda.dataAbertura)}
                            </span>
                            <span>Total: {formatarMoeda(total)}</span>
                          </div>
                        </div>
                        <Badge variant="outline">{comanda.status}</Badge>
                      </div>

                      {comanda.pedidos?.length ? (
                        <div className="space-y-2">
                          {comanda.pedidos.map((pedido) => (
                            <div key={pedido.id} className="rounded-md bg-muted/50 p-3">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2">
                                  <Package className="h-4 w-4 text-muted-foreground" />
                                  <span className="font-medium">Pedido #{pedido.id.slice(0, 8)}</span>
                                </div>
                                <Badge variant="outline">{pedido.status}</Badge>
                              </div>
                              <div className="space-y-1">
                                {pedido.itens?.map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-2 text-sm"
                                  >
                                    <span>
                                      {item.quantidade}x {item.produto?.nome || 'Item'}
                                    </span>
                                    <Badge variant="secondary" className="text-xs">
                                      {item.status || pedido.status}
                                    </Badge>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">Nenhum pedido vinculado.</p>
                      )}

                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={() => router.push(`/dashboard/comandas/${comanda.id}`)}
                      >
                        Ver detalhes da comanda
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          </DialogContent>
        </Dialog>
    </div>
  );
}
