import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Namespace, Server, Socket } from 'socket.io';
import type { RefreshTokenService } from './refresh-token.service';
import { SocketSessionRegistry, socketSessionRoom } from './socket-session-registry';

type SessionJwtPayload = {
  sub?: unknown;
  sid?: unknown;
  tenantId?: unknown;
  cargo?: unknown;
  exp?: unknown;
};

export type SocketSessionServer = Server | Namespace;

const middlewareInstalled = new WeakSet<SocketSessionServer>();

/** Empty auth-token fields keep the existing anonymous handshake behavior. */
export function getSocketAccessToken(client: Socket): string | undefined {
  const authToken = client.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.length > 0) {
    return authToken.replace(/^Bearer\s+/i, '');
  }
  if (authToken !== undefined && authToken !== null && typeof authToken !== 'string') {
    return '';
  }

  const authorization = client.handshake.headers?.authorization;
  if (authorization !== undefined) {
    return typeof authorization === 'string'
      ? authorization.replace(/^Bearer\s+/i, '')
      : '';
  }

  return undefined;
}

/**
 * Install the active-sid handshake check once per Socket.IO server/namespace.
 * The sid room is joined before the persisted-session lookup so a concurrent
 * logout/rotation can disconnect the socket even while that lookup is pending.
 */
export function registerSocketSessionAuthorization(
  server: SocketSessionServer,
  jwtService: JwtService,
  refreshTokenService: Pick<RefreshTokenService, 'isActiveAccessSession'>,
  socketSessionRegistry: SocketSessionRegistry,
  logger: Logger,
): () => void {
  const unregisterServer = socketSessionRegistry.register(server);

  if (!middlewareInstalled.has(server)) {
    middlewareInstalled.add(server);
    server.use((client, next) => {
      const token = getSocketAccessToken(client);
      if (token === undefined) {
        next();
        return;
      }

      void authorizeSocketSession(client, token, jwtService, refreshTokenService)
        .then(() => next())
        .catch(async () => {
          const room = client.data.authSessionRoom;
          if (typeof room === 'string') {
            try {
              await client.leave(room);
            } catch {
              // Reject the handshake even when room cleanup is unavailable.
            }
            delete client.data.authSessionRoom;
          }
          delete client.data.sessionAuthorized;
          delete client.data.authenticatedTenantId;
          delete client.data.sessionExpiresAt;
          logger.warn('Handshake Socket.IO recusado: sessão inválida ou revogada');
          next(new Error('Unauthorized'));
        });
    });
  }

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterServer();
  };
}

async function authorizeSocketSession(
  client: Socket,
  token: string,
  jwtService: JwtService,
  refreshTokenService: Pick<RefreshTokenService, 'isActiveAccessSession'>,
): Promise<void> {
  const payload = jwtService.verify(token) as SessionJwtPayload;

  if (
    typeof payload?.sid !== 'string' || payload.sid.length === 0 ||
    typeof payload?.sub !== 'string' || payload.sub.length === 0 ||
    (typeof payload?.tenantId !== 'string' && payload.tenantId !== null) ||
    (typeof payload.tenantId === 'string' && payload.tenantId.length === 0) ||
    typeof payload?.exp !== 'number' || !Number.isFinite(payload.exp) ||
    payload.exp * 1000 <= Date.now() ||
    (payload.tenantId === null && payload.cargo !== 'SUPER_ADMIN')
  ) {
    throw new Error('Socket session is not active');
  }

  const tenantId = payload.tenantId as string | null;
  const sessionRoom = socketSessionRoom(payload.sid);
  await client.join(sessionRoom);
  client.data.authSessionRoom = sessionRoom;

  try {
    const active = await refreshTokenService.isActiveAccessSession(
      payload.sid,
      payload.sub,
      tenantId,
    );
    if (!active) throw new Error('Socket session is not active');
  } catch (error) {
    await client.leave(sessionRoom);
    delete client.data.authSessionRoom;
    throw error;
  }

  client.data.sessionAuthorized = true;
  client.data.authenticatedTenantId = tenantId;
  client.data.sessionExpiresAt = payload.exp * 1000;
}
