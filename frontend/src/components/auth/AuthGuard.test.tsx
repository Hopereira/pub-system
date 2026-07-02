import React from 'react';
import { render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AuthGuard } from './AuthGuard';

let mockUser: { cargo?: string; role?: string } | null = { cargo: 'CAIXA' };
let mockIsLoading = false;
let mockPathname = '/caixa';
const pushMock = jest.fn();

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: mockIsLoading,
  }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
  usePathname: () => mockPathname,
}));

describe('AuthGuard rotas CAIXA', () => {
  beforeEach(() => {
    mockUser = { cargo: 'CAIXA' };
    mockIsLoading = false;
    mockPathname = '/caixa';
    pushMock.mockClear();
  });

  it('permite CAIXA acessar /caixa', async () => {
    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });

  it('permite CAIXA acessar /dashboard/suporte', async () => {
    mockPathname = '/dashboard/suporte';

    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });

  it('permite CAIXA acessar /dashboard/perfil', async () => {
    mockPathname = '/dashboard/perfil';

    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });

  it('redireciona CAIXA em rota dashboard nao permitida', async () => {
    mockPathname = '/dashboard/admin/funcionarios';

    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/caixa'));
  });

  it('nao redireciona ADMIN em rota dashboard administrativa', async () => {
    mockUser = { cargo: 'ADMIN' };
    mockPathname = '/dashboard/admin/funcionarios';

    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });

  it('nao redireciona GERENTE em rota dashboard administrativa pelo guard de caixa', async () => {
    mockUser = { cargo: 'GERENTE' };
    mockPathname = '/dashboard/admin/funcionarios';

    render(
      <AuthGuard>
        <div>conteudo protegido</div>
      </AuthGuard>,
    );

    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });
});
