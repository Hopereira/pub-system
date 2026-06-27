'use client';

import { Clock, MapPin, Table, Users, PackageX, CheckCircle, ShoppingBag, Truck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { PedidoStatus } from '@/types/pedido-status.enum';
import {
  canDeixarNoAmbiente,
  canEntregar,
  canRetirar,
  UsuarioAcaoPedido,
} from '@/utils/normalizePedidoOperacional';

interface ItemPedido {
  id: string;
  produto: {
    nome: string;
  };
  quantidade: number;
  observacao?: string;
  prontoEm?: string | Date;
  status?: PedidoStatus | string;
  retiradoEm?: string | Date | null;
  entregueEm?: string | Date | null;
  retiradoPorGarcomId?: string | null;
  garcomEntregaId?: string | null;
  deixadoPorGarcomId?: string | null;
  retiradoPorGarcom?: { id: string; nome: string } | null;
  garcomEntrega?: { id: string; nome: string } | null;
  deixadoPorGarcom?: { id: string; nome: string } | null;
  deixadoNoAmbienteEm?: string | Date | null;
  tempoReacaoMinutos?: number | null;
  tempoEntregaFinalMinutos?: number | null;
  ambienteRetirada?: { id: string; nome: string } | null;
}

interface LocalInfo {
  tipo: 'MESA' | 'PONTO_ENTREGA';
  mesa?: {
    numero: number;
    ambiente: string;
  };
  pontoEntrega?: {
    nome: string;
    mesaProxima?: number;
    ambientePreparo: string;
  };
}

interface PedidoProntoCardProps {
  pedidoId: string;
  comandaId: string;
  cliente: string;
  local: LocalInfo;
  itens: ItemPedido[];
  tempoEspera: string;
  data: Date;
  onRetirar: (itemId: string) => void;
  onDeixarNoAmbiente: (itemId: string) => void;
  onMarcarEntregue: (itemId: string) => void;
  isDestacado?: boolean;
  entregandoIds?: Set<string>;
  retirandoIds?: Set<string>;
  usuarioAtual?: UsuarioAcaoPedido;
}

function formatarHorario(valor?: string | Date | null): string {
  if (!valor) return '';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatarMinutos(minutos?: number | null): string {
  if (minutos == null || minutos < 0) return '';
  if (minutos === 0) return 'Agora mesmo';
  if (minutos < 60) return `${Math.round(minutos)} min`;
  const horas = Math.floor(minutos / 60);
  const resto = Math.round(minutos % 60);
  return resto > 0 ? `${horas}h ${resto}min` : `${horas}h`;
}

function minutosDesdePronto(prontoEm?: string | Date): number | null {
  if (!prontoEm) return null;
  const data = new Date(prontoEm);
  if (Number.isNaN(data.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - data.getTime()) / 60000));
}

export const PedidoProntoCard = ({
  pedidoId,
  comandaId,
  cliente,
  local,
  itens,
  tempoEspera,
  data,
  onRetirar,
  onDeixarNoAmbiente,
  onMarcarEntregue,
  isDestacado = false,
  entregandoIds = new Set(),
  retirandoIds = new Set(),
  usuarioAtual,
}: PedidoProntoCardProps) => {
  const isMesa = local.tipo === 'MESA';
  const isPontoEntrega = local.tipo === 'PONTO_ENTREGA';
  const statusResumo = itens.some((item) => item.status === PedidoStatus.RETIRADO)
    ? PedidoStatus.RETIRADO
    : itens.some((item) => item.status === PedidoStatus.DEIXADO_NO_AMBIENTE)
    ? PedidoStatus.DEIXADO_NO_AMBIENTE
    : itens.every((item) => item.status === PedidoStatus.ENTREGUE)
    ? PedidoStatus.ENTREGUE
    : PedidoStatus.PRONTO;
  const badgeResumo =
    statusResumo === PedidoStatus.RETIRADO
      ? 'A CAMINHO'
      : statusResumo === PedidoStatus.ENTREGUE
      ? 'ENTREGUE'
      : statusResumo === PedidoStatus.DEIXADO_NO_AMBIENTE
      ? 'DEIXADO NO AMBIENTE'
      : 'PRONTO';
  const badgeResumoClass =
    statusResumo === PedidoStatus.RETIRADO
      ? 'bg-purple-600'
      : statusResumo === PedidoStatus.ENTREGUE
      ? 'bg-blue-600'
      : statusResumo === PedidoStatus.DEIXADO_NO_AMBIENTE
      ? 'bg-orange-600'
      : 'bg-green-600';

  return (
    <Card className={`overflow-hidden border-l-4 ${isDestacado ? 'border-l-blue-500 bg-blue-50' : statusResumo === PedidoStatus.RETIRADO ? 'border-l-purple-500' : statusResumo === PedidoStatus.DEIXADO_NO_AMBIENTE ? 'border-l-orange-500' : statusResumo === PedidoStatus.ENTREGUE ? 'border-l-blue-500' : 'border-l-green-500'}`}>
      <CardHeader className="pb-3">
        {isDestacado && (
          <Badge className="mb-2 bg-blue-500 animate-pulse">
            📍 Local Atualizado!
          </Badge>
        )}
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <CardTitle className="text-lg">
              {isMesa && (
                <>
                  <Table className="w-4 h-4 inline mr-2" />
                  Mesa {local.mesa?.numero}
                </>
              )}
              {isPontoEntrega && (
                <>
                  <MapPin className="w-4 h-4 inline mr-2" />
                  {local.pontoEntrega?.nome}
                </>
              )}
            </CardTitle>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Users className="w-3 h-3" />
              {cliente}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Badge variant="default" className={badgeResumoClass}>
              {badgeResumo}
            </Badge>
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="w-3 h-3" />
              {tempoEspera}
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Informações de Localização */}
        <div className="p-3 bg-muted rounded-lg space-y-2">
          <p className="text-sm font-medium">Local de Entrega:</p>
          {isMesa && local.mesa && (
            <div className="text-sm text-muted-foreground">
              Mesa {local.mesa.numero} - {local.mesa.ambiente}
            </div>
          )}
          {isPontoEntrega && local.pontoEntrega && (
            <div className="space-y-1">
              <div className="text-sm font-medium">{local.pontoEntrega.nome}</div>
              <div className="text-xs text-muted-foreground space-x-2">
                <span>Preparo: {local.pontoEntrega.ambientePreparo}</span>
                {local.pontoEntrega.mesaProxima && (
                  <span>• Próx: Mesa {local.pontoEntrega.mesaProxima}</span>
                )}
              </div>
            </div>
          )}
        </div>

        <Separator />

        {/* Lista de Itens */}
        <div className="space-y-2">
          <p className="text-sm font-medium">Itens do Pedido ({itens.length}):</p>
          <div className="space-y-2">
            {itens.map((item) => {
              const status = item.status || PedidoStatus.PRONTO;
              const horaPronto = formatarHorario(item.prontoEm);
              const horaRetirado = formatarHorario(item.retiradoEm);
              const horaEntregue = formatarHorario(item.entregueEm);
              const minutosPronto = minutosDesdePronto(item.prontoEm);
              const tempoReacao = formatarMinutos(item.tempoReacaoMinutos);
              const tempoEntregaFinal = formatarMinutos(item.tempoEntregaFinalMinutos);
              const podeRetirar = canRetirar(item, usuarioAtual);
              const podeEntregar = canEntregar(item, usuarioAtual);
              const podeDeixarNoAmbiente = canDeixarNoAmbiente(item, usuarioAtual);
              return (
              <div
                key={item.id}
                className="flex flex-col gap-3 p-2 bg-background border rounded"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs">
                        {item.quantidade}x
                      </Badge>
                      <span className="text-sm font-medium">{item.produto.nome}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-0.5 text-xs text-muted-foreground mt-1 ml-10">
                      {horaPronto && <span>Pronto: {horaPronto}</span>}
                      {status === PedidoStatus.PRONTO && minutosPronto !== null && (
                        <span className={minutosPronto > 5 ? 'text-red-500 font-medium' : ''}>
                          {minutosPronto} min aguardando retirada
                        </span>
                      )}
                      {horaRetirado && <span>Retirado: {horaRetirado}</span>}
                      {item.retiradoPorGarcom?.nome && (
                        <span>Retirado por: {item.retiradoPorGarcom.nome}</span>
                      )}
                      {tempoReacao && <span>Tempo de reação: {tempoReacao}</span>}
                      {horaEntregue && <span>Entregue: {horaEntregue}</span>}
                      {item.garcomEntrega?.nome && <span>Entregue por: {item.garcomEntrega.nome}</span>}
                      {tempoEntregaFinal && <span>Tempo final de entrega: {tempoEntregaFinal}</span>}
                    </div>
                    {item.observacao && (
                      <p className="text-xs text-muted-foreground mt-1 ml-10">
                        Obs: {item.observacao}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-xs ${
                      status === PedidoStatus.RETIRADO
                        ? 'border-purple-300 bg-purple-50 text-purple-700'
                        : status === PedidoStatus.ENTREGUE
                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                        : status === PedidoStatus.DEIXADO_NO_AMBIENTE
                        ? 'border-orange-300 bg-orange-50 text-orange-700'
                        : 'border-green-300 bg-green-50 text-green-700'
                    }`}
                  >
                    {String(status).replace(/_/g, ' ')}
                  </Badge>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  {status === PedidoStatus.PRONTO && podeRetirar && (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => onRetirar(item.id)}
                      disabled={retirandoIds.has(item.id)}
                      className="bg-green-600 hover:bg-green-700 disabled:opacity-50"
                    >
                      <ShoppingBag className="w-4 h-4 mr-2" />
                      {retirandoIds.has(item.id) ? 'Retirando...' : 'Retirar da cozinha'}
                    </Button>
                  )}

                  {status === PedidoStatus.RETIRADO && podeEntregar && (
                    <>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => onMarcarEntregue(item.id)}
                        disabled={entregandoIds.has(item.id)}
                        className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
                      >
                        <CheckCircle className="w-4 h-4 mr-2" />
                        {entregandoIds.has(item.id) ? 'Entregando...' : 'Entregar ao cliente'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onDeixarNoAmbiente(item.id)}
                        disabled={!podeDeixarNoAmbiente}
                        className="text-orange-600 hover:text-orange-700 hover:bg-orange-50 border-orange-300"
                      >
                        <PackageX className="w-4 h-4 mr-2" />
                        Cliente não encontrado
                      </Button>
                    </>
                  )}

                  {status === PedidoStatus.RETIRADO && !podeEntregar && (
                    <div className="flex items-center gap-2 text-sm text-purple-700">
                      <Truck className="w-4 h-4" />
                      A caminho com {item.retiradoPorGarcom?.nome ?? 'outro garçom'}
                    </div>
                  )}

                  {status === PedidoStatus.ENTREGUE && (
                    <div className="flex items-center gap-2 text-sm text-blue-700">
                      <CheckCircle className="w-4 h-4" />
                      Finalizado
                    </div>
                  )}

                  {status === PedidoStatus.DEIXADO_NO_AMBIENTE && (
                    <div className="flex items-center gap-2 text-sm text-orange-700">
                      <Truck className="w-4 h-4" />
                      Aguardando retirada pelo cliente
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>

        {/* Footer com informações adicionais */}
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
          <span>Pedido: {pedidoId.slice(0, 8)}...</span>
          <span>Comanda: {comandaId.slice(0, 8)}...</span>
        </div>
      </CardContent>
    </Card>
  );
};
