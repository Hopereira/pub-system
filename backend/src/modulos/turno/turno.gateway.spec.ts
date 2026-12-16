import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { RefreshTokenService } from '../../auth/refresh-token.service';
import { TurnoGateway } from './turno.gateway';

describe('TurnoGateway session handshake', () => {
  const tenantId = 'tenant-a';
  const sessionId = 'session-a';
  const funcionarioId = 'funcionario-a';

  let gateway: TurnoGateway;
  let jwtService: jest.Mocked<JwtService>;
  let refreshTokenService: jest.Mocked<RefreshTokenService>;
  let server: jest.Mocked<Server>;
  let socket: jest.Mocked<Socket>;
  let middleware: (client: Socket, next: (error?: Error) => void) => void;

  const runHandshake = async () => new Promise<Error | undefined>((resolve) => {
    middleware(socket, resolve);
  });

  beforeEach(() => {
    jwtService = { verify: jest.fn() } as any;
    refreshTokenService = { isActiveAccessSession: jest.fn() } as any;
    server = {
      use: jest.fn((callback: typeof middleware) => {
        middleware = callback;
        return server;
      }),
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
      data: {},
      join: jest.fn(),
      leave: jest.fn(),
      disconnect: jest.fn(),
    } as any;

    gateway = new TurnoGateway(jwtService, refreshTokenService);
    gateway.afterInit(server);
  });

  it('accepts only an active refresh session and joins its verified tenant room', async () => {
    jwtService.verify.mockReturnValue({ sid: sessionId, sub: funcionarioId, tenantId } as any);
    refreshTokenService.isActiveAccessSession.mockResolvedValue(true);

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      sessionId,
      funcionarioId,
      tenantId,
    );

    gateway.handleConnection(socket);
    expect(socket.join).toHaveBeenCalledWith('tenant_' + tenantId);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('rejects a signed token without a session identifier before connection', async () => {
    jwtService.verify.mockReturnValue({ sub: funcionarioId, tenantId } as any);

    const error = await runHandshake();
    expect(error).toBeInstanceOf(Error);
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it.each(['revoked', 'expired', 'missing'])(
    'rejects a %s refresh session before connection',
    async () => {
      jwtService.verify.mockReturnValue({ sid: sessionId, sub: funcionarioId, tenantId } as any);
      refreshTokenService.isActiveAccessSession.mockResolvedValue(false);

      const error = await runHandshake();

      expect(error).toBeInstanceOf(Error);
      expect(socket.join).not.toHaveBeenCalled();
    },
  );

  it('fails closed when the session store is unavailable', async () => {
    jwtService.verify.mockReturnValue({ sid: sessionId, sub: funcionarioId, tenantId } as any);
    refreshTokenService.isActiveAccessSession.mockRejectedValue(new Error('database unavailable'));

    const error = await runHandshake();

    expect(error).toBeInstanceOf(Error);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('keeps the existing anonymous connection path when no token is supplied', async () => {
    socket.handshake.auth = {};

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(refreshTokenService.isActiveAccessSession).not.toHaveBeenCalled();

    gateway.handleConnection(socket);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('keeps a persisted super-admin session outside tenant rooms', async () => {
    jwtService.verify.mockReturnValue({ sid: sessionId, sub: funcionarioId, tenantId: null } as any);
    refreshTokenService.isActiveAccessSession.mockResolvedValue(true);

    const error = await runHandshake();
    expect(error).toBeUndefined();
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      sessionId,
      funcionarioId,
      null,
    );

    gateway.handleConnection(socket);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });
});
