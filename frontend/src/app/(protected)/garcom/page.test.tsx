import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import GarcomPage from './page';

let mockFeatures = new Set<string>(['analytics']);

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'garcom-1', cargo: 'GARCOM', nome: 'Garçom Teste' },
  }),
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
  getPedidos: jest.fn().mockResolvedValue([]),
  getItensDeixadosNoAmbiente: jest.fn().mockResolvedValue([]),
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
});
