import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import GarcomPage from './page';
import * as pedidoService from '@/services/pedidoService';
import { Pedido, PedidoStatus } from '@/types/pedido';

let mockFeatures = new Set<string>(['analytics']);
let mockUser: any = { id: 'garcom-1', cargo: 'GARCOM', role: 'GARCOM', nome: 'Garçom Teste' };

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactNode }) => (
    allowedRoles.includes(mockUser.cargo) ? <>{children}</> : null
  ),
}));

jest.mock('@/context/TurnoContext', () => ({
  useTurno: () => ({
    temCheckIn: true,
    verificando: false,
  }),
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    ANALYTICS: 'analytics',
  };

  return {
    __esModule: true,
    Feature,
    usePlanFeatures: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    }),
    default: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    }),
  };
});

jest.mock('@/hooks/usePedidosSubscription', () => ({
  usePedidosSubscription: () => ({
    pedidoAtualizado: null,
    novoPedido: null,
    itemStatusAtualizado: null,
    isConnected: true,
  }),
}));

jest.mock('@/components/turno/CardCheckIn', () => ({
  CardCheckIn: () => <div data-testid="card-check-in" />,
}));

jest.mock('@/components/pedidos/PedidoProntoCard', () => ({
  PedidoProntoCard: () => <div data-testid="pedido-pronto-card" />,
}));

jest.mock('@/components/pedidos/DeixarNoAmbienteModal', () => ({
  DeixarNoAmbienteModal: () => <div data-testid="deixar-no-ambiente-modal" />,
}));

