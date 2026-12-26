import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { RefreshTokenService } from '../../auth/refresh-token.service';
import { SocketSessionRegistry, socketSessionRoom } from '../../auth/socket-session-registry';
import { TurnoGateway } from './turno.gateway';

describe('TurnoGateway session handshake', () => {
  const tenantId = 'tenant-a';
  const sessionId = 'session-a';
  const funcionarioId = 'funcionario-a';

  let gateway: TurnoGateway;
  let jwtService: jest.Mocked<JwtService>;
  let refreshTokenService: jest.Mocked<RefreshTokenService>;
  let socketSessionRegistry: SocketSessionRegistry;
  let server: jest.Mocked<Server>;
  let socket: jest.Mocked<Socket>;
  let middleware: (client: Socket, next: (error?: Error) => void) => void;
  let localRoomOperator: { disconnectSockets: jest.Mock };
  let globalRoomOperator: { disconnectSockets: jest.Mock };

  const activePayload = (exp = Math.floor(Date.now() / 1000) + 60) => ({
    sid: sessionId,
    sub: funcionarioId,
    tenantId,
    exp,
  });

  const runHandshake = async () => new Promise<Error | undefined>((resolve) => {
    middleware(socket, resolve);
  });

  beforeEach(() => {
    jwtService = { verify: jest.fn() } as any;
    refreshTokenService = { isActiveAccessSession: jest.fn() } as any;
    socketSessionRegistry = new SocketSessionRegistry();
    localRoomOperator = { disconnectSockets: jest.fn() };
    globalRoomOperator = { disconnectSockets: jest.fn() };
    server = {
      use: jest.fn((callback: typeof middleware) => {
        middleware = callback;
        return server;
      }),
      local: { in: jest.fn().mockReturnValue(localRoomOperator) },
      in: jest.fn().mockReturnValue(globalRoomOperator),
      to: jest.fn().mockReturnThis(),
      emit: jest.fn(),
    } as any;
    socket = {
      id: 'socket-a',
      handshake: {
        auth: { token: 'signed-access-token' },
        headers: {},
        query: {},
      },
      connected: true,
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      leave: jest.fn().mockResolvedValue(undefined),
      use: jest.fn(),
      once: jest.fn(),
      disconnect: jest.fn(),
    } as any;

    gateway = new TurnoGateway(jwtService, refreshTokenService, socketSessionRegistry);
    gateway.afterInit(server);
  });

  afterEach(() => {
    if (socket.data.sessionExpiryTimer) clearTimeout(socket.data.sessionExpiryTimer);
    gateway.onModuleDestroy();
    jest.useRealTimers();
  });

  it('rejoins its sid room after namespace connection and disconnects that room on revoke', async () => {
    jwtService.verify.mockReturnValue(activePayload() as any);
    refreshTokenService.isActiveAccessSession.mockResolvedValue(true);

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(socket.join).not.toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      sessionId,
      funcionarioId,
      tenantId,
    );

    await gateway.handleConnection(socket);
    expect(socket.join).toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(socket.join.mock.invocationCallOrder[0]).toBeLessThan(
      refreshTokenService.isActiveAccessSession.mock.invocationCallOrder[1],
    );
    expect(socket.join).toHaveBeenCalledWith('tenant_' + tenantId);
    expect(socket.disconnect).not.toHaveBeenCalled();

    socketSessionRegistry.disconnectSession(sessionId);
    expect(server.local.in).toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(localRoomOperator.disconnectSockets).toHaveBeenCalledWith(true);
    expect(server.in).toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(globalRoomOperator.disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('rejects a signed token without a session identifier before connection', async () => {
    jwtService.verify.mockReturnValue({ sub: funcionarioId, tenantId, exp: activePayload().exp } as any);

    const error = await runHandshake();
    expect(error).toBeInstanceOf(Error);
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it.each(['revoked', 'expired', 'missing'])(
    'rejects a %s refresh session before connection',
    async () => {
      jwtService.verify.mockReturnValue(activePayload() as any);
      refreshTokenService.isActiveAccessSession.mockResolvedValue(false);

      const error = await runHandshake();

      expect(error).toBeInstanceOf(Error);
      expect(socket.join).not.toHaveBeenCalledWith(socketSessionRoom(sessionId));
      expect(socket.leave).not.toHaveBeenCalledWith(socketSessionRoom(sessionId));
    },
  );

  it('fails closed when the session store is unavailable and leaves the sid room', async () => {
    jwtService.verify.mockReturnValue(activePayload() as any);
    refreshTokenService.isActiveAccessSession.mockRejectedValue(new Error('database unavailable'));

    const error = await runHandshake();

    expect(error).toBeInstanceOf(Error);
    expect(socket.join).not.toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(socket.leave).not.toHaveBeenCalledWith(socketSessionRoom(sessionId));
  });

  it('keeps the existing anonymous connection path when no token is supplied', async () => {
    socket.handshake.auth = {};

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();

    await gateway.handleConnection(socket);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('keeps a persisted super-admin session outside tenant rooms', async () => {
    jwtService.verify.mockReturnValue({ ...activePayload(), tenantId: null, cargo: 'SUPER_ADMIN' } as any);
    refreshTokenService.isActiveAccessSession.mockResolvedValue(true);

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      sessionId,
      funcionarioId,
      null,
    );

    await gateway.handleConnection(socket);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).toHaveBeenCalledWith(socketSessionRoom(sessionId));
    expect(socket.join).not.toHaveBeenCalledWith('tenant_null');
  });

  it('rejects a signed token whose expiration has passed before checking the session store', async () => {
    jwtService.verify.mockReturnValue(activePayload(Math.floor(Date.now() / 1000) - 1) as any);

    const error = await runHandshake();

    expect(error).toBeInstanceOf(Error);
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('disconnects an authenticated socket at access-token expiry', async () => {
    jest.useFakeTimers();
    const expiration = Math.floor(Date.now() / 1000) + 1;
    jwtService.verify.mockReturnValue(activePayload(expiration) as any);
    refreshTokenService.isActiveAccessSession.mockResolvedValue(true);

    expect(await runHandshake()).toBeUndefined();
    await gateway.handleConnection(socket);
    expect(socket.disconnect).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1_500);

    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});
