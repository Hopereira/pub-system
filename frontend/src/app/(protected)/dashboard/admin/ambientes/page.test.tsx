import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import AmbientesPage from './page';

let mockCargo = 'ADMIN';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u-1', cargo: mockCargo } }),
}));

jest.mock('@/hooks/usePlanFeatures', () => ({
  usePlanFeatures: () => ({
    getLimit: () => -1,
    loading: false,
  }),
}));

jest.mock('@/components/help/HowToUseButton', () => ({
  HowToUseButton: () => <button>Ajuda</button>,
}));

jest.mock('@/components/plan/PlanUsageBanner', () => ({
  PlanUsageBanner: () => <div>Uso do plano</div>,
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn().mockResolvedValue([
    {
      id: 'amb-1',
      nome: 'Salao',
      descricao: '',
      tipo: 'ATENDIMENTO',
      isPontoDeRetirada: false,
      tableCount: 2,
      productCount: 0,
    },
  ]),
  createAmbiente: jest.fn(),
  updateAmbiente: jest.fn(),
  deleteAmbiente: jest.fn(),
  clearAmbientesCache: jest.fn(),
}));

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

describe('AmbientesPage permissões do GERENTE', () => {
  beforeEach(() => {
    mockCargo = 'ADMIN';
    jest.clearAllMocks();
  });

  it('ADMIN vê ações estruturais de ambientes', async () => {
    render(<AmbientesPage />);

    expect(await screen.findByText('Salao')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /adicionar novo ambiente/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /configurar layout/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /editar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /apagar/i })).toBeInTheDocument();
  });

  it('GERENTE lista ambientes sem criar, editar, excluir ou configurar layout', async () => {
    mockCargo = 'GERENTE';

    render(<AmbientesPage />);

    expect(await screen.findByText('Salao')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /adicionar novo ambiente/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /configurar layout/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /apagar/i })).not.toBeInTheDocument();
  });
});
