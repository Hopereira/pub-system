import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import CaixaPage from './page';

let mockFeatures = new Set<string>();
let mockUser = { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin Teste' };

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/context/TurnoContext', () => ({
  useTurno: () => ({ temCheckIn: true }),
}));

jest.mock('@/context/CaixaContext', () => ({
  useCaixa: () => ({
    temCaixaAberto: true,
    resumoCaixa: {
      abertura: {
        id: 'caixa-1',
        dataAbertura: '2026-07-02',
        horaAbertura: '09:00:00',
        funcionarioNome: 'Admin Teste',
        funcionario: { nome: 'Admin Teste' },
      },
      totalVendas: 100,
      totalSangrias: 0,
      totalSuprimentos: 100,
      saldoFinal: 100,
      movimentacoes: [],
      sangrias: [],
      resumoPorFormaPagamento: [],
    },
    abrirCaixa: jest.fn(),
    fecharCaixa: jest.fn(),
    registrarSangria: jest.fn(),
  }),
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = { CAIXA_AVANCADO: 'caixa_avancado' };
  return {
    __esModule: true,
    Feature,
    default: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
    }),
  };
});

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    on: jest.fn(),
    disconnect: jest.fn(),
  })),
}));

jest.mock('@/services/comandaService', () => ({
  getComandasAbertas: jest.fn(() => new Promise(() => {})),
}));

jest.mock('@/services/pedidoService', () => ({
  getPedidos: jest.fn(() => new Promise(() => {})),
}));

describe('CaixaPage caixa_avancado', () => {
  beforeEach(() => {
    mockFeatures = new Set<string>();
    mockUser = { id: 'admin-1', cargo: 'ADMIN', nome: 'Admin Teste' };
    jest.clearAllMocks();
  });

  it('mantem cards operacionais e esconde cards avancados sem caixa_avancado', () => {
    render(<CaixaPage />);

    expect(screen.getAllByText('Terminal de Caixa').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Comandas Abertas').length).toBeGreaterThan(0);
    expect(screen.queryByText('Relatórios')).not.toBeInTheDocument();
    expect(screen.queryByText('Gestão de Caixas')).not.toBeInTheDocument();
    expect(screen.queryByText('Histórico')).not.toBeInTheDocument();
  });

  it('mostra cards avancados quando tenant tem caixa_avancado', () => {
    mockFeatures = new Set<string>(['caixa_avancado']);

    render(<CaixaPage />);

    expect(screen.getAllByText('Terminal de Caixa').length).toBeGreaterThan(0);
    expect(screen.getByText('Relatórios')).toBeInTheDocument();
    expect(screen.getByText('Gestão de Caixas')).toBeInTheDocument();
    expect(screen.getByText('Histórico')).toBeInTheDocument();
    expect(screen.queryByText('Em desenvolvimento')).not.toBeInTheDocument();
  });

  it('esconde card Historico para CAIXA mesmo com caixa_avancado', () => {
    mockFeatures = new Set<string>(['caixa_avancado']);
    mockUser = { id: 'caixa-1', cargo: 'CAIXA', nome: 'Caixa Teste' };

    render(<CaixaPage />);

    expect(screen.getAllByText('Terminal de Caixa').length).toBeGreaterThan(0);
    expect(screen.queryByText('Histórico')).not.toBeInTheDocument();
    expect(screen.queryByText('Em desenvolvimento')).not.toBeInTheDocument();
  });
});
