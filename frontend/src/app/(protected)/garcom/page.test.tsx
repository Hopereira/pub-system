import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import GarcomPage from './page';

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
});
