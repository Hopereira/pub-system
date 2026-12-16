import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import SupervisaoPedidos from './SupervisaoPedidos';
import { getPedidos } from '@/services/pedidoService';
import { getAmbientes } from '@/services/ambienteService';
import { Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';

jest.mock('@/services/pedidoService', () => ({
  getPedidos: jest.fn(),
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn(),
}));

jest.mock('@/hooks/usePedidosSubscription', () => ({
  usePedidosSubscription: () => ({
    novoPedido: null,
    pedidoAtualizado: null,
    isConnected: true,
  }),
}));

const pedido = (id: string, pontoEntrega?: { id: string; nome: string }): Pedido => ({
  id,
  status: PedidoStatus.FEITO,
  total: 12,
  data: '2026-12-16T12:00:00.000Z',
  motivoCancelamento: null,
  comanda: {
    id: `comanda-${id}`,
    status: 'ABERTA',
    mesa: null,
    pontoEntrega: pontoEntrega ?? null,
  },
  itens: [{
    id: `item-${id}`,
    quantidade: 1,
    precoUnitario: 12,
    status: PedidoStatus.FEITO,
    produto: null,
  } as any],
});

describe('SupervisaoPedidos localidade da comanda', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAmbientes).mockResolvedValue([]);
    jest.mocked(getPedidos).mockResolvedValue([
      pedido('pedido-palco', { id: 'ponto-palco', nome: 'Palco' }),
      pedido('pedido-balcao'),
    ]);
  });

  it('mostra o nome do ponto de entrega e mantém Balcão como fallback', async () => {
    render(<SupervisaoPedidos />);

    const palcoCard = (await screen.findByText('Pedido #pedido-p')).closest('[data-slot="card"]');
    const balcaoCard = screen.getByText('Pedido #pedido-b').closest('[data-slot="card"]');

    expect(palcoCard).toHaveTextContent('Palco');
    expect(palcoCard).not.toHaveTextContent('Balcão');
    expect(balcaoCard).toHaveTextContent('Balcão');
  });
});
