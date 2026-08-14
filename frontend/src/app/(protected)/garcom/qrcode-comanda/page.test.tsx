import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import QRCodeComandaPage from './page';
import { getAllComandas } from '@/services/comandaService';

const mockSubscribe = jest.fn();
const mockUnsubscribe = jest.fn();
let mockUser: any = {
  id: 'garcom-1',
  cargo: 'GARCOM',
  role: 'GARCOM',
  nome: 'Garcom Teste',
};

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

jest.mock('@/context/SocketContext', () => ({
  useSocket: () => ({
    subscribe: mockSubscribe,
    unsubscribe: mockUnsubscribe,
  }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

jest.mock('qrcode.react', () => ({
  QRCodeSVG: () => <svg data-testid="qr-code" />,
}));

jest.mock('@/services/comandaService', () => ({
  getAllComandas: jest.fn().mockResolvedValue([]),
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    error: jest.fn(),
  },
}));

describe('QRCodeComandaPage route guard', () => {
  beforeEach(() => {
    mockUser = {
      id: 'garcom-1',
      cargo: 'GARCOM',
      role: 'GARCOM',
      nome: 'Garcom Teste',
    };
    jest.clearAllMocks();
  });

  it('GARCOM monta a tela e inicia services/subscriptions', async () => {
    render(<QRCodeComandaPage />);

    expect(await screen.findByText('Gerar QR Code')).toBeInTheDocument();
    await waitFor(() => expect(getAllComandas).toHaveBeenCalledTimes(1));
    expect(mockSubscribe).toHaveBeenCalledWith('comanda_atualizada', expect.any(Function));
    expect(mockSubscribe).toHaveBeenCalledWith('novo_pedido', expect.any(Function));
  });

  it('ADMIN permanece permitido conforme policy da rota', async () => {
    mockUser = { id: 'admin-1', cargo: 'ADMIN', role: 'ADMIN', nome: 'Admin Teste' };

    render(<QRCodeComandaPage />);

    expect(await screen.findByText('Gerar QR Code')).toBeInTheDocument();
    await waitFor(() => expect(getAllComandas).toHaveBeenCalledTimes(1));
  });

  it('GERENTE permanece negado conforme policy da rota', () => {
    mockUser = { id: 'ger-1', cargo: 'GERENTE', role: 'GERENTE', nome: 'Gerente Teste' };

    render(<QRCodeComandaPage />);

    expect(screen.queryByText('Gerar QR Code')).not.toBeInTheDocument();
    expect(getAllComandas).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
  });

  it('COZINHEIRO não monta conteúdo nem dispara services/subscriptions antes da autorização', () => {
    mockUser = {
      id: 'coz-1',
      cargo: 'COZINHEIRO',
      role: 'COZINHEIRO',
      nome: 'Cozinheiro Teste',
    };

    render(<QRCodeComandaPage />);

    expect(screen.queryByText('Gerar QR Code')).not.toBeInTheDocument();
    expect(screen.queryByTestId('qr-code')).not.toBeInTheDocument();
    expect(getAllComandas).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
  });
});