jest.mock('@/services/pedidoService', () => ({
  getPedidos: jest.fn(() => new Promise(() => {})),
  getItensDeixadosNoAmbiente: jest.fn(() => new Promise(() => {})),
  retirarItem: jest.fn(),
  marcarComoEntregue: jest.fn(),
  deixarNoAmbiente: jest.fn(),
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

describe('GarcomPage ações rápidas', () => {
  beforeEach(() => {
    mockFeatures = new Set<string>(['analytics']);
    mockUser = { id: 'garcom-1', cargo: 'GARCOM', role: 'GARCOM', nome: 'Garçom Teste' };
    jest.clearAllMocks();
  });

  it('GARCOM com analytics vê card Meu Desempenho apontando para /garcom/ranking', async () => {
    render(<GarcomPage />);

    const link = await screen.findByRole('link', { name: /Meu Desempenho/i });

    expect(link).toHaveAttribute('href', '/garcom/ranking');
    expect(screen.getByText('Ver minha pontuação e medalhas')).toBeInTheDocument();
  });

  it('GARCOM sem analytics não vê card Meu Desempenho', () => {
    mockFeatures = new Set<string>();

    render(<GarcomPage />);

    expect(screen.queryByRole('link', { name: /Meu Desempenho/i })).not.toBeInTheDocument();
  });

  it('COZINHEIRO não monta a superfície GARCOM', () => {
    mockUser = { id: 'coz-1', cargo: 'COZINHEIRO', role: 'COZINHEIRO', nome: 'Cozinheiro Teste' };

    render(<GarcomPage />);

    expect(screen.queryByRole('link', { name: /Novo Pedido/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mapa Visual/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Meu Desempenho/i })).not.toBeInTheDocument();
  });

  it('mostra os três pedidos com entrega mais recente, mesmo com a resposta em ordem crescente', async () => {
    const deliveredPedido = (id: string, mesa: number, entregueEm: string): Pedido => ({
      id,
      status: PedidoStatus.ENTREGUE,
      total: 10,
      data: `2026-12-${String(mesa).padStart(2, '0')}T10:00:00.000Z`,
      motivoCancelamento: null,
      comanda: {
        id: `comanda-${id}`,
        status: 'FECHADA',
        mesa: { id: `mesa-${mesa}`, numero: mesa } as any,
      },
      itens: [{
        id: `item-${id}`,
        quantidade: 1,
        precoUnitario: 10,
        observacao: null,
        status: PedidoStatus.ENTREGUE,
        produto: { id: `produto-${id}`, nome: `Entrega ${mesa}` } as any,
        entregueEm,
        garcomEntregaId: 'garcom-1',
      }],
    });
    const apiResponse = [
      deliveredPedido('order-1', 1, '2026-12-16T10:05:00.000Z'),
      deliveredPedido('order-2', 2, '2026-12-16T10:01:00.000Z'),
      deliveredPedido('order-3', 3, '2026-12-16T10:02:00.000Z'),
      deliveredPedido('order-4', 4, '2026-12-16T10:03:00.000Z'),
      deliveredPedido('order-5', 5, '2026-12-16T10:04:00.000Z'),
    ];
    jest.mocked(pedidoService.getPedidos).mockImplementation(async (filters) =>
      filters?.status === PedidoStatus.ENTREGUE ? apiResponse : [],
    );
    jest.mocked(pedidoService.getItensDeixadosNoAmbiente).mockResolvedValue([]);

    render(<GarcomPage />);

    expect(await screen.findByText('Mesa 1')).toBeInTheDocument();
    expect(screen.getByText('Mesa 5')).toBeInTheDocument();
    expect(screen.getByText('Mesa 4')).toBeInTheDocument();
    expect(screen.queryByText('Mesa 3')).not.toBeInTheDocument();
    expect(screen.queryByText('Mesa 2')).not.toBeInTheDocument();
    expect(screen.getByText('Pedidos Entregues').parentElement?.parentElement).toHaveTextContent('Pedidos Entregues3');
  });

  it('usa o entregueEm persistido pela API ao inserir uma entrega local na lista recente', async () => {
    const now = Date.now();
    const timestamp = (offsetMs: number) => new Date(now + offsetMs).toISOString();
    const pedido = (id: string, mesa: number, status: PedidoStatus, entregueEm?: string): Pedido => ({
      id,
      status,
      total: 10,
      data: timestamp(-120_000 + mesa * 1000),
      motivoCancelamento: null,
      comanda: {
        id: `comanda-${id}`,
        status: 'ABERTA',
        mesa: { id: `mesa-${mesa}`, numero: mesa } as any,
      },
      itens: [{
        id: `item-${id}`,
        quantidade: 1,
        precoUnitario: 10,
        observacao: null,
        status,
        produto: { id: `produto-${id}`, nome: `Pedido ${mesa}` } as any,
        entregueEm,
        garcomEntregaId: status === PedidoStatus.ENTREGUE ? 'garcom-1' : null,
        retiradoPorGarcomId: status === PedidoStatus.RETIRADO ? 'garcom-1' : null,
      }],
    });
    const delivered = [
      pedido('old-1', 1, PedidoStatus.ENTREGUE, timestamp(-3000)),
      pedido('old-2', 2, PedidoStatus.ENTREGUE, timestamp(-2000)),
      pedido('old-3', 3, PedidoStatus.ENTREGUE, timestamp(-1000)),
    ];
    jest.mocked(pedidoService.getPedidos).mockImplementation(async (filters) => {
      if (filters?.status === PedidoStatus.ENTREGUE) return delivered;
      if (filters?.status === PedidoStatus.RETIRADO) return [pedido('pending', 9, PedidoStatus.RETIRADO)];
      return [];
    });
    jest.mocked(pedidoService.getItensDeixadosNoAmbiente).mockResolvedValue([]);
    jest.mocked(pedidoService.marcarComoEntregue).mockResolvedValue({
      id: 'item-pending',
      status: PedidoStatus.ENTREGUE,
      entregueEm: timestamp(-60_000),
      garcomEntregaId: 'garcom-1',
    } as any);

    render(<GarcomPage />);
    const deliveredTitle = await screen.findByText('Pedidos Entregues');
    const deliveredCard = deliveredTitle.closest('[data-slot="card"]');
    expect(deliveredCard).toHaveTextContent('Mesa 3');
    expect(deliveredCard).not.toHaveTextContent('Mesa 9');

    fireEvent.click(screen.getByRole('button', { name: 'Entregar ao cliente' }));

    await waitFor(() => expect(pedidoService.marcarComoEntregue).toHaveBeenCalledWith('item-pending'));
    await waitFor(() => {
      expect(deliveredCard).toHaveTextContent('Mesa 3');
      expect(deliveredCard).not.toHaveTextContent('Mesa 9');
    });
    expect(deliveredCard).toHaveTextContent('Pedidos Entregues3');
  });
});
