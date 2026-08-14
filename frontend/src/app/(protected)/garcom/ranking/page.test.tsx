import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import RankingPage from './page';
import {
  getRanking,
  getEstatisticas,
  getMedalhas,
  getProgressoMedalhas,
} from '@/services/rankingService';

let mockFeatures = new Set(['analytics', 'medalhas']);
let mockUser = {
  id: 'func-1',
  cargo: 'ADMIN',
  nome: 'Admin Teste',
} as { id: string; cargo?: string; role?: string; nome: string };

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactNode }) => {
    const role = mockUser.cargo || mockUser.role;
    return role && allowedRoles.includes(role) ? <>{children}</> : null;
  },
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    ANALYTICS: 'analytics',
    MEDALHAS: 'medalhas',
  };

  return {
    __esModule: true,
    Feature,
    usePlanFeatures: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    }),
  };
});

jest.mock('@/components/ranking/PodiumCard', () => ({
  __esModule: true,
  default: ({ periodo }: { periodo: string }) => (
    <div data-testid="podium-card">Pódio de {periodo}</div>
  ),
}));

jest.mock('@/components/ranking/RankingTable', () => ({
  __esModule: true,
  default: () => <div data-testid="ranking-table">Ranking Completo</div>,
}));

jest.mock('@/components/ranking/MedalhasBadge', () => ({
  MedalhasBadge: () => <div data-testid="medalhas-badge" />,
}));

jest.mock('@/components/ranking/ProgressoMedalha', () => ({
  ProgressoMedalhaCard: () => <div data-testid="progresso-medalha" />,
}));

jest.mock('@/services/rankingService', () => ({
  getRanking: jest.fn().mockResolvedValue({
    ranking: [
      {
        funcionarioId: 'func-1',
        funcionarioNome: 'Admin Teste',
        posicao: 1,
        pontos: 120,
        breakdownPontuacao: {
          entregasValidas: 8,
          pontosEntregas: 80,
          entregasDentroSLA: 8,
          pontosSLA: 40,
          entregasRapidas: 0,
          pontosRapidez: 0,
          bonusVolume: 0,
          bonusSLA: 0,
          penalidadeAtraso: 0,
          total: 120,
          explicacao: [],
        },
        totalEntregas: 12,
        tempoMedioReacaoMinutos: 1.2,
        tempoMedioEntregaFinalMinutos: 2.4,
        percentualSLA: 98,
        entregasRapidas: 10,
        tendencia: 'estavel',
      },
      {
        funcionarioId: 'func-2',
        funcionarioNome: 'Outro',
        posicao: 2,
        pontos: 90,
        breakdownPontuacao: {
          entregasValidas: 6,
          pontosEntregas: 60,
          entregasDentroSLA: 6,
          pontosSLA: 30,
          entregasRapidas: 0,
          pontosRapidez: 0,
          bonusVolume: 0,
          bonusSLA: 0,
          penalidadeAtraso: 0,
          total: 90,
          explicacao: [],
        },
        totalEntregas: 9,
        tempoMedioReacaoMinutos: 1.8,
        tempoMedioEntregaFinalMinutos: 3.1,
        percentualSLA: 90,
        entregasRapidas: 5,
        tendencia: 'estavel',
      },
    ],
  }),
  getEstatisticas: jest.fn().mockResolvedValue({
    periodo: 'hoje',
    totalEntregas: 12,
    tempoMedioReacaoMinutos: 1.2,
    tempoMedioEntregaFinalMinutos: 2.4,
    percentualSLA: 98,
    entregasRapidas: 10,
    pontos: 150,
    breakdownPontuacao: {
      entregasValidas: 10,
      pontosEntregas: 100,
      entregasDentroSLA: 10,
      pontosSLA: 50,
      entregasRapidas: 0,
      pontosRapidez: 0,
      bonusVolume: 0,
      bonusSLA: 0,
      penalidadeAtraso: 0,
      total: 150,
      explicacao: [],
    },
    evolucaoDiaria: [
      { data: '2026-07-02', totalEntregas: 12, pontos: 999 },
    ],
  }),
  getMedalhas: jest.fn().mockResolvedValue([
    {
      tipo: 'VELOCISTA',
      nome: 'Velocista',
      descricao: 'Entrega rápida',
      icone: '⚡',
      nivel: 'ouro',
      conquistadaEm: '2026-07-02T10:00:00.000Z',
    },
  ]),
  getProgressoMedalhas: jest.fn().mockResolvedValue({
    medalhasConquistadas: 1,
    totalMedalhas: 2,
    proximasConquistas: [
      {
        medalha: {
          id: 'm-2',
          tipo: 'MARATONISTA',
          nome: 'Maratonista',
          descricao: 'Trabalho constante',
          icone: '🏃',
          nivel: 'prata',
        },
        progresso: 50,
        valorAtual: 5,
        valorNecessario: 10,
        faltam: 5,
      },
    ],
  }),
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
  },
}));

