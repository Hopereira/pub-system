import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DashboardPage from './page';
import { getRelatorioGeral } from '@/services/analyticsService';
import { caixaService } from '@/services/caixaService';

let mockCargo = 'ADMIN';
let mockFeatures = new Set<string>(['caixa_avancado', 'analytics']);

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u-1', cargo: mockCargo }, isLoading: false }),
}));

jest.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ subscribe: jest.fn(), unsubscribe: jest.fn() }),
}));

jest.mock('@/hooks/usePlanFeatures', () => ({
  __esModule: true,
  default: () => ({
    hasFeature: (feature: string) => mockFeatures.has(feature),
    loading: false,
  }),
  Feature: {
    ANALYTICS: 'analytics',
    CAIXA_AVANCADO: 'caixa_avancado',
    AVALIACOES: 'avaliacoes',
  },
}));

jest.mock('@/components/help/HowToUseButton', () => ({
  HowToUseButton: () => <button>Ajuda</button>,
}));

jest.mock('@/components/help/TenantSetupChecklist', () => ({
  TenantSetupChecklist: () => <div>Checklist</div>,
}));

jest.mock('@/components/dashboard/BentoGrid', () => ({
  BentoGrid: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  BentoGridItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('@/components/dashboard/MetricCard', () => ({
  MetricCard: ({ title, href }: { title: string; href?: string }) =>
    href ? <a href={href}>{title}</a> : <div>{title}</div>,
  LockedCard: ({ title }: { title: string }) => <div>{title}</div>,
}));

jest.mock('@/components/dashboard/ChartCard', () => ({
  ChartCard: ({ title, children }: { title: string; children: React.ReactNode }) => <div>{title}{children}</div>,
  LockedChartCard: ({ title }: { title: string }) => <div>{title}</div>,
  MiniBarChart: () => <div>chart</div>,
}));

jest.mock('@/services/analyticsService', () => ({
  getRelatorioGeral: jest.fn().mockResolvedValue({
    resumo: { valorTotal: 0, tempoMedioPreparo: 0 },
    produtosMaisVendidos: [],
  }),
}));

jest.mock('@/services/caixaService', () => ({
  caixaService: {
    getRelatorioFinanceiro: jest.fn().mockResolvedValue({
      financeiro: { totalVendas: 0, quantidadeVendas: 0, ticketMedio: 0 },
      produtosMaisVendidos: [],
      porFormaPagamento: [],
    }),
  },
}));

jest.mock('@/services/comandaService', () => ({ getComandasAbertas: jest.fn().mockResolvedValue([]) }));
jest.mock('@/services/mesaService', () => ({ getMesas: jest.fn().mockResolvedValue([]) }));
jest.mock('@/services/pedidoService', () => ({ getPedidos: jest.fn().mockResolvedValue([]) }));
jest.mock('@/services/avaliacaoService', () => ({ getEstatisticasDoDia: jest.fn().mockResolvedValue({ taxaSatisfacao: 0, mediaSatisfacao: 0, totalAvaliacoes: 0 }) }));
jest.mock('@/lib/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), log: jest.fn(), debug: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));

describe('Dashboard relatórios completos', () => {
  beforeEach(() => {
    mockCargo = 'ADMIN';
    mockFeatures = new Set<string>(['caixa_avancado', 'analytics']);
    jest.clearAllMocks();
  });

  it('ADMIN ve o atalho de relatórios completos', () => {
    render(<DashboardPage />);

    expect(screen.getByRole('link', { name: /ver relatórios completos/i })).toHaveAttribute('href', '/dashboard/relatorios');
  });

  it('GERENTE ve o atalho e consulta Analytics quando a feature esta ativa', async () => {
    mockCargo = 'GERENTE';

    render(<DashboardPage />);

    expect(screen.getByRole('link', { name: /ver relatórios completos/i })).toHaveAttribute('href', '/dashboard/relatorios');
    expect(screen.getByText('Vendas e Faturamento')).toBeInTheDocument();
    await waitFor(() => expect(caixaService.getRelatorioFinanceiro).toHaveBeenCalled());
    expect(getRelatorioGeral).toHaveBeenCalled();
  });
});

