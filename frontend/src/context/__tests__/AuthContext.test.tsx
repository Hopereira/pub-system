import { render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../AuthContext';

const mockRefreshToken = jest.fn();
const mockJwtDecode = jest.fn();

jest.mock('@/services/authService', () => ({
  login: jest.fn(),
  logoutApi: jest.fn(),
  refreshToken: (...args: unknown[]) => mockRefreshToken(...args),
}));
jest.mock('jwt-decode', () => ({ jwtDecode: (...args: unknown[]) => mockJwtDecode(...args) }));
jest.mock('@/lib/logger', () => ({ logger: { log: jest.fn(), debug: jest.fn() } }));

function Probe() {
  const { user, isLoading } = useAuth();
  return <output>{isLoading ? 'loading' : user ? `user:${user.id}` : 'anonymous'}</output>;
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
});
