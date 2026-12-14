import { ItemPedido, Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { filtrarPedidoPorAmbiente } from './pedidoEnvironment';

const item = (id: string, ambienteId: string): ItemPedido => ({
  id,
  status: PedidoStatus.FEITO,
  produto: { ambiente: { id: ambienteId } },
} as unknown as ItemPedido);

describe('filtrarPedidoPorAmbiente', () => {
  it('mantém somente os itens do ambiente da página em um payload misto', () => {
    const itemCozinha = item('item-cozinha', 'cozinha');
    const pedido = {
      id: 'pedido-1',
      itens: [item('item-bar', 'bar'), itemCozinha],
      tenantId: 'tenant-a',
    } as unknown as Pedido & { tenantId: string };

    const filtered = filtrarPedidoPorAmbiente(pedido, 'cozinha');

    expect(filtered.itens).toEqual([itemCozinha]);
    expect(filtered).toMatchObject({ id: 'pedido-1', tenantId: 'tenant-a' });
    expect(pedido.itens).toHaveLength(2);
  });

  it('preserva status dos itens do ambiente selecionado', () => {
    const pronto = { ...item('item-pronto', 'bar'), status: PedidoStatus.PRONTO };
    const pedido = { id: 'pedido-2', itens: [pronto] } as unknown as Pedido;

    expect(filtrarPedidoPorAmbiente(pedido, 'bar').itens[0].status).toBe(PedidoStatus.PRONTO);
  });
});
