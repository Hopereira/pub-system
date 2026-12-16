import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { RefreshToken } from './entities/refresh-token.entity';
import { RefreshTokenService } from './refresh-token.service';
import { SocketSessionRegistry } from './socket-session-registry';

describe('RefreshTokenService access-session correlation', () => {
  const funcionarioId = 'funcionario-a';
  const tenantId = 'tenant-a';
  const oldSessionId = 'session-old';
  const newSessionId = 'session-new';
  let oldSession: RefreshToken;

  let repository: jest.Mocked<Repository<RefreshToken>>;
  let transactionRepository: jest.Mocked<Repository<RefreshToken>>;
  let transactionRepositories: jest.Mocked<Repository<RefreshToken>>[];
  let committedReplacementRows: RefreshToken[];
  let jwtService: jest.Mocked<JwtService>;
  let configService: jest.Mocked<ConfigService>;
  let dataSource: jest.Mocked<DataSource>;
  let socketSessionRegistry: jest.Mocked<SocketSessionRegistry>;
  let service: RefreshTokenService;
  let oldSessionConsumed: boolean;
  let nextSessionNumber: number;
  let forcedUpdateResults: number[];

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
      create: jest.fn((entity: any) => Object.assign(new RefreshToken(), entity)),
      save: jest.fn(async (entity: any) => entity),
      findOne: jest.fn(),
    } as any;
    transactionRepositories = [];
    committedReplacementRows = [];
    oldSessionConsumed = false;
    nextSessionNumber = 0;
    forcedUpdateResults = [];
    jwtService = { sign: jest.fn().mockReturnValue('new-access-token') } as any;
    configService = { get: jest.fn().mockReturnValue('true') } as any;
    dataSource = {
      transaction: jest.fn(async (work: (manager: any) => Promise<any>) => {
        const pendingRows: RefreshToken[] = [];
        const currentRepository = {
          create: jest.fn((entity: any) => Object.assign(new RefreshToken(), {
            id: ++nextSessionNumber === 1 ? newSessionId : `${newSessionId}-${nextSessionNumber}`,
            ...entity,
          })),
          save: jest.fn(async (entity: RefreshToken) => {
            pendingRows.push(entity);
            return entity;
          }),
          update: jest.fn(async () => {
            if (forcedUpdateResults.length > 0) {
              return { affected: forcedUpdateResults.shift() };
            }
            if (oldSessionConsumed) return { affected: 0 };
            oldSessionConsumed = true;
            return { affected: 1 };
          }),
        } as any as jest.Mocked<Repository<RefreshToken>>;
        transactionRepositories.push(currentRepository);
        transactionRepository = currentRepository;
        const manager = { getRepository: jest.fn().mockReturnValue(currentRepository) };

        const result = await work(manager);
        committedReplacementRows.push(...pendingRows);
        return result;
      }),
    } as any;
    socketSessionRegistry = { disconnectSession: jest.fn(), register: jest.fn() } as any;
    service = new RefreshTokenService(
      repository,
      jwtService,
      configService,
      dataSource,
      socketSessionRegistry,
    );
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
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(transactionRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: oldSessionId,
        token: 'refresh-secret',
        revoked: false,
        tenantId,
      }),
      expect.objectContaining({ revoked: true, replacedByToken: newSessionId }),
    );
    const updateCriteria = transactionRepository.update.mock.calls[0][0] as any;
    expect(updateCriteria.expiresAt.type).toBe('moreThan');
    expect(updateCriteria.expiresAt.value).toBeInstanceOf(Date);
    expect(committedReplacementRows).toHaveLength(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
  });

  it('keeps the old refresh session active when signing the replacement fails', async () => {
    repository.findOne.mockResolvedValueOnce(oldSession);
    jwtService.sign.mockImplementationOnce(() => {
      throw new Error('synthetic JWT signing failure');
    });

    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ).rejects.toThrow('synthetic JWT signing failure');

    expect(oldSession.revoked).toBe(false);
    expect(oldSession.replacedByToken).toBeUndefined();
    expect(transactionRepository.save).toHaveBeenCalledTimes(1); // Replacement row; transaction must roll it back.
    expect(committedReplacementRows).toHaveLength(0);
    expect(socketSessionRegistry.disconnectSession).not.toHaveBeenCalled();
  });

  it('does not return a replacement when the old session cannot be atomically revoked', async () => {
    repository.findOne.mockResolvedValueOnce(oldSession);
    forcedUpdateResults.push(0);

    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ).rejects.toThrow('Refresh token expirado, revogado ou já utilizado');

    expect(oldSession.revoked).toBe(false);
    expect(oldSession.replacedByToken).toBeUndefined();
    expect(committedReplacementRows).toHaveLength(0);
    expect(socketSessionRegistry.disconnectSession).not.toHaveBeenCalled();
  });

  it('allows only one of two concurrent rotations and rolls back the losing replacement', async () => {
    let validationCount = 0;
    let releaseBothValidations!: () => void;
    const bothValidationsStarted = new Promise<void>((resolve) => {
      releaseBothValidations = resolve;
    });
    repository.findOne.mockImplementation(async () => {
      const snapshot = Object.assign(new RefreshToken(), oldSession, { revoked: false });
      validationCount += 1;
      if (validationCount === 2) releaseBothValidations();
      await bothValidationsStarted;
      return snapshot;
    });

    const results = await Promise.allSettled([
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(transactionRepositories).toHaveLength(2);
    expect(transactionRepositories.reduce((count, repo) => count + repo.update.mock.calls.length, 0)).toBe(2);
    expect(transactionRepositories.reduce((count, repo) => count + repo.save.mock.calls.length, 0)).toBe(2);
    expect(committedReplacementRows).toHaveLength(1);
    expect(oldSessionConsumed).toBe(true);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledTimes(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
  });

  it('rejects a tenant-bound refresh when the request tenant is absent', async () => {
    repository.findOne.mockResolvedValueOnce(oldSession);

    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1'),
    ).rejects.toThrow('Refresh token não pertence a este estabelecimento');

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects a platform session when the request resolves to a tenant', async () => {
    const platformSession = Object.assign(new RefreshToken(), oldSession, { tenantId: null });
    repository.findOne.mockResolvedValueOnce(platformSession);

    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ).rejects.toThrow('Refresh token não pertence a este estabelecimento');

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rotates a platform session with exact NULL tenant and unexpired-row predicates', async () => {
    const platformSession = Object.assign(new RefreshToken(), oldSession, { tenantId: null });
    repository.findOne.mockResolvedValueOnce(platformSession);

    const result = await service.refreshAccessToken('refresh-secret', '127.0.0.1');

    expect(result.tenant_id).toBeNull();
    const criteria = transactionRepository.update.mock.calls[0][0] as any;
    expect(criteria.tenantId).toBeInstanceOf(IsNull().constructor);
    expect(criteria.tenantId.type).toBe('isNull');
    expect(criteria.expiresAt.type).toBe('moreThan');
    expect(criteria.expiresAt.value).toBeInstanceOf(Date);
  });

  it('keeps the current persisted session id when rotation is disabled', async () => {
    configService.get.mockReturnValue('false' as any);
    repository.findOne.mockResolvedValueOnce(oldSession);

    await service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);

    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sid: oldSessionId }),
      { expiresIn: '1h' },
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(socketSessionRegistry.disconnectSession).not.toHaveBeenCalled();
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

  it('disconnects connected sockets after a persisted session is revoked', async () => {
    await service.revokeToken(oldSession, '127.0.0.1', 'synthetic logout');

    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ revoked: true }));
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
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
