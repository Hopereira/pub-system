import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RefreshTokenService } from '../refresh-token.service';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy active access session', () => {
  let strategy: JwtStrategy;
  let refreshTokenService: jest.Mocked<Pick<RefreshTokenService, 'isActiveAccessSession'>>;

  beforeEach(() => {
    refreshTokenService = {
      isActiveAccessSession: jest.fn().mockResolvedValue(true),
    };
    strategy = new JwtStrategy(
      { getOrThrow: jest.fn().mockReturnValue('synthetic-jwt-secret') } as unknown as ConfigService,
      refreshTokenService as unknown as RefreshTokenService,
    );
  });

  it('accepts an active tenant session only with the exact subject, sid and tenant', async () => {
    const payload = {
      sub: 'employee-a',
      sid: 'session-a',
      tenantId: 'tenant-a',
      cargo: 'ADMIN',
      email: 'synthetic@example.test',
    };

    await expect(strategy.validate(payload)).resolves.toEqual(expect.objectContaining({
      id: 'employee-a',
      sub: 'employee-a',
      sid: 'session-a',
      tenantId: 'tenant-a',
    }));
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      'session-a',
      'employee-a',
      'tenant-a',
    );
  });

  it('rejects a revoked or cross-tenant session', async () => {
    refreshTokenService.isActiveAccessSession.mockResolvedValueOnce(false);

    await expect(strategy.validate({
      sub: 'employee-a',
      sid: 'session-a',
      tenantId: 'tenant-b',
      cargo: 'ADMIN',
    })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects legacy access tokens without a session id', async () => {
    await expect(strategy.validate({
      sub: 'employee-a',
      tenantId: 'tenant-a',
      cargo: 'ADMIN',
    })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();
  });

  it('preserves explicit NULL tenant scope for SUPER_ADMIN sessions', async () => {
    await expect(strategy.validate({
      sub: 'platform-admin',
      sid: 'platform-session',
      tenantId: null,
      cargo: 'SUPER_ADMIN',
    })).resolves.toEqual(expect.objectContaining({ tenantId: null }));
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      'platform-session',
      'platform-admin',
      null,
    );
  });
});
