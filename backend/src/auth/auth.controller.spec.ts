import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RefreshTokenService } from './refresh-token.service';

describe('AuthController employee session scope', () => {
  const authService = {
    logoutAll: jest.fn().mockResolvedValue(undefined),
  } as unknown as AuthService;
  const refreshTokenService = {
    getUserActiveSessions: jest.fn().mockResolvedValue([]),
  } as unknown as RefreshTokenService;
  const controller = new AuthController(authService, refreshTokenService);

  beforeEach(() => jest.clearAllMocks());

  it('lists sessions for the JWT subject, not a display id', async () => {
    const validatedUser = { id: 'display-id', sub: 'employee-a', tenantId: 'tenant-a' };

    await expect(controller.getSessions(validatedUser)).resolves.toEqual([]);

    expect(refreshTokenService.getUserActiveSessions).toHaveBeenCalledWith('employee-a', 'tenant-a');
  });

  it('logs out sessions for the JWT subject, not a display id', async () => {
    const validatedUser = { id: 'display-id', sub: 'employee-a', tenantId: 'tenant-a' };

    await controller.logoutAll(validatedUser, '127.0.0.1');

    expect(authService.logoutAll).toHaveBeenCalledWith('employee-a', 'tenant-a', '127.0.0.1');
  });
});