describe('RankingPage', () => {
  beforeEach(() => {
    mockFeatures = new Set(['analytics', 'medalhas']);
    mockUser = { id: 'func-1', cargo: 'ADMIN', nome: 'Admin Teste' };
    jest.clearAllMocks();
  });

  it('bloqueia ranking quando analytics não existe', async () => {
    mockFeatures = new Set();

    render(<RankingPage />);

    expect(await screen.findByText('Ranking indisponível no plano atual')).toBeInTheDocument();
    expect(getRanking).not.toHaveBeenCalled();
    expect(getEstatisticas).not.toHaveBeenCalled();
    expect(getMedalhas).not.toHaveBeenCalled();
    expect(getProgressoMedalhas).not.toHaveBeenCalled();
  });

  it('ADMIN com analytics e medalhas vê ranking geral e medalhas', async () => {
    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
      expect(getEstatisticas).toHaveBeenCalledWith('func-1', 'hoje');
      expect(getMedalhas).toHaveBeenCalledWith('func-1');
      expect(getProgressoMedalhas).toHaveBeenCalledWith('func-1');
    });

    expect(screen.getByTestId('podium-card')).toBeInTheDocument();
    expect(screen.getByTestId('ranking-table')).toBeInTheDocument();
    expect(screen.getByTestId('medalhas-badge')).toBeInTheDocument();
    expect(screen.getByTestId('progresso-medalha')).toBeInTheDocument();
    expect(screen.getByText('Ranking de Garçons')).toBeInTheDocument();
    expect(screen.getByText('Como calculamos a pontuação?')).toBeInTheDocument();
    expect(screen.getByText('10 x 10 = 100')).toBeInTheDocument();
    expect(screen.getByText('10 x 5 = 50')).toBeInTheDocument();
  });

  it('GARCOM com analytics sem medalhas vê só estatísticas próprias e não chama ranking geral', async () => {
    mockUser = { id: 'garcom-1', cargo: 'GARCOM', nome: 'Garçom Teste' };
    mockFeatures = new Set(['analytics']);

    render(<RankingPage />);

    await waitFor(() => {
      expect(getEstatisticas).toHaveBeenCalledWith('garcom-1', 'hoje');
    });

    expect(getRanking).not.toHaveBeenCalled();
    expect(getMedalhas).not.toHaveBeenCalled();
    expect(getProgressoMedalhas).not.toHaveBeenCalled();
    expect(screen.queryByTestId('podium-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ranking-table')).not.toBeInTheDocument();
    expect(screen.queryByText('Pódio do Dia')).not.toBeInTheDocument();
    expect(screen.queryByText('Ranking Completo')).not.toBeInTheDocument();
    expect(screen.getByText('Meu Desempenho')).toBeInTheDocument();
    expect(screen.getByText('Como calculamos a pontuação?')).toBeInTheDocument();
    expect(screen.getByText('150')).toBeInTheDocument();
    expect(screen.queryByText('999')).not.toBeInTheDocument();
    expect(screen.getByText('Medalhas indisponíveis no plano atual')).toBeInTheDocument();
  });

  it('GARCOM com role preenchido e cargo ausente não chama ranking geral', async () => {
    mockUser = { id: 'garcom-1', role: 'GARCOM', nome: 'Garçom Role' };

    render(<RankingPage />);

    await waitFor(() => {
      expect(getEstatisticas).toHaveBeenCalledWith('garcom-1', 'hoje');
    });

    expect(getRanking).not.toHaveBeenCalled();
    expect(screen.queryByText('Pódio de Hoje')).not.toBeInTheDocument();
    expect(screen.queryByText('Ranking Completo')).not.toBeInTheDocument();
    expect(screen.getByText('Meu Desempenho')).toBeInTheDocument();
  });

  it('COZINHEIRO não monta ranking GARCOM nem dispara analytics', () => {
    mockUser = { id: 'coz-1', cargo: 'COZINHEIRO', role: 'COZINHEIRO', nome: 'Cozinheiro Teste' };

    render(<RankingPage />);

    expect(screen.queryByText('Meu Desempenho')).not.toBeInTheDocument();
    expect(screen.queryByText('Ranking de Garçons')).not.toBeInTheDocument();
    expect(getRanking).not.toHaveBeenCalled();
    expect(getEstatisticas).not.toHaveBeenCalled();
    expect(getMedalhas).not.toHaveBeenCalled();
    expect(getProgressoMedalhas).not.toHaveBeenCalled();
  });

  it('GERENTE com analytics vê ranking geral', async () => {
    mockUser = { id: 'gerente-1', cargo: 'GERENTE', nome: 'Gerente Teste' };

    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
    });

    expect(screen.getByText('Pódio de Hoje')).toBeInTheDocument();
    expect(screen.getByText('Ranking Completo')).toBeInTheDocument();
  });

  it('trocar período atualiza ranking, estatísticas e rótulo do pódio', async () => {
    mockUser = { id: 'gerente-1', cargo: 'GERENTE', nome: 'Gerente Teste' };

    render(<RankingPage />);

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('hoje');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));

    await waitFor(() => {
      expect(getRanking).toHaveBeenCalledWith('semana');
      expect(getEstatisticas).toHaveBeenCalledWith('func-1', 'semana');
    });
    expect(screen.getByText('Pódio de Semana')).toBeInTheDocument();
  });
});
