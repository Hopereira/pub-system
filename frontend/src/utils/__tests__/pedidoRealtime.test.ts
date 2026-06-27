import {
  aplicarStatusItemPedido,
  isEventoDoTenant,
  itemDeixadoFromEvento,
} from '../pedidoRealtime';
import { Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { PedidoItemStatusAtualizado } from '@/types/pedido-realtime';
import { User } from '@/types/auth';

const user = {
  id: 'user-1',
  email: 'garcom@test.local',
  nome: 'Garcom',
  cargo: 'GARCOM',
  role: 'GARCOM',
  empresaId: 'tenant-a',
} as User;

const pedido = {
  id: 'pedido-1',
  status: PedidoStatus.PRONTO,
  total: 10,
  data: '2026-06-27T12:00:00.000Z',
  motivoCancelamento: null,
  itens: [
    {
      id: 'item-1',
      quantidade: 1,
      precoUnitario: 10,
      observacao: null,
      status: PedidoStatus.PRONTO,
      produto: { id: 'produto-1', nome: 'Burger' },
    },
  ],
} as Pedido;

describe('pedidoRealtime', () => {
  it('ignora evento de outro tenant', () => {
    expect(isEventoDoTenant(makeEvento({ tenantId: 'tenant-b' }), user)).toBe(false);
    expect(isEventoDoTenant(makeEvento({ tenantId: 'tenant-a' }), user)).toBe(true);
  });

  it('aplica status incremental no item sem refetch', () => {
    const evento = makeEvento({
      statusNovo: PedidoStatus.RETIRADO,
      timestamps: { retiradoEm: '2026-06-27T12:05:00.000Z' },
      garcom: { id: 'garcom-1', nome: 'Heber' },
      tempoReacaoMinutos: 5,
    });

    const [atualizado] = aplicarStatusItemPedido([pedido], evento);
    const item = atualizado.itens[0];

    expect(item.status).toBe(PedidoStatus.RETIRADO);
    expect(item.retiradoEm).toBe('2026-06-27T12:05:00.000Z');
    expect(item.retiradoPorGarcom?.nome).toBe('Heber');
    expect(item.tempoReacaoMinutos).toBe(5);
  });

  it('monta item deixado no ambiente a partir do evento incremental', () => {
    const itemDeixado = itemDeixadoFromEvento(
      makeEvento({
        statusNovo: PedidoStatus.DEIXADO_NO_AMBIENTE,
        timestamps: { deixadoNoAmbienteEm: '2026-06-27T12:10:00.000Z' },
        motivo: 'Cliente nao encontrado',
        ambienteRetirada: { id: 'amb-1', nome: 'Balcao' },
        comanda: {
          id: 'comanda-1',
          cliente: { id: 'cliente-1', nome: 'Heber' },
          mesa: { id: 'mesa-1', numero: 7 },
        },
      }),
    );

    expect(itemDeixado?.itemId).toBe('item-1');
    expect(itemDeixado?.tenantId).toBe('tenant-a');
    expect(itemDeixado?.ambienteRetirada?.nome).toBe('Balcao');
    expect(itemDeixado?.comanda?.cliente?.nome).toBe('Heber');
  });
});

function makeEvento(
  overrides: Partial<PedidoItemStatusAtualizado> = {},
): PedidoItemStatusAtualizado {
  return {
    tenantId: 'tenant-a',
    pedidoId: 'pedido-1',
    itemPedidoId: 'item-1',
    statusAnterior: PedidoStatus.PRONTO,
    statusNovo: PedidoStatus.ENTREGUE,
    ...overrides,
  };
}
