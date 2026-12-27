import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { RefreshTokenService } from './refresh-token.service';
import { SocketSessionRegistry } from './socket-session-registry';

describe('RefreshTokenService access-session correlation', () => {
  const funcionarioId = 'funcionario-a';
  const tenantId = 'tenant-a';
  const oldSessionId = 'session-old';
  const newSessionId = 'session-new';
  let oldSession: RefreshToken;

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
  let storedSessionRows: RefreshToken[];
  let userLockRequestCount: number;
  let userLockRequestHook: ((count: number) => void) | undefined;
  let nextTransactionUpdateGate: {
    started: () => void;
    wait: Promise<void>;
  } | undefined;
  let nextTransactionSaveGate: {
    started: () => void;
    wait: Promise<void>;
  } | undefined;
  let tenantContextValues: string[];
  let nextTransactionFindOneOverride:
    | ((options: any) => Promise<RefreshToken | null>)
    | undefined;
  let tokenValidationHook:
    | ((options: any) => Promise<RefreshToken | null>)
    | undefined;
  let transactionTenantTransitions: Array<{ before: string; local: string; after: string }>;
  let fakePooledTenantGuc: string;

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
    transactionRepositories = [];
    committedReplacementRows = [];
    oldSessionConsumed = false;
    nextSessionNumber = 0;
    forcedUpdateResults = [];
    storedSessionRows = [Object.assign(new RefreshToken(), oldSession)];
    userLockRequestCount = 0;
    userLockRequestHook = undefined;
    nextTransactionUpdateGate = undefined;
    nextTransactionSaveGate = undefined;
    tenantContextValues = [];
    nextTransactionFindOneOverride = undefined;
    tokenValidationHook = undefined;
    transactionTenantTransitions = [];
    fakePooledTenantGuc = tenantId;
    jwtService = { sign: jest.fn().mockReturnValue('new-access-token') } as any;
    configService = { get: jest.fn().mockReturnValue('true') } as any;
    let userLockTail = Promise.resolve();
    const acquireUserLock = async (): Promise<() => void> => {
      const previous = userLockTail;
      let release!: () => void;
      userLockTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      return release;
    };
    const matches = (row: RefreshToken, criteria: any): boolean => {
      if (criteria.id !== undefined && row.id !== criteria.id) return false;
      if (criteria.token !== undefined && row.token !== criteria.token) return false;
      if (criteria.revoked !== undefined && row.revoked !== criteria.revoked) return false;
      if (criteria.funcionario?.id && row.funcionario?.id !== criteria.funcionario.id) return false;
      if (criteria.tenantId?.type === 'isNull' && row.tenantId != null) return false;
      if (criteria.tenantId && criteria.tenantId.type !== 'isNull' && row.tenantId !== criteria.tenantId) return false;
      if (criteria.expiresAt?.type === 'moreThan' && !(row.expiresAt > criteria.expiresAt.value)) return false;
      return true;
    };
    dataSource = {
      transaction: jest.fn(async (work: (manager: any) => Promise<any>) => {
        const pendingRows: RefreshToken[] = [];
        const pendingUpdates: Array<{ id: string; values: Partial<RefreshToken> }> = [];
        const sessionTenantBefore = fakePooledTenantGuc;
        let transactionTenant = sessionTenantBefore;
        let releaseUserLock: (() => void) | undefined;
        const currentRepository = {
          create: jest.fn((entity: any) => Object.assign(new RefreshToken(), {
            id: ++nextSessionNumber === 1 ? newSessionId : `${newSessionId}-${nextSessionNumber}`,
            ...entity,
          })),
          save: jest.fn(async (entity: RefreshToken) => {
            pendingRows.push(entity);
            const gate = nextTransactionSaveGate;
            if (gate) {
              nextTransactionSaveGate = undefined;
              gate.started();
              await gate.wait;
            }
            return entity;
          }),
          findOne: jest.fn(async (options: any) => {
            if (options.where?.token && tokenValidationHook) {
              return tokenValidationHook(options);
            }
            if (nextTransactionFindOneOverride) {
              const override = nextTransactionFindOneOverride;
              nextTransactionFindOneOverride = undefined;
              return override(options);
            }
            return [...storedSessionRows, ...pendingRows].find((row) => matches(row, options.where)) ?? null;
          }),
          find: jest.fn(async (options: any) =>
            [...storedSessionRows, ...pendingRows].filter((row) => matches(row, options.where))),
          delete: jest.fn(async (criteria: any) => ({
            affected: criteria.expiresAt ? 2 : 3,
          })),
          update: jest.fn(async (criteria: any, values: Partial<RefreshToken>) => {
            let forcedResult: number | undefined;
            if (forcedUpdateResults.length > 0) forcedResult = forcedUpdateResults.shift();
            const row = [...storedSessionRows, ...pendingRows].find((candidate) => matches(candidate, criteria));
            if (forcedResult === 0 || !row) return { affected: 0 };
            pendingUpdates.push({ id: row.id, values });
            if (row.id === oldSessionId && values.revoked === true) oldSessionConsumed = true;
            const gate = nextTransactionUpdateGate;
            if (gate) {
              nextTransactionUpdateGate = undefined;
              gate.started();
              await gate.wait;
            }
            return { affected: forcedResult ?? 1 };
          }),
        } as any as jest.Mocked<Repository<RefreshToken>>;
        transactionRepositories.push(currentRepository);
        transactionRepository = currentRepository;
        const manager = {
          getRepository: jest.fn().mockReturnValue(currentRepository),
          query: jest.fn(async (sql: string, parameters: unknown[]) => {
            if (sql === "SELECT set_config('app.current_tenant_id', $1, true)") {
              transactionTenant = parameters[0] as string;
              tenantContextValues.push(transactionTenant);
              return [];
            }
            expect(sql).toContain('pg_advisory_xact_lock(hashtextextended($1, 0))');
            expect(parameters).toEqual([`pubsystem:auth-refresh-session:${funcionarioId}`]);
            userLockRequestCount += 1;
            userLockRequestHook?.(userLockRequestCount);
            releaseUserLock = await acquireUserLock();
            return [];
          }),
        };

        try {
          const result = await work(manager);
          for (const update of pendingUpdates) {
            const row = [...storedSessionRows, ...pendingRows].find((candidate) => candidate.id === update.id);
            if (row) Object.assign(row, update.values);
          }
          for (const row of pendingRows) {
            if (row.revoked === undefined) row.revoked = false;
            if (row.tenantId === undefined) row.tenantId = null;
          }
          committedReplacementRows.push(...pendingRows);
          storedSessionRows.push(...pendingRows);
          return result;
        } finally {
          transactionTenantTransitions.push({
            before: sessionTenantBefore,
            local: transactionTenant,
            after: fakePooledTenantGuc,
          });
          releaseUserLock?.();
        }
      }),
    } as any;
    socketSessionRegistry = { disconnectSession: jest.fn(), register: jest.fn() } as any;
    service = new RefreshTokenService(
      jwtService,
      configService,
      dataSource,
      socketSessionRegistry,
    );
  });

  it('uses the persisted session id on refresh-token rotation', async () => {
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
    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.revoked).toBe(true);
    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.replacedByToken).toBe(newSessionId);
    expect(dataSource.transaction).toHaveBeenCalledTimes(2);
    expect(tenantContextValues).toEqual([tenantId, tenantId]);
    expect(transactionRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: oldSessionId,
        token: 'refresh-secret',
        funcionario: { id: funcionarioId },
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
    expect(userLockRequestCount).toBe(1);
  });

  it('does not update a refresh row if its employee changed after validation', async () => {
    storedSessionRows[0].funcionario = {
      id: 'employee-b',
      email: 'other@example.test',
      cargo: 'GARCOM',
    } as any;
    tokenValidationHook = async () => Object.assign(new RefreshToken(), oldSession);

    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ).rejects.toThrow('Refresh token expirado, revogado ou já utilizado');

    expect(transactionRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: oldSessionId,
        funcionario: { id: funcionarioId },
        tenantId,
        revoked: false,
      }),
      expect.objectContaining({ revoked: true }),
    );
    expect(storedSessionRows[0].funcionario.id).toBe('employee-b');
    expect(storedSessionRows[0].revoked).toBe(false);
    expect(committedReplacementRows).toHaveLength(0);
  });

  it('keeps login JWT signing inside the session lock before logout-all', async () => {
    const funcionario = { id: funcionarioId, email: 'synthetic@example.test' } as Funcionario;
    let releaseSave!: () => void;
    const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
    let saveStartedResolve!: () => void;
    const saveStarted = new Promise<void>((resolve) => { saveStartedResolve = resolve; });
    nextTransactionSaveGate = { started: saveStartedResolve, wait: saveGate };

    let signedSessionId: string | undefined;
    const loginSession = service.generateLoginSession(
      funcionario,
      '127.0.0.1',
      'synthetic-browser',
      tenantId,
      (session) => {
        signedSessionId = session.id;
        expect(userLockRequestCount).toBe(2);
        expect(storedSessionRows.some((row) => row.id === session.id)).toBe(false);
        return `access-for-${session.id}`;
      },
    );
    await saveStarted;

    let secondLockRequestedResolve!: () => void;
    const secondLockRequested = new Promise<void>((resolve) => { secondLockRequestedResolve = resolve; });
    userLockRequestHook = (count) => {
      if (count === 2) secondLockRequestedResolve();
    };
    const logoutAll = service.revokeAllUserTokens(funcionarioId, tenantId, '127.0.0.1');
    await secondLockRequested;
    releaseSave();

    const issued = await loginSession;
    await logoutAll;

    expect(issued.refreshToken).toEqual(expect.objectContaining({
      funcionario: expect.objectContaining({ id: funcionarioId }),
      tenantId,
    }));
    expect(issued.accessToken).toBe(`access-for-${issued.refreshToken.id}`);
    expect(signedSessionId).toBe(issued.refreshToken.id);
    expect(transactionRepositories[0].save).toHaveBeenCalledWith(issued.refreshToken);
    expect(storedSessionRows.find((row) => row.id === issued.refreshToken.id)?.revoked).toBe(true);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(issued.refreshToken.id);
    expect(userLockRequestCount).toBe(2);
  });

  it('uses a local tenant B context for login and restores pooled tenant A after commit or rollback', async () => {
    const funcionario = { id: funcionarioId, email: 'synthetic@example.test' } as Funcionario;

    await service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId);
    await service.generateLoginSession(
      funcionario,
      '127.0.0.1',
      'synthetic-browser',
      'tenant-b',
      () => 'tenant-b-access-token',
    );
    await expect(service.generateLoginSession(
      funcionario,
      '127.0.0.1',
      'synthetic-browser',
      'tenant-b',
      () => { throw new Error('synthetic login rollback'); },
    )).rejects.toThrow('synthetic login rollback');

    expect(transactionTenantTransitions).toEqual([
      { before: tenantId, local: tenantId, after: tenantId },
      { before: tenantId, local: 'tenant-b', after: tenantId },
      { before: tenantId, local: 'tenant-b', after: tenantId },
    ]);
    expect(tenantContextValues).toEqual([tenantId, 'tenant-b', 'tenant-b']);
  });

  it('rolls back login-session persistence when JWT signing fails', async () => {
    const funcionario = { id: funcionarioId, email: 'synthetic@example.test' } as Funcionario;

    await expect(service.generateLoginSession(
      funcionario,
      '127.0.0.1',
      'synthetic-browser',
      tenantId,
      () => { throw new Error('synthetic login signing failure'); },
    )).rejects.toThrow('synthetic login signing failure');

    expect(committedReplacementRows).toHaveLength(0);
    expect(storedSessionRows).toHaveLength(1);
    expect(userLockRequestCount).toBe(1);
  });

  it('keeps the old refresh session active when signing the replacement fails', async () => {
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
    tokenValidationHook = async () => {
      const snapshot = Object.assign(new RefreshToken(), oldSession, { revoked: false });
      validationCount += 1;
      if (validationCount === 2) releaseBothValidations();
      await bothValidationsStarted;
      return snapshot;
    };

    const results = await Promise.allSettled([
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(transactionRepositories).toHaveLength(4);
    expect(transactionRepositories.reduce((count, repo) => count + repo.update.mock.calls.length, 0)).toBe(2);
    expect(transactionRepositories.reduce((count, repo) => count + repo.save.mock.calls.length, 0)).toBe(2);
    expect(committedReplacementRows).toHaveLength(1);
    expect(oldSessionConsumed).toBe(true);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledTimes(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
  });

  it('rejects a tenant-bound refresh when the request tenant is absent', async () => {
    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1'),
    ).rejects.toThrow('Refresh token inválido');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(tenantContextValues).toEqual(['']);
  });

  it('rejects a platform session when the request resolves to a tenant', async () => {
    storedSessionRows[0].tenantId = null;
    await expect(
      service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId),
    ).rejects.toThrow('Refresh token inválido');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });

  it('rotates a platform session with exact NULL tenant and unexpired-row predicates', async () => {
    storedSessionRows[0].tenantId = null;

    const result = await service.refreshAccessToken('refresh-secret', '127.0.0.1');

    expect(result.tenant_id).toBeNull();
    const criteria = transactionRepository.update.mock.calls[0][0] as any;
    expect(criteria.tenantId).toBeInstanceOf(IsNull().constructor);
    expect(criteria.tenantId.type).toBe('isNull');
    expect(criteria.expiresAt.type).toBe('moreThan');
    expect(criteria.expiresAt.value).toBeInstanceOf(Date);
    expect(tenantContextValues).toEqual(['', '']);
  });

  it('revalidates and signs the current session under lock when rotation is disabled', async () => {
    configService.get.mockReturnValue('false' as any);

    await service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);

    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sid: oldSessionId }),
      { expiresIn: '1h' },
    );
    expect(transactionRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: oldSessionId,
        token: 'refresh-secret',
        funcionario: { id: funcionarioId },
        tenantId,
        revoked: false,
      }),
    }));
    expect(dataSource.transaction).toHaveBeenCalledTimes(2);
    expect(userLockRequestCount).toBe(1);
    expect(socketSessionRegistry.disconnectSession).not.toHaveBeenCalled();
  });

  it('does not sign a non-rotating access token when logout-all wins the lock', async () => {
    configService.get.mockReturnValue('false' as any);
    let releaseLogoutUpdate!: () => void;
    const holdLogoutUpdate = new Promise<void>((resolve) => { releaseLogoutUpdate = resolve; });
    let logoutUpdateStartedResolve!: () => void;
    const logoutUpdateStarted = new Promise<void>((resolve) => { logoutUpdateStartedResolve = resolve; });
    nextTransactionUpdateGate = {
      started: logoutUpdateStartedResolve,
      wait: holdLogoutUpdate,
    };

    const logoutAll = service.revokeAllUserTokens(funcionarioId, tenantId, '127.0.0.1');
    await logoutUpdateStarted;
    let secondLockRequestedResolve!: () => void;
    const secondLockRequested = new Promise<void>((resolve) => { secondLockRequestedResolve = resolve; });
    userLockRequestHook = (count) => {
      if (count === 2) secondLockRequestedResolve();
    };
    const refresh = service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);
    await secondLockRequested;
    releaseLogoutUpdate();

    await logoutAll;
    await expect(refresh).rejects.toThrow('Refresh token expirado, revogado ou já utilizado');

    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.revoked).toBe(true);
    expect(userLockRequestCount).toBe(2);
  });

  it('queries the exact active session, user, tenant and unexpired row', async () => {
    await expect(
      service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId),
    ).resolves.toBe(true);

    const where = transactionRepository.findOne.mock.calls[0][0]?.where as any;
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
    storedSessionRows[0].tenantId = null;

    await expect(
      service.isActiveAccessSession(oldSessionId, funcionarioId, null),
    ).resolves.toBe(true);

    const where = transactionRepository.findOne.mock.calls[0][0]?.where as any;
    expect(where.tenantId).toBeInstanceOf(IsNull().constructor);
    expect(where.tenantId.type).toBe('isNull');
    expect(tenantContextValues).toEqual(['']);
  });

  it('sets a transaction-local tenant scope for every active-session lookup', async () => {
    await service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId);
    await service.isActiveAccessSession(oldSessionId, funcionarioId, 'tenant-b');

    expect(tenantContextValues).toEqual([tenantId, 'tenant-b']);
    expect(transactionRepositories).toHaveLength(2);
    expect(transactionRepositories[0].findOne.mock.calls[0][0]?.where).toEqual(
      expect.objectContaining({ tenantId }),
    );
    expect(transactionRepositories[1].findOne.mock.calls[0][0]?.where).toEqual(
      expect.objectContaining({ tenantId: 'tenant-b' }),
    );
  });

  it('disconnects connected sockets after a persisted session is revoked', async () => {
    await service.revokeToken(oldSession, '127.0.0.1', 'synthetic logout');

    expect(transactionRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: oldSessionId, funcionario: { id: funcionarioId }, tenantId }),
    }));
    expect(transactionRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: oldSessionId, tenantId, revoked: false }),
      expect.objectContaining({ revoked: true, revokedByIp: '127.0.0.1' }),
    );
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
    expect(userLockRequestCount).toBe(1);
  });

  it('revokes exactly the validated sid and leaves a sibling employee session active', async () => {
    const siblingSession = Object.assign(new RefreshToken(), {
      id: 'session-sibling',
      token: 'sibling-refresh-secret',
      funcionario: { id: funcionarioId, email: 'synthetic@example.test', cargo: 'GARCOM' },
      tenantId,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    storedSessionRows.push(siblingSession);

    await service.revokeSessionById(oldSessionId, funcionarioId, tenantId, '127.0.0.1');

    expect(transactionRepositories[0].findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: oldSessionId, funcionario: { id: funcionarioId }, tenantId },
    }));
    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.revoked).toBe(true);
    expect(storedSessionRows.find((row) => row.id === siblingSession.id)?.revoked).toBe(false);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledTimes(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
  });

  it('rejects an empty refresh-token selector before querying', async () => {
    await expect(service.revokeTokenByString('', '127.0.0.1', funcionarioId, tenantId))
      .rejects.toThrow('Escopo de sessão inválido');

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('revokes a rotated successor when logout races with refresh using the old cookie', async () => {
    const staleLogoutSession = Object.assign(new RefreshToken(), oldSession);
    const refreshSnapshot = Object.assign(new RefreshToken(), oldSession);
    let releaseLogoutLookup!: () => void;
    const holdLogoutLookup = new Promise<void>((resolve) => { releaseLogoutLookup = resolve; });
    let logoutLookupStartedResolve!: () => void;
    const logoutLookupStarted = new Promise<void>((resolve) => { logoutLookupStartedResolve = resolve; });
    let lookupCount = 0;
    tokenValidationHook = async () => {
      lookupCount += 1;
      if (lookupCount === 1) {
        logoutLookupStartedResolve();
        await holdLogoutLookup;
        return staleLogoutSession;
      }
      return refreshSnapshot;
    };

    const logout = service.revokeTokenByString(
      'refresh-secret', '127.0.0.1', funcionarioId, tenantId, 'synthetic logout',
    );
    await logoutLookupStarted;

    await service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);
    const replacement = committedReplacementRows[0];
    expect(replacement).toBeDefined();

    releaseLogoutLookup();
    await logout;

    expect(replacement.revoked).toBe(true);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(newSessionId);
    expect(transactionRepositories[3].findOne).toHaveBeenCalledTimes(2);
  });

  it('rolls back refresh when logout wins the session lock', async () => {
    let releaseLogoutUpdate!: () => void;
    const holdLogoutUpdate = new Promise<void>((resolve) => { releaseLogoutUpdate = resolve; });
    let logoutUpdateStartedResolve!: () => void;
    const logoutUpdateStarted = new Promise<void>((resolve) => { logoutUpdateStartedResolve = resolve; });
    nextTransactionUpdateGate = {
      started: logoutUpdateStartedResolve,
      wait: holdLogoutUpdate,
    };

    const logout = service.revokeTokenByString(
      'refresh-secret', '127.0.0.1', funcionarioId, tenantId, 'synthetic logout',
    );
    await logoutUpdateStarted;

    let secondLockRequestedResolve!: () => void;
    const secondLockRequested = new Promise<void>((resolve) => { secondLockRequestedResolve = resolve; });
    userLockRequestHook = (count) => {
      if (count === 2) secondLockRequestedResolve();
    };
    const refresh = service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);
    await secondLockRequested;
    releaseLogoutUpdate();

    await logout;
    await expect(refresh).rejects.toThrow('Refresh token expirado, revogado ou já utilizado');

    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.revoked).toBe(true);
    expect(committedReplacementRows).toHaveLength(0);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledTimes(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
  });

  it('serializes logout-all behind a concurrent refresh and revokes its committed successor', async () => {
    let releaseRefreshUpdate!: () => void;
    const holdRefreshUpdate = new Promise<void>((resolve) => { releaseRefreshUpdate = resolve; });
    let refreshUpdateStartedResolve!: () => void;
    const refreshUpdateStarted = new Promise<void>((resolve) => { refreshUpdateStartedResolve = resolve; });
    nextTransactionUpdateGate = {
      started: refreshUpdateStartedResolve,
      wait: holdRefreshUpdate,
    };
    const refresh = service.refreshAccessToken('refresh-secret', '127.0.0.1', tenantId);
    await refreshUpdateStarted;

    let secondLockRequestedResolve!: () => void;
    const secondLockRequested = new Promise<void>((resolve) => { secondLockRequestedResolve = resolve; });
    userLockRequestHook = (count) => {
      if (count === 2) secondLockRequestedResolve();
    };
    const logoutAll = service.revokeAllUserTokens(funcionarioId, tenantId, '127.0.0.1');
    await secondLockRequested;
    releaseRefreshUpdate();

    await refresh;
    await logoutAll;
    const replacement = committedReplacementRows[0];
    expect(replacement).toBeDefined();

    expect(replacement.revoked).toBe(true);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(newSessionId);
    expect(userLockRequestCount).toBe(2);
  });

  it('logout-all revokes only refresh sessions for the requested employee', async () => {
    const otherEmployeeSession = Object.assign(new RefreshToken(), {
      id: 'session-other-employee',
      token: 'other-refresh-secret',
      funcionario: { id: 'employee-b', email: 'other@example.test', cargo: 'GARCOM' },
      tenantId,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const otherTenantSession = Object.assign(new RefreshToken(), {
      id: 'session-other-tenant',
      token: 'other-tenant-refresh-secret',
      funcionario: { id: funcionarioId, email: 'synthetic@example.test', cargo: 'GARCOM' },
      tenantId: 'tenant-b',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    storedSessionRows.push(otherEmployeeSession, otherTenantSession);

    await service.revokeAllUserTokens(funcionarioId, tenantId, '127.0.0.1');

    expect(transactionRepository.find).toHaveBeenCalledWith({
      where: { funcionario: { id: funcionarioId }, tenantId, revoked: false },
      select: { id: true },
    });
    expect(storedSessionRows.find((row) => row.id === oldSessionId)?.revoked).toBe(true);
    expect(storedSessionRows.find((row) => row.id === otherEmployeeSession.id)?.revoked).toBe(false);
    expect(storedSessionRows.find((row) => row.id === otherTenantSession.id)?.revoked).toBe(false);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledTimes(1);
    expect(socketSessionRegistry.disconnectSession).toHaveBeenCalledWith(oldSessionId);
    expect(tenantContextValues).toEqual([tenantId]);
  });

  it('lists active sessions only for the requested employee and tenant', async () => {
    const otherEmployeeSession = Object.assign(new RefreshToken(), {
      id: 'session-other-employee',
      token: 'other-refresh-secret',
      funcionario: { id: 'employee-b', email: 'other@example.test', cargo: 'GARCOM' },
      tenantId,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const otherTenantSession = Object.assign(new RefreshToken(), {
      id: 'session-other-tenant',
      token: 'other-tenant-refresh-secret',
      funcionario: { id: funcionarioId, email: 'synthetic@example.test', cargo: 'GARCOM' },
      tenantId: 'tenant-b',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    });
    storedSessionRows.push(otherEmployeeSession, otherTenantSession);

    const sessions = await service.getUserActiveSessions(funcionarioId, tenantId);

    expect(sessions.map((session) => session.id)).toEqual([oldSessionId]);
    expect(transactionRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        funcionario: { id: funcionarioId },
        tenantId,
        revoked: false,
      }),
    }));
    expect(tenantContextValues).toEqual([tenantId]);
  });

  it('runs global expired-session cleanup in a local empty tenant scope', async () => {
    await service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId);

    const deleted = await service.cleanupExpiredTokens();

    expect(deleted).toBe(5);
    expect(transactionRepository.delete).toHaveBeenCalledTimes(2);
    expect(tenantContextValues).toEqual([tenantId, '']);
    expect(transactionTenantTransitions).toEqual([
      { before: tenantId, local: tenantId, after: tenantId },
      { before: tenantId, local: '', after: tenantId },
    ]);
  });

  it.each(['revoked', 'expired', 'missing'])(
    'returns inactive when the %s session has no matching active row',
    async (state) => {
      if (state === 'revoked') storedSessionRows[0].revoked = true;
      if (state === 'expired') storedSessionRows[0].expiresAt = new Date(Date.now() - 1_000);
      if (state === 'missing') nextTransactionFindOneOverride = async () => null;

      await expect(
        service.isActiveAccessSession(oldSessionId, funcionarioId, tenantId),
      ).resolves.toBe(false);
    },
  );
});
