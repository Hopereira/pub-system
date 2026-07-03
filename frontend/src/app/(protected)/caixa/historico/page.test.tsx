import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import CaixaHistoricoPage from './page';
import caixaService from '@/services/caixaService';

let mockHasCaixaAvancado = true;
let mockUser = { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin Teste' };

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = { CAIXA_AVANCADO: 'caixa_avancado' };

  return {
    __esModule: true,
    Feature,
    FeatureGate: ({ feature, children }: { feature: string; children: React.ReactNode }) =>
      feature === Feature.CAIXA_AVANCADO && mockHasCaixaAvancado ? (
        <>{children}</>
      ) : (
        <div data-testid="feature-bloqueada">Plano sem caixa avancado</div>
      ),
  };
});

jest.mock('@/services/caixaService', () => ({
  __esModule: true,
  default: {
    getHistoricoFechamentos: jest.fn(),
  },
}));

const fechamentoBase = {
  id: 'fechamento-1',
  aberturaCaixaId: 'abertura-1',
  aberturaCaixa: {
    id: 'abertura-1',
    turnoFuncionarioId: 'turno-1',
    funcionarioId: 'func-1',
    funcionarioNome: 'Maria Caixa',
    funcionario: { id: 'func-1', nome: 'Maria Caixa', cargo: 'CAIXA' },
    dataAbertura: '2026-07-02',
    horaAbertura: '09:00:00',
    valorInicial: 100,
    status: 'FECHADO',
  },
  turnoFuncionarioId: 'turno-1',
  funcionarioId: 'func-1',
  funcionarioNome: 'Maria Caixa',
  funcionario: { id: 'func-1', nome: 'Maria Caixa', cargo: 'CAIXA' },
  dataFechamento: '2026-07-02',
  horaFechamento: '18:30:00',
  valorEsperadoDinheiro: 200,
  valorEsperadoPix: 300,
  valorEsperadoDebito: 150,
  valorEsperadoCredito: 50,
  valorEsperadoValeRefeicao: 0,
  valorEsperadoValeAlimentacao: 0,
  valorEsperadoTotal: 700,
  valorInformadoDinheiro: 200,
  valorInformadoPix: 300,
  valorInformadoDebito: 150,
  valorInformadoCredito: 50,
  valorInformadoValeRefeicao: 0,
  valorInformadoValeAlimentacao: 0,
  valorInformadoTotal: 700,
  diferencaDinheiro: 0,
  diferencaPix: 0,
  diferencaDebito: 0,
  diferencaCredito: 0,
  diferencaValeRefeicao: 0,
  diferencaValeAlimentacao: 0,
  diferencaTotal: 0,
  totalSangrias: 80,
  quantidadeSangrias: 1,
  quantidadeVendas: 4,
  quantidadeComandasFechadas: 4,
  ticketMedio: 175,
  status: 'FECHADO',
};

describe('CaixaHistoricoPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    mockHasCaixaAvancado = true;
    mockUser = { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin Teste' };
  });

  it('com caixa_avancado chama caixaService.getHistoricoFechamentos e renderiza dados reais', async () => {
    jest.mocked(caixaService.getHistoricoFechamentos).mockResolvedValue([fechamentoBase as any]);

    render(<CaixaHistoricoPage />);

    expect(screen.getByText('Carregando histórico...')).toBeInTheDocument();

    await waitFor(() => {
      expect(caixaService.getHistoricoFechamentos).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Histórico de Caixas')).toBeInTheDocument();
    expect(await screen.findByText('Maria Caixa')).toBeInTheDocument();
    expect(screen.getByText('02/07/2026 09:00')).toBeInTheDocument();
    expect(screen.getByText('02/07/2026 18:30')).toBeInTheDocument();
    expect(screen.getByText('R$ 100,00')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 700,00').length).toBeGreaterThan(0);
    expect(screen.getByText('R$ 80,00')).toBeInTheDocument();
    expect(screen.getByText('FECHADO')).toBeInTheDocument();
  });

  it('GERENTE com caixa_avancado chama caixaService.getHistoricoFechamentos', async () => {
    mockUser = { id: 'gerente-1', cargo: 'GERENTE', nome: 'Gerente Teste' };
    jest.mocked(caixaService.getHistoricoFechamentos).mockResolvedValue([]);

    render(<CaixaHistoricoPage />);

    await waitFor(() => {
      expect(caixaService.getHistoricoFechamentos).toHaveBeenCalledTimes(1);
    });
  });

  it('mostra empty state quando API retorna lista vazia', async () => {
    jest.mocked(caixaService.getHistoricoFechamentos).mockResolvedValue([]);

    render(<CaixaHistoricoPage />);

    expect(await screen.findByText('Nenhum caixa fechado encontrado.')).toBeInTheDocument();
  });

  it('mostra erro amigavel quando API falha', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(caixaService.getHistoricoFechamentos).mockRejectedValue(new Error('Falha'));

    render(<CaixaHistoricoPage />);

    expect(await screen.findByText('Não foi possível carregar o histórico de caixas.')).toBeInTheDocument();
  });

  it('sem caixa_avancado nao mostra dados financeiros nem chama endpoint', () => {
    mockHasCaixaAvancado = false;

    render(<CaixaHistoricoPage />);

    expect(screen.getByTestId('feature-bloqueada')).toBeInTheDocument();
    expect(screen.queryByText('R$ 700,00')).not.toBeInTheDocument();
    expect(caixaService.getHistoricoFechamentos).not.toHaveBeenCalled();
  });

  it('CAIXA com caixa_avancado nao chama endpoint e ve mensagem de acesso restrito', () => {
    mockUser = { id: 'caixa-1', cargo: 'CAIXA', nome: 'Caixa Teste' };

    render(<CaixaHistoricoPage />);

    expect(
      screen.getByText('Histórico de caixas disponível apenas para administradores e gerentes.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('R$ 700,00')).not.toBeInTheDocument();
    expect(caixaService.getHistoricoFechamentos).not.toHaveBeenCalled();
  });

  it('nao exibe zeros falsos para campo que backend nao retorna', async () => {
    jest.mocked(caixaService.getHistoricoFechamentos).mockResolvedValue([
      {
        ...fechamentoBase,
        totalSangrias: undefined,
        diferencaTotal: undefined,
      } as any,
    ]);

    render(<CaixaHistoricoPage />);

    await screen.findByText('Maria Caixa');
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
    expect(screen.queryByText('R$ 0,00')).not.toBeInTheDocument();
  });
});
