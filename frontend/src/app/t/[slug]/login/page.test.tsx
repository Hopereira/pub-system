import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TenantLoginPage from './page';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockCompleteLogin = jest.fn();
const mockAuthLogin = jest.fn();

jest.mock('next/navigation', () => ({
  useParams: () => ({ slug: 'pub-demo' }),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    login: mockAuthLogin,
    completeLogin: mockCompleteLogin,
  }),
}));

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/lib/errors', () => ({
  getFriendlyErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

function tokenWithPayload(payload: Record<string, unknown>) {
  return [
    'header',
    btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''),
    'signature',
  ].join('.');
}

describe('TenantLoginPage demo login', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'tenant-demo',
          slug: 'pub-demo',
          nome: 'Pub Demo',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: tokenWithPayload({ cargo: 'ADMIN' }),
          user: { cargo: 'ADMIN' },
        }),
      });
  });

  it('conclui a sessão demo antes de navegar para o dashboard', async () => {
    render(<TenantLoginPage />);

    await screen.findByText('Ambiente de demonstração');
    fireEvent.click(screen.getByRole('button', { name: /entrar na demonstração/i }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
    expect(mockCompleteLogin).toHaveBeenCalledTimes(1);
    expect(mockCompleteLogin).toHaveBeenCalledWith(expect.objectContaining({
      access_token: expect.any(String),
      user: { cargo: 'ADMIN' },
    }));
    expect(mockCompleteLogin.mock.invocationCallOrder[0]).toBeLessThan(mockReplace.mock.invocationCallOrder[0]);
    expect(localStorage.getItem('tenant_slug')).toBe('pub-demo');
    expect(localStorage.getItem('tenant_id')).toBe('tenant-demo');
  });
});
