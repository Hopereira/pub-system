import { act, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../AuthContext';

const mockRefreshToken = jest.fn();
const mockLogin = jest.fn();
const mockJwtDecode = jest.fn();

jest.mock('@/services/authService', () => ({
  login: (...args: unknown[]) => mockLogin(...args),
  logoutApi: jest.fn(),
  refreshToken: (...args: unknown[]) => mockRefreshToken(...args),
}));
jest.mock('jwt-decode', () => ({ jwtDecode: (...args: unknown[]) => mockJwtDecode(...args) }));
jest.mock('@/lib/logger', () => ({ logger: { log: jest.fn(), debug: jest.fn() } }));

function Probe() {
  const { user, isLoading, login, completeLogin } = useAuth();
  return (
    <>
      <output>{isLoading ? 'loading' : user ? `user:${user.id}` : 'anonymous'}</output>
      <button type="button" onClick={() => completeLogin({ access_token: 'demo-token' })}>complete demo</button>
      <button type="button" onClick={() => login({ email: 'manual@example.test', senha: 'not-real' })}>manual login</button>
    </>
  );
}

describe('AuthProvider session restoration', () => {
  beforeEach(() => {
    sessionStorage.clear();
    jest.clearAllMocks();
  });

  it('keeps a tab without access_token logged out without calling refresh', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(screen.getByText('anonymous')).toBeInTheDocument());
    expect(mockRefreshToken).not.toHaveBeenCalled();
    expect(mockJwtDecode).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('access_token')).toBeNull();
  });

  it('restores only the token already owned by this tab', async () => {
    sessionStorage.setItem('access_token', 'tab-token');
    mockJwtDecode.mockReturnValue({ id: 'tab-user', exp: Math.floor(Date.now() / 1000) + 60 });

    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(screen.getByText('user:tab-user')).toBeInTheDocument());
    expect(mockRefreshToken).not.toHaveBeenCalled();
  });

  it('conclui login demo sincronamente antes da navegação chamadora', async () => {
    mockJwtDecode.mockReturnValue({ id: 'demo-user', cargo: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 60 });
    const changedListener = jest.fn();
    window.addEventListener('authTokenChanged', changedListener);

    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('anonymous')).toBeInTheDocument());

    act(() => {
      screen.getByRole('button', { name: 'complete demo' }).click();
    });

    expect(sessionStorage.getItem('access_token')).toBe('demo-token');
    expect(screen.getByText('user:demo-user')).toBeInTheDocument();
    expect(changedListener).toHaveBeenCalledWith(expect.objectContaining({
      detail: { hasToken: true },
    }));

    window.removeEventListener('authTokenChanged', changedListener);
  });

  it('mantém login manual no mesmo contrato de conclusão de sessão', async () => {
    mockLogin.mockResolvedValueOnce({ access_token: 'manual-token' });
    mockJwtDecode.mockReturnValue({ id: 'manual-user', cargo: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 60 });

    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('anonymous')).toBeInTheDocument());

    await act(async () => {
      screen.getByRole('button', { name: 'manual login' }).click();
    });

    await waitFor(() => expect(screen.getByText('user:manual-user')).toBeInTheDocument());
    expect(mockLogin).toHaveBeenCalledWith('manual@example.test', 'not-real', undefined);
    expect(sessionStorage.getItem('access_token')).toBe('manual-token');
    expect(mockRefreshToken).not.toHaveBeenCalled();
  });
});
