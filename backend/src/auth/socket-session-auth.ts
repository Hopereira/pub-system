import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Namespace, Server, Socket } from 'socket.io';
import type { RefreshTokenService } from './refresh-token.service';
import { SocketSessionRegistry } from './socket-session-registry';

type SessionJwtPayload = {
  sub?: unknown;
  sid?: unknown;
  tenantId?: unknown;
  cargo?: unknown;
  exp?: unknown;
};

export type SocketSessionServer = Server | Namespace;

const middlewareInstalled = new WeakSet<SocketSessionServer>();
const MAX_BUFFERED_SOCKET_EVENTS = 32;

type SocketSessionEventGate = {
  status: 'pending' | 'authorized' | 'rejected';
  pendingEvents: number;
  ready: Promise<void>;
  authorize: () => void;
  reject: () => void;
};

const eventGateBySocket = new WeakMap<Socket, SocketSessionEventGate>();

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

/** Install the first active-sid check once per Socket.IO server/namespace. */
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

      void (async () => {
        try {
          await authorizeSocketSession(client, token, jwtService, refreshTokenService);
          next();
        } catch {
          const room = client.data.authSessionRoom;
          if (typeof room === 'string') {
            try {
              await client.leave(room);
            } catch {
              // Reject the handshake even when room cleanup is unavailable.
            }
            delete client.data.authSessionRoom;
          }
          completeSocketSessionAuthorization(client, false);
          delete client.data.sessionHandshakeValidated;
          delete client.data.sessionAuthorized;
          delete client.data.authenticatedSessionId;
          delete client.data.authenticatedUserId;
          delete client.data.authenticatedTenantId;
          delete client.data.sessionExpiresAt;
          logger.warn('Handshake Socket.IO recusado: sessão inválida ou revogada');
          next(new Error('Unauthorized'));
        }
      })();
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
  const active = await refreshTokenService.isActiveAccessSession(
    payload.sid,
    payload.sub,
    tenantId,
  );
  if (!active) throw new Error('Socket session is not active');

  client.data.sessionHandshakeValidated = true;
  client.data.sessionAuthorized = false;
  client.data.authenticatedSessionId = payload.sid;
  client.data.authenticatedUserId = payload.sub;
  client.data.authenticatedTenantId = tenantId;
  client.data.sessionExpiresAt = payload.exp * 1000;
  installSocketSessionEventGate(client);
}

function installSocketSessionEventGate(client: Socket): void {
  if (eventGateBySocket.has(client)) return;

  let resolveReady!: () => void;
  let rejectReady!: () => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // A denied gate is consumed by every queued packet middleware below.
  void ready.catch(() => undefined);

  const gate: SocketSessionEventGate = {
    status: 'pending',
    pendingEvents: 0,
    ready,
    authorize: resolveReady,
    reject: rejectReady,
  };
  eventGateBySocket.set(client, gate);

  client.use((_packet, next) => {
    if (gate.status === 'authorized') {
      next();
      return;
    }
    if (gate.status === 'rejected') {
      next(new Error('Unauthorized'));
      return;
    }
    if (gate.pendingEvents >= MAX_BUFFERED_SOCKET_EVENTS) {
      completeSocketSessionAuthorization(client, false);
      client.disconnect(true);
      next(new Error('Unauthorized'));
      return;
    }

    gate.pendingEvents += 1;
    void gate.ready.then(
      () => {
        gate.pendingEvents = Math.max(0, gate.pendingEvents - 1);
        next(client.connected ? undefined : new Error('Unauthorized'));
      },
      () => {
        gate.pendingEvents = Math.max(0, gate.pendingEvents - 1);
        next(new Error('Unauthorized'));
      },
    );
  });

  client.once('disconnect', () => completeSocketSessionAuthorization(client, false));
}

export function completeSocketSessionAuthorization(
  client: Socket,
  authorized: boolean,
): boolean {
  const gate = eventGateBySocket.get(client);
  if (!gate) return false;
  if (gate.status !== 'pending') return gate.status === 'authorized';

  gate.status = authorized ? 'authorized' : 'rejected';
  if (authorized) gate.authorize();
  else gate.reject();
  return authorized;
}
