import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import RelatoriosPage from './page';
import { caixaService } from '@/services/caixaService';
import { getRelatorioGeral } from '@/services/analyticsService';

let mockFeatures = new Set<string>(['analytics']);
let mockUser: { id: string; cargo?: string; role?: string; nome: string } | null = {
  id: 'admin-1',
  cargo: 'ADMIN',
  nome: 'Admin Teste',
};

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: false,
  }),
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactNode }) =>
    mockUser?.cargo && allowedRoles.includes(mockUser.cargo) ? <>{children}</> : <div>Acesso Negado</div>,
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    ANALYTICS: 'analytics',
    CAIXA_AVANCADO: 'caixa_avancado',
  };

  return {
    __esModule: true,
    Feature,
    default: jest.fn(() => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    })),
    FeatureGate: ({ feature, children }: { feature: string; children: React.ReactNode }) =>
      mockFeatures.has(feature) ? <>{children}</> : <div data-testid="feature-bloqueada" />,
  };
});

jest.mock('@/lib/logger', () => ({
  logger: {
    log: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
  },
}));

jest.mock('@/services/analyticsService', () => ({
  getRelatorioGeral: jest.fn().mockResolvedValue({
    resumo: {
      totalPedidos: 1,
      totalItens: 2,
      valorTotal: 50,
      tempoMedioPreparo: 10,
      tempoMedioEntrega: 12,
    },
    produtosMaisVendidos: [],
    garcons: [],
  }),
}));

jest.mock('@/services/caixaService', () => ({
  caixaService: {
    getRelatorioFinanceiro: jest.fn().mockResolvedValue({
      financeiro: {
        totalVendas: 100,
        quantidadeVendas: 1,
        ticketMedio: 100,
        maiorVenda: 100,
        menorVenda: 100,
        ultimaVendaEm: null,
      },
      porFormaPagamento: [],
      porDia: [],
      produtosMaisVendidos: [],
      comparativo: null,
    }),
    getAuditoriaVendasDashboard: jest.fn().mockResolvedValue({
      caixa: { totalVendas: 100 },
      operacional: { totalPedidosCriados: 100, quantidadePedidosCriados: 1 },
      divergencias: {
        valorDiferencaCaixaVsPedidosCriados: 0,
        temDivergencia: false,
        vendasNoCaixaSemComanda: [],
      },
      diagnostico: [],
    }),
  },
}));

describe('Dashboard RelatoriosPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFeatures = new Set<string>(['analytics']);
    mockUser = { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin Teste' };
  });

  it('tenant sem caixa_avancado nao chama endpoints financeiros avancados', async () => {
    render(<RelatoriosPage />);

    await waitFor(() => {
      expect(getRelatorioGeral).toHaveBeenCalled();
    });
    await screen.findByText('Operacional');

    expect(caixaService.getRelatorioFinanceiro).not.toHaveBeenCalled();
    expect(caixaService.getAuditoriaVendasDashboard).not.toHaveBeenCalled();
    expect(screen.queryByText('Financeiro')).not.toBeInTheDocument();
    expect(screen.getByText('Operacional')).toBeInTheDocument();
  });

  it('tenant com caixa_avancado ve abas financeiras e chama endpoints avancados', async () => {
    mockFeatures = new Set(['analytics', 'caixa_avancado']);

    render(<RelatoriosPage />);

    await waitFor(() => {
      expect(caixaService.getRelatorioFinanceiro).toHaveBeenCalled();
      expect(caixaService.getAuditoriaVendasDashboard).toHaveBeenCalled();
    });
    await screen.findByText('Financeiro');

    expect(screen.getByText('Financeiro')).toBeInTheDocument();
    expect(screen.getByText('Produtos')).toBeInTheDocument();
    expect(screen.getByText('Auditoria')).toBeInTheDocument();
  });

  it('ADMIN com analytics ve CTA Ver ranking completo apontando para /garcom/ranking', async () => {
    render(<RelatoriosPage />);

    const cta = await screen.findByRole('link', { name: 'Ver ranking completo' });

    expect(cta).toHaveAttribute('href', '/garcom/ranking');
  });

  it('GERENTE com analytics acessa relatórios consolidados em leitura', async () => {
    mockUser = { id: 'gerente-1', cargo: 'GERENTE', nome: 'Gerente Teste' };

    render(<RelatoriosPage />);

    expect(await screen.findByText('Operacional')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver ranking completo' })).toHaveAttribute('href', '/garcom/ranking');
    await waitFor(() => expect(getRelatorioGeral).toHaveBeenCalled());
  });

  it('GARCOM nao acessa relatorios completos', async () => {
    mockUser = { id: 'garcom-1', cargo: 'GARCOM', nome: 'Garcom Teste' };

    render(<RelatoriosPage />);

    await screen.findByText('Acesso Negado');
    expect(screen.queryByRole('link', { name: 'Ver ranking completo' })).not.toBeInTheDocument();
  });

  it('CAIXA nao acessa relatorios completos', async () => {
    mockUser = { id: 'caixa-1', cargo: 'CAIXA', nome: 'Caixa Teste' };

    render(<RelatoriosPage />);

    await screen.findByText('Acesso Negado');
    expect(screen.queryByRole('link', { name: 'Ver ranking completo' })).not.toBeInTheDocument();
  });

  it('tenant sem analytics nao ve CTA Ver ranking completo', async () => {
    mockFeatures = new Set<string>();

    render(<RelatoriosPage />);

    await screen.findByTestId('feature-bloqueada');
    expect(screen.queryByRole('link', { name: 'Ver ranking completo' })).not.toBeInTheDocument();
  });
});

