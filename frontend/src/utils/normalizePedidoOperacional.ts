/**
 * Normalizador central de pedido operacional.
 *
 * REGRA: qualquer tela que precise exibir informações de um pedido
 * (garçom, gestão, pedidos-prontos) deve usar estas funções como fonte
 * da verdade — nunca implementar lógica divergente localmente.
 *
 * Campos lidos (em ordem de prioridade):
 *   garcomEntrega → itens[].garcomEntrega.nome | pedido.entreguePor.nome | pedido.criadoPor.nome
 *   garcomCriou   → pedido.criadoPor.nome
 *   tempo         → itens[].tempoEntregaMinutos (máx) | pedido.tempoTotalMinutos | cálculo manual
 */

import { Pedido, ItemPedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';

export type UsuarioAcaoPedido = {
  id?: string | null;
} | null | undefined;

export type ItemAcaoPedido = {
  status?: PedidoStatus | string | null;
  retiradoPorGarcomId?: string | null;
};

// ─── helpers de tempo ────────────────────────────────────────────────────────

export function formatarMinutosLabel(minutos?: number | null): string {
  if (minutos == null || minutos < 0) return 'Não registrado';
  if (minutos === 0) return 'Agora mesmo';
  if (minutos < 60) return `${Math.round(minutos)} min`;
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

export function calcularMinutosDiff(
  from?: string | Date | null,
  to?: string | Date | null,
): number | null {
  if (!from) return null;
  const fim = to ? new Date(to).getTime() : Date.now();
  const diff = Math.round((fim - new Date(from).getTime()) / 60000);
  return diff >= 0 ? diff : null;
}

export function formatarHorario(ts?: string | Date | null): string | null {
  if (!ts) return null;
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getProntoEmLabel(item: ItemPedido): string | null {
  return formatarHorario(item.prontoEm);
}

export function getRetiradoEmLabel(item: ItemPedido): string | null {
  return formatarHorario(item.retiradoEm);
}

export function getRetiradoPorGarcomLabel(item: ItemPedido): string {
  return item.retiradoPorGarcom?.nome ?? 'Não registrado';
}

export function getEntregueEmLabel(item: ItemPedido): string | null {
  return formatarHorario(item.entregueEm);
}

export function getGarcomEntregaItemLabel(item: ItemPedido): string {
  return item.garcomEntrega?.nome ?? 'Não registrado';
}

export function getTempoReacaoItemLabel(item: ItemPedido): string {
  return formatarMinutosLabel(item.tempoReacaoMinutos);
}

export function getTempoEntregaItemLabel(item: ItemPedido): string {
  return formatarMinutosLabel(item.tempoEntregaMinutos);
}

// ─── garcom que entregou ─────────────────────────────────────────────────────

/**
 * Retorna o modo de entrega do pedido:
 * - 'garcom': entregue por garçom (garcomEntrega ou entreguePor preenchido)
 * - 'retirada': cliente retirou diretamente no ambiente
 * - 'desconhecido': sem informação
 */
export function getModoEntrega(pedido: Pedido): 'garcom' | 'retirada' | 'desconhecido' {
  const itemComGarcom = pedido.itens?.find(
    (i: ItemPedido) => i.garcomEntrega?.nome,
  );
  if (itemComGarcom) return 'garcom';
  if ((pedido as any).entreguePor?.nome) return 'garcom';
  const itemRetirado = pedido.itens?.find(
    (i: ItemPedido) => i.ambienteRetirada?.nome,
  );
  if (itemRetirado) return 'retirada';
  return 'desconhecido';
}

/**
 * Retorna o nome do garçom que entregou o pedido.
 * Prioridade: item.garcomEntrega > pedido.entreguePor > pedido.criadoPor
 */
export function getGarcomEntregaLabel(pedido: Pedido): string {
  // 1. campo item-level (mais específico — garçom que clicou em entregar)
  const itemComGarcom = pedido.itens?.find(
    (i: ItemPedido) => i.garcomEntrega?.nome,
  );
  if (itemComGarcom?.garcomEntrega?.nome) {
    return itemComGarcom.garcomEntrega.nome;
  }
  // 2. campo pedido-level (entreguePor)
  if ((pedido as any).entreguePor?.nome) return (pedido as any).entreguePor.nome;
  // 3. fallback: quem criou o pedido (garçom responsável pelo lançamento)
  if (pedido.criadoPor?.nome) return pedido.criadoPor.nome;
  return 'Não registrado';
}

/**
 * Retorna label do local de retirada quando o cliente retirou diretamente.
 */
export function getAmbienteRetiradaLabel(pedido: Pedido): string | null {
  const item = pedido.itens?.find((i: ItemPedido) => i.ambienteRetirada?.nome);
  return item?.ambienteRetirada?.nome ?? null;
}

// ─── garcom que criou ────────────────────────────────────────────────────────

export function getGarcomCriouLabel(pedido: Pedido): string {
  if (pedido.criadoPor?.nome) return pedido.criadoPor.nome;
  return 'Não registrado';
}

// ─── tempo de entrega ────────────────────────────────────────────────────────

/**
 * Retorna o label de tempo de entrega formatado.
 * Prioridade:
 *  1. tempoEntregaMinutos dos itens (campo calculado no backend)
 *  2. pedido.tempoTotalMinutos
 *  3. cálculo manual: entregueEm - prontoEm de algum item
 *  4. cálculo manual: entregueEm - pedido.data
 */
export function getTempoEntregaLabel(pedido: Pedido): string {
  // 1. tempoEntregaMinutos nos itens
  const temposItens = pedido.itens
    ?.filter((i: ItemPedido) => i.tempoEntregaMinutos != null)
    .map((i: ItemPedido) => i.tempoEntregaMinutos ?? 0) ?? [];
  if (temposItens.length > 0) {
    return formatarMinutosLabel(Math.max(...temposItens));
  }

  // 2. pedido.tempoTotalMinutos
  if ((pedido as any).tempoTotalMinutos) {
    return formatarMinutosLabel((pedido as any).tempoTotalMinutos);
  }

  // 3. item com entregueEm - prontoEm
  const itemEntregue = pedido.itens?.find(
    (i: ItemPedido) => i.entregueEm && i.prontoEm,
  );
  if (itemEntregue) {
    const diff = calcularMinutosDiff(itemEntregue.prontoEm, itemEntregue.entregueEm);
    if (diff != null) return formatarMinutosLabel(diff);
  }

  // 4. item com apenas entregueEm — usa data do pedido como início
  const itemComEntregueEm = pedido.itens?.find((i: ItemPedido) => i.entregueEm);
  if (itemComEntregueEm) {
    const diff = calcularMinutosDiff(pedido.data, itemComEntregueEm.entregueEm);
    if (diff != null) return formatarMinutosLabel(diff);
  }

  return 'Não registrado';
}

// ─── mesa / local ────────────────────────────────────────────────────────────

export function getMesaLabel(pedido: Pedido): string {
  if (pedido.comanda?.mesa?.numero) return `Mesa ${pedido.comanda.mesa.numero}`;
  if ((pedido.comanda as any)?.pontoEntrega?.nome) {
    return (pedido.comanda as any).pontoEntrega.nome;
  }
  return 'Balcão';
}

// ─── cliente ─────────────────────────────────────────────────────────────────

export function getClienteLabel(pedido: Pedido): string {
  if (pedido.comanda?.cliente?.nome) return pedido.comanda.cliente.nome;
  return 'Cliente Avulso';
}

// ─── resumo de itens ─────────────────────────────────────────────────────────

export function getItensResumo(pedido: Pedido, max = 3): string {
  if (!pedido.itens?.length) return '';
  const visiveis = pedido.itens.slice(0, max);
  const resumo = visiveis
    .map((i: ItemPedido) => `${i.quantidade}x ${i.produto?.nome || 'Item'}`)
    .join(', ');
  const restantes = pedido.itens.length - max;
  return restantes > 0 ? `${resumo} +${restantes}` : resumo;
}

// ─── horário formatado ────────────────────────────────────────────────────────

export function getHorarioEntregaLabel(pedido: Pedido): string | null {
  // Pega o entregueEm do item mais recente
  const itemEntregue = pedido.itens
    ?.filter((i: ItemPedido) => i.entregueEm)
    .sort(
      (a: ItemPedido, b: ItemPedido) =>
        new Date(b.entregueEm!).getTime() - new Date(a.entregueEm!).getTime(),
    )[0];

  const ts = itemEntregue?.entregueEm ?? (pedido as any).entregueEm;
  if (!ts) return null;
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ─── helpers de classificação (usados no /garcom) ────────────────────────────

export function temItensProntos(pedido: Pedido): boolean {
  return (
    pedido.itens?.some(
      (i: ItemPedido) =>
        i.status === PedidoStatus.PRONTO && !i.retiradoPorGarcomId,
    ) ?? false
  );
}

export function temItensRetiradosPorGarcom(pedido: Pedido, garcomId?: string | null): boolean {
  if (!garcomId) return false;
  return (
    pedido.itens?.some(
      (i: ItemPedido) =>
        i.status === PedidoStatus.RETIRADO && i.retiradoPorGarcomId === garcomId,
    ) ?? false
  );
}

export function temItensEntreguesPorGarcom(pedido: Pedido, garcomId?: string | null): boolean {
  if (!garcomId) return false;
  return (
    pedido.itens?.some(
      (i: ItemPedido) =>
        i.status === PedidoStatus.ENTREGUE && i.garcomEntregaId === garcomId,
    ) ?? false
  );
}

export function temItensEntregues(pedido: Pedido): boolean {
  if (!pedido.itens?.length) return false;
  return pedido.itens.every(
    (i: ItemPedido) =>
      i.status === PedidoStatus.ENTREGUE ||
      i.status === PedidoStatus.CANCELADO ||
      i.status === PedidoStatus.DEIXADO_NO_AMBIENTE,
  );
}

// ─── permissões de ação operacional ─────────────────────────────────────────

export function canRetirar(
  item: ItemAcaoPedido,
  _usuario?: UsuarioAcaoPedido,
): boolean {
  return item.status === PedidoStatus.PRONTO && !item.retiradoPorGarcomId;
}

export function canEntregar(
  item: ItemAcaoPedido,
  usuario?: UsuarioAcaoPedido,
): boolean {
  return Boolean(
    usuario?.id &&
      item.status === PedidoStatus.RETIRADO &&
      item.retiradoPorGarcomId === usuario.id,
  );
}

export function canDeixarNoAmbiente(
  item: ItemAcaoPedido,
  usuario?: UsuarioAcaoPedido,
): boolean {
  return canEntregar(item, usuario);
}

export function getAbaInicialPedidosProntos(
  totalProntos: number,
  totalMinhasEntregas: number,
  totalEntregues = 0,
): 'prontos' | 'caminho' | 'entregues' {
  if (totalProntos > 0) return 'prontos';
  if (totalMinhasEntregas > 0) return 'caminho';
  if (totalEntregues > 0) return 'entregues';
  return 'prontos';
}

// ─── dedup ───────────────────────────────────────────────────────────────────

export function dedupePedidos(pedidos: Pedido[]): Pedido[] {
  return Array.from(new Map(pedidos.map((p) => [p.id, p])).values());
}

export function upsertPedido(lista: Pedido[], pedido: Pedido): Pedido[] {
  const idx = lista.findIndex((p) => p.id === pedido.id);
  if (idx >= 0) {
    const next = [...lista];
    next[idx] = pedido;
    return next;
  }
  return [pedido, ...lista];
}

export function removePedido(lista: Pedido[], pedidoId: string): Pedido[] {
  return lista.filter((p) => p.id !== pedidoId);
}
