import { ItemDeixadoNoAmbiente } from '@/services/pedidoService';
import { Pedido, ItemPedido } from '@/types/pedido';
import { PedidoItemStatusAtualizado } from '@/types/pedido-realtime';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { User } from '@/types/auth';

export function isEventoDoTenant(evento: PedidoItemStatusAtualizado, user: User | null): boolean {
  if (!evento.tenantId || !user?.empresaId) return true;
  return evento.tenantId === user.empresaId;
}

export function aplicarStatusItemPedido(
  pedidos: Pedido[],
  evento: PedidoItemStatusAtualizado,
): Pedido[] {
  let pedidoEncontrado = false;

  const next = pedidos.map((pedido) => {
    if (pedido.id !== evento.pedidoId) return pedido;
    pedidoEncontrado = true;

    let itemEncontrado = false;
    const itens = pedido.itens.map((item) => {
      if (item.id !== evento.itemPedidoId && item.id !== evento.itemId) return item;
      itemEncontrado = true;
      return aplicarStatusNoItem(item, evento);
    });

    return {
      ...pedido,
      status: evento.pedidoStatus ?? pedido.status,
      itens: itemEncontrado ? itens : pedido.itens,
    };
  });

  return pedidoEncontrado ? next : pedidos;
}

export function itemDeixadoFromEvento(
  evento: PedidoItemStatusAtualizado,
): ItemDeixadoNoAmbiente | null {
  if (evento.statusNovo !== PedidoStatus.DEIXADO_NO_AMBIENTE) return null;

  return {
    itemId: evento.itemPedidoId,
    tenantId: evento.tenantId,
    status: evento.statusNovo,
    quantidade: 1,
    motivo: evento.motivo,
    deixadoEm: toIso(evento.timestamps?.deixadoNoAmbienteEm) ?? undefined,
    deixadoPorGarcom: evento.garcom ?? garcomCompat(evento),
    ambienteRetirada: ambienteRetiradaFromEvento(evento),
    produto:
      evento.produto || evento.produtoNome
        ? {
            id: evento.produto?.id ?? evento.itemPedidoId,
            nome: evento.produto?.nome ?? evento.produtoNome ?? 'Item',
            ambiente: evento.produto?.ambiente?.nome,
          }
        : null,
    pedido: {
      id: evento.pedidoId,
      data: new Date().toISOString(),
      status: evento.pedidoStatus ?? evento.statusNovo,
    },
    comanda: evento.comanda
      ? {
          id: evento.comanda.id,
          cliente: evento.comanda.cliente?.id || evento.comanda.cliente?.nome
            ? {
                id: evento.comanda.cliente?.id ?? '',
                nome: evento.comanda.cliente?.nome ?? 'Cliente Avulso',
              }
            : null,
          mesa: evento.comanda.mesa
            ? {
                id: evento.comanda.mesa.id ?? '',
                numero: evento.comanda.mesa.numero ?? 0,
                ambiente: evento.comanda.mesa.ambiente,
              }
            : null,
          pontoEntrega: evento.comanda.pontoEntrega
            ? {
                id: evento.comanda.pontoEntrega.id ?? '',
                nome: evento.comanda.pontoEntrega.nome ?? 'Balcao',
                mesaProxima: evento.comanda.pontoEntrega.mesaProxima,
              }
            : null,
        }
      : null,
  };
}

function aplicarStatusNoItem(
  item: ItemPedido,
  evento: PedidoItemStatusAtualizado,
): ItemPedido {
  // Para RETIRADO: usa garcom do evento (sempre há garcom nesse fluxo)
  const garcomRetirou = evento.garcom ?? garcomCompat(evento);
  // Para ENTREGUE: só usa garcom se o payload trouxer explicitamente (não faz compat)
  // Fluxo cliente-retirou manda garcom: null → garcomEntrega fica null (correto)
  const garcomEntregou = evento.garcom ?? null;
  const timestamps = evento.timestamps ?? {};

  return {
    ...item,
    status: evento.statusNovo,
    retiradoEm: toIso(timestamps.retiradoEm) ?? item.retiradoEm,
    entregueEm: toIso(timestamps.entregueEm) ?? item.entregueEm,
    tempoReacaoMinutos: evento.tempoReacaoMinutos ?? item.tempoReacaoMinutos,
    tempoEntregaFinalMinutos:
      evento.tempoEntregaFinalMinutos ?? item.tempoEntregaFinalMinutos,
    tempoEntregaMinutos: evento.tempoEntregaMinutos ?? item.tempoEntregaMinutos,
    retiradoPorGarcomId:
      evento.statusNovo === PedidoStatus.RETIRADO ? garcomRetirou?.id ?? item.retiradoPorGarcomId : item.retiradoPorGarcomId,
    retiradoPorGarcom:
      evento.statusNovo === PedidoStatus.RETIRADO ? garcomRetirou ?? item.retiradoPorGarcom : item.retiradoPorGarcom,
    garcomEntregaId:
      evento.statusNovo === PedidoStatus.ENTREGUE ? (garcomEntregou?.id ?? null) : item.garcomEntregaId,
    garcomEntrega:
      evento.statusNovo === PedidoStatus.ENTREGUE ? garcomEntregou : item.garcomEntrega,
    ambienteRetirada: ambienteRetiradaFromEvento(evento) ?? item.ambienteRetirada,
  };
}

function garcomCompat(evento: PedidoItemStatusAtualizado) {
  if (!evento.garcomId && !evento.garcomNome) return null;
  return {
    id: evento.garcomId ?? '',
    nome: evento.garcomNome ?? 'Garcom',
  };
}

function ambienteRetiradaFromEvento(evento: PedidoItemStatusAtualizado) {
  if (evento.ambienteRetirada?.id || evento.ambienteRetirada?.nome) {
    return {
      id: evento.ambienteRetirada.id ?? '',
      nome: evento.ambienteRetirada.nome ?? 'N/A',
    };
  }

  if (evento.ambienteId || evento.ambienteNome) {
    return {
      id: evento.ambienteId ?? '',
      nome: evento.ambienteNome ?? 'N/A',
    };
  }

  return null;
}

function toIso(value?: string | Date | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}
