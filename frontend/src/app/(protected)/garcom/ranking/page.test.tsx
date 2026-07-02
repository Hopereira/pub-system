import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import RankingPage from './page';
import { getRanking, getEstatisticas, getMedalhas, getProgressoMedalhas } from '@/services/rankingService';

let mockFeatures = new Set<string>(['analytics', 'medalhas']);

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'garcom-1', nome: 'Garçom Teste' } }),
}));

jest.mock('@/hooks/usePlanFeatures', () => ({
  Feature: {
    ANALYTICS: 'analytics',
    MEDALHAS: 'medalhas',
  },
  usePlanFeatures: () => ({
    hasFeature: (feature: string) => mockFeatures.has(feature),
    loading: false,
  }),
}));

jest.mock('@/services/rankingService', () => ({
  getRanking: jest.fn(),
  getEstatisticas: jest.fn(),
  getMedalhas: jest.fn(),
  getProgressoMedalhas: jest.fn(),
}));

jest.mock('@/components/ranking/PodiumCard', () => ({
  __esModule: true,
  default: () => <div data-testid="podium" />,
}));

jest.mock('@/components/ranking/RankingTable', () => ({
  __esModule: true,
  default: () => <div data-testid="ranking-table" />,
}));

jest.mock('@/components/ranking/MedalhasBadge', () => ({
  MedalhasBadge: () => <div data-testid="medalhas-badge" />,
}));

jest.mock('@/components/ranking/ProgressoMedalha', () => ({
  ProgressoMedalhaCard: () => <div data-testid="progresso-medalha" />,
}));

jest.mock('sonner', () => ({
  toast: { error: jest.fn() },
}));

const rankingResponse = {
  periodo: 'hoje' as const,
  dataInicio: '2026-07-02',
  dataFim: '2026-07-02',
  ranking: [
    {
      posicao: 1,
      funcionarioId: 'garcom-1',
      funcionarioNome: 'Garçom Teste',
      pontos: 100,
      totalEntregas: 10,
      tempoMedioReacaoMinutos: 1,
      tempoMedioEntregaFinalMinutos: 5,
      percentualSLA: 95,
      entregasRapidas: 8,
      tendencia: 'estavel' as const,
    },
  ],
};

const estatisticasResponse = {
  periodo: 'hoje' as const,
  totalEntregas: 10,
  tempoMedioReacaoMinutos: 1,
  tempoMedioEntregaFinalMinutos: 5,
  percentualSLA: 95,
  entregasRapidas: 8,
  evolucaoDiaria: [],
};

const progressoResponse = {
  medalhasConquistadas: 1,
  totalMedalhas: 2,
  proximasConquistas: [{ tipo: 'MVP' }],
};

describe('RankingPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFeatures = new Set<string>(['analytics', 'medalhas']);
    (getRanking as jest.Mock).mockResolvedValue(rankingResponse);
    (getEstatisticas as jest.Mock).mockResolvedValue(estatisticasResponse);
    (getMedalhas as jest.Mock).mockResolvedValue([
      {
        tipo: 'MVP',
        nome: 'MVP',
        descricao: 'Melhor garçom',
        icone: '🏆',
        nivel: 'ouro',
        conquistadaEm: '2026-07-02',
      },
    ]);
    (getProgressoMedalhas as jest.Mock).mockResolvedValue(progressoResponse);
  });

  it('com analytics e medalhas carrega ranking e medalhas', async () => {
    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
      expect(getEstatisticas).toHaveBeenCalledWith('garcom-1', 'hoje');
      expect(getMedalhas).toHaveBeenCalledWith('garcom-1');
      expect(getProgressoMedalhas).toHaveBeenCalledWith('garcom-1');
    });

    expect(await screen.findByText('Suas Medalhas')).toBeInTheDocument();
    expect(screen.getByTestId('ranking-table')).toBeInTheDocument();
  });

  it('com analytics sem medalhas carrega ranking e nao chama endpoints de medalhas', async () => {
    mockFeatures = new Set<string>(['analytics']);

    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
      expect(getEstatisticas).toHaveBeenCalledWith('garcom-1', 'hoje');
    });

    expect(getMedalhas).not.toHaveBeenCalled();
    expect(getProgressoMedalhas).not.toHaveBeenCalled();
    expect(screen.getByText('Medalhas indisponíveis no plano atual')).toBeInTheDocument();
    expect(screen.getByTestId('ranking-table')).toBeInTheDocument();
  });

  it('sem analytics bloqueia ranking e nao chama endpoints', async () => {
    mockFeatures = new Set<string>();

    render(<RankingPage />);

    expect(await screen.findByText('Ranking indisponível no plano atual')).toBeInTheDocument();
    expect(getRanking).not.toHaveBeenCalled();
    expect(getEstatisticas).not.toHaveBeenCalled();
    expect(getMedalhas).not.toHaveBeenCalled();
    expect(getProgressoMedalhas).not.toHaveBeenCalled();
  });

  it('403 de medalhas nao quebra ranking', async () => {
    (getMedalhas as jest.Mock).mockRejectedValue({ response: { status: 403 } });

    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
      expect(getEstatisticas).toHaveBeenCalledWith('garcom-1', 'hoje');
      expect(getMedalhas).toHaveBeenCalledWith('garcom-1');
    });

    expect(screen.getByTestId('ranking-table')).toBeInTheDocument();
    expect(screen.queryByText('Erro ao carregar ranking')).not.toBeInTheDocument();
  });
});
