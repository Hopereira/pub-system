import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DashboardPage from './page';

let mockFeatures = new Set<string>(['analytics']);
let mockUser: { id: string; cargo?: string; role?: string; nome: string } | null = {
  id: 'func-1',
  cargo: 'ADMIN',
  nome: 'Admin Teste',
};

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    ANALYTICS: 'analytics',
    CAIXA_AVANCADO: 'caixa_avancado',
    AVALIACOES: 'avaliacoes',
  };

  return {
    __esModule: true,
    Feature,
    default: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    }),
  };
});

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('@/context/SocketContext', () => ({
  useSocket: () => ({
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
  }),
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
  },
}));

jest.mock('@/services/analyticsService', () => ({
  getRelatorioGeral: jest.fn().mockResolvedValue({
    resumo: {
      valorTotal: 150,
      tempoMedioPreparo: 12,
    },
    produtosMaisVendidos: [
      { produtoNome: 'Cerveja', quantidadeVendida: 4 },
    ],
  }),
}));

jest.mock('@/services/caixaService', () => ({
  caixaService: {
    getRelatorioFinanceiro: jest.fn().mockResolvedValue({
      financeiro: {
        totalVendas: 150,
        quantidadeVendas: 2,
        ticketMedio: 75,
        ultimaVendaEm: null,
      },
      porFormaPagamento: [],
      comparativo: null,
      produtosMaisVendidos: [],
    }),
  },
}));

jest.mock('@/services/comandaService', () => ({
  getComandasAbertas: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/services/mesaService', () => ({
  getMesas: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/services/pedidoService', () => ({
  getPedidos: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/services/avaliacaoService', () => ({
  getEstatisticasDoDia: jest.fn().mockResolvedValue({
    mediaSatisfacao: 0,
    totalAvaliacoes: 0,
    taxaSatisfacao: 0,
  }),
}));

jest.mock('@/components/help/HowToUseButton', () => ({
  HowToUseButton: () => <button>Ajuda</button>,
}));

jest.mock('@/components/help/TenantSetupChecklist', () => ({
  TenantSetupChecklist: () => <div data-testid="tenant-setup-checklist" />,
}));

describe('DashboardPage Ranking Card', () => {
  beforeEach(() => {
    mockFeatures = new Set<string>(['analytics']);
    mockUser = { id: 'func-1', cargo: 'ADMIN', nome: 'Admin Teste' };
    mockPush.mockClear();
    mockReplace.mockClear();
    jest.clearAllMocks();
  });

  it('ADMIN com analytics vê o card Ranking de Garçons apontando para /garcom/ranking', async () => {
    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText('Ranking de Garçons')).toBeInTheDocument();
    });

    const link = screen.getByText('Ranking de Garçons').closest('a');
    expect(link).toHaveAttribute('href', '/garcom/ranking');
  });

  it('GERENTE com analytics vê o card Ranking de Garçons', async () => {
    mockUser = { id: 'func-2', cargo: 'GERENTE', nome: 'Gerente Teste' };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText('Ranking de Garçons')).toBeInTheDocument();
    });
  });

  it('ADMIN com role preenchido e cargo ausente vê o card Ranking de Garçons', async () => {
    mockUser = { id: 'func-4', role: 'ADMIN', nome: 'Admin Role' };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText('Ranking de Garçons')).toBeInTheDocument();
    });
  });

  it('GERENTE com role preenchido e cargo ausente vê o card Ranking de Garçons', async () => {
    mockUser = { id: 'func-5', role: 'GERENTE', nome: 'Gerente Role' };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText('Ranking de Garçons')).toBeInTheDocument();
    });
  });

  it('GARCOM não vê card Ranking de Garçons', async () => {
    mockUser = { id: 'func-3', cargo: 'GARCOM', nome: 'Garçom Teste' };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/garcom');
    });

    expect(screen.queryByText('Ranking de Garçons')).not.toBeInTheDocument();
  });

  it('CAIXA não vê card Ranking de Garçons', async () => {
    mockUser = { id: 'func-6', cargo: 'CAIXA', nome: 'Caixa Teste' };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/caixa');
    });

    expect(screen.queryByText('Ranking de Garçons')).not.toBeInTheDocument();
  });

  it('tenant sem analytics não vê card Ranking de Garçons', async () => {
    mockFeatures = new Set();

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.queryByText('Ranking de Garçons')).not.toBeInTheDocument();
    });
  });
});
