import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { RefreshToken } from './entities/refresh-token.entity';
import { RefreshTokenService } from './refresh-token.service';

describe('RefreshTokenService access-session correlation', () => {
  const funcionarioId = 'funcionario-a';
  const tenantId = 'tenant-a';
  const oldSessionId = 'session-old';
  const newSessionId = 'session-new';
  let oldSession: RefreshToken;

  let repository: jest.Mocked<Repository<RefreshToken>>;
  let jwtService: jest.Mocked<JwtService>;
  let configService: jest.Mocked<ConfigService>;
  let service: RefreshTokenService;

  beforeEach(() => {
    oldSession = Object.assign(new RefreshToken(), {
      id: oldSessionId,
      token: 'refresh-secret',
      funcionario: { id: funcionarioId, email: 'synthetic@example.test', cargo: 'GARCOM' },
      tenantId,
      userAgent: 'synthetic',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    repository = {
      create: jest.fn((entity: any) => ({
        id: newSessionId,
        revoked: false,
        ...entity,
      } as RefreshToken)),
      save: jest.fn(async (entity: any) => entity),
      findOne: jest.fn(),
    } as any;
    jwtService = { sign: jest.fn().mockReturnValue('new-access-token') } as any;
    configService = { get: jest.fn().mockReturnValue('true') } as any;
    service = new RefreshTokenService(repository, jwtService, configService);
  });

  it('uses the persisted session id on refresh-token rotation', async () => {
    repository.findOne.mockResolvedValueOnce(oldSession);

    const result = await service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);

    expect(result).toEqual({
      access_token: 'new-access-token',
      refresh_token: expect.any(String),
      tenant_id: tenantId,
    });
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sub: funcionarioId, tenantId, sid: newSessionId }),
      { expiresIn: '1h' },
    );
    expect(oldSession.revoked).toBe(true);
    expect(oldSession.replacedByToken).toBe(newSessionId);
  });

  it('keeps the current persisted session id when rotation is disabled', async () => {
    configService.get.mockReturnValue('false' as any);
    repository.findOne.mockResolvedValueOnce(oldSession);

    await service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);

    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sid: oldSessionId }),
      { expiresIn: '1h' },
    );
  });

  it('queries the exact active session, user, tenant and unexpired row', async () => {
    repository.findOne.mockResolvedValueOnce({ id: oldSessionId } as RefreshToken);

    await expect(
      service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId),
    ).resolves.toBe(true);

    const where = repository.findOne.mock.calls[0][0]?.where as any;
    expect(where).toEqual(
      expect.objectContaining({
        id: oldSessionId,
        funcionario: { id: funcionarioId },
        tenantId,
        revoked: false,
      }),
    );
    expect(where.expiresAt).toBeInstanceOf(MoreThan(new Date()).constructor);
    expect(where.expiresAt.type).toBe('moreThan');
    expect(where.expiresAt.value).toBeInstanceOf(Date);
  });

  it('matches a persisted super-admin session without tenant scope', async () => {
    repository.findOne.mockResolvedValueOnce({ id: oldSessionId } as RefreshToken);

    await expect(
      service.isActiveAccessSession(oldSessionId, funcionarioId, null),
    ).resolves.toBe(true);

    const where = repository.findOne.mock.calls[0][0]?.where as any;
    expect(where.tenantId).toBeInstanceOf(IsNull().constructor);
    expect(where.tenantId.type).toBe('isNull');
  });

  it.each(['revoked', 'expired', 'missing'])(
    'returns inactive when the %s session has no matching active row',
    async () => {
      repository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId),
      ).resolves.toBe(false);
    },
  );
});
