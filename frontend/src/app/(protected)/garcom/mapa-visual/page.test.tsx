import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import MapaVisualGarcomPage from './page';
import { getAmbientes } from '@/services/ambienteService';

let mockUser: any = {
  id: 'garcom-1',
  cargo: 'GARCOM',
  role: 'GARCOM',
  nome: 'Garcom Teste',
  ambienteId: 'amb-1',
};

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: false,
  }),
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactNode }) => {
    const role = mockUser.cargo || mockUser.role;
    return role && allowedRoles.includes(role) ? <>{children}</> : null;
  },
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

jest.mock('@/components/mapa/MapaVisual', () => ({
  MapaVisual: () => <div data-testid="mapa-visual" />,
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn().mockResolvedValue([{ id: 'amb-1', nome: 'Salao', tipo: 'ATENDIMENTO' }]),
}));

jest.mock('@/services/comandaService', () => ({
  getComandasByPontoEntrega: jest.fn(),
}));

describe('MapaVisualGarcomPage route guard', () => {
  beforeEach(() => {
    mockUser = {
      id: 'garcom-1',
      cargo: 'GARCOM',
      role: 'GARCOM',
      nome: 'Garcom Teste',
      ambienteId: 'amb-1',
    };
    jest.clearAllMocks();
  });

  it('GARCOM monta o mapa visual', async () => {
    render(<MapaVisualGarcomPage />);

    expect(await screen.findByText('Mapa Visual')).toBeInTheDocument();
    expect(screen.getByTestId('mapa-visual')).toBeInTheDocument();
  });

  it('COZINHEIRO não monta conteúdo nem dispara getAmbientes antes da autorização', () => {
    mockUser = {
      id: 'coz-1',
      cargo: 'COZINHEIRO',
      role: 'COZINHEIRO',
      nome: 'Cozinheiro Teste',
    };

    render(<MapaVisualGarcomPage />);

    expect(screen.queryByText('Mapa Visual')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mapa-visual')).not.toBeInTheDocument();
    expect(getAmbientes).not.toHaveBeenCalled();
  });
});
