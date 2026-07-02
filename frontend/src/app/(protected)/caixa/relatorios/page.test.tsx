import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import CaixaRelatoriosPage from './page';
import caixaService from '@/services/caixaService';

let mockHasCaixaAvancado = false;

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = { CAIXA_AVANCADO: 'caixa_avancado' };

  return {
    __esModule: true,
    Feature,
    default: jest.fn(() => ({
      hasFeature: (feature: string) => feature === Feature.CAIXA_AVANCADO && mockHasCaixaAvancado,
      loading: false,
    })),
    FeatureGate: ({ feature, children }: { feature: string; children: React.ReactNode }) =>
      feature === Feature.CAIXA_AVANCADO && mockHasCaixaAvancado ? (
        <>{children}</>
      ) : (
        <div data-testid="feature-bloqueada">Plano sem caixa avancado</div>
      ),
  };
});

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin' },
  }),
}));

jest.mock('@/services/caixaService', () => ({
  __esModule: true,
  default: {
    getRelatorioVendasPorCaixa: jest.fn().mockResolvedValue({
      periodo: { dataInicio: '2026-07-02', dataFim: '2026-07-02' },
      resumo: {
        totalGeral: 100,
        quantidadeTotal: 1,
        ticketMedio: 100,
        quantidadeCaixas: 1,
        porFormaPagamento: {},
      },
      caixas: [],
    }),
  },
}));

describe('CaixaRelatoriosPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHasCaixaAvancado = false;
  });

  it('tenant sem caixa_avancado nao monta a tela nem chama endpoint financeiro', () => {
    render(<CaixaRelatoriosPage />);

    expect(screen.getByTestId('feature-bloqueada')).toBeInTheDocument();
    expect(caixaService.getRelatorioVendasPorCaixa).not.toHaveBeenCalled();
  });

  it('tenant com caixa_avancado monta a tela e chama o endpoint financeiro', async () => {
    mockHasCaixaAvancado = true;

    render(<CaixaRelatoriosPage />);

    expect(screen.getByText('Relatório de Vendas por Caixa')).toBeInTheDocument();
    await waitFor(() => {
      expect(caixaService.getRelatorioVendasPorCaixa).toHaveBeenCalledWith({
        periodo: 'hoje',
      });
    });
  });
});
