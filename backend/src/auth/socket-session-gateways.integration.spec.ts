import { createServer as createHttpServer, Server as HttpServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import { Server as SocketIoServer } from 'socket.io';
import { Socket as ClientSocket, io } from 'socket.io-client';
import { FuncionariosGateway } from '../modulos/funcionario/funcionarios.gateway';
import { PedidosGateway } from '../modulos/pedido/pedidos.gateway';
import { TurnoGateway } from '../modulos/turno/turno.gateway';
import { BaseTenantGateway } from '../common/tenant/gateways/base-tenant.gateway';
import { PublicComandaTokenService } from '../common/public-comanda/public-comanda-token.service';
import { RefreshTokenService } from './refresh-token.service';
import { SocketSessionRegistry } from './socket-session-registry';

type AccessPayload = {
  sid: string;
  sub: string;
  tenantId: string;
  cargo: string;
  exp: number;
};

const createDeferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
};

describe('Socket session revocation across tenant gateways', () => {
  let httpServer: HttpServer;
  let socketServer: SocketIoServer;
  let port: number;
  let registry: SocketSessionRegistry;
  let pedidosGateway: PedidosGateway;
  let turnoGateway: TurnoGateway;
  let funcionariosGateway: FuncionariosGateway;
  let refreshTokenService: jest.Mocked<Pick<RefreshTokenService, 'isActiveAccessSession'>>;
  let activeSessions: Set<string>;
  let clients: ClientSocket[];
  let raceLookupCount: number;
  let raceFirstLookupStarted: ReturnType<typeof createDeferred<void>>;
  let raceSecondLookupStarted: ReturnType<typeof createDeferred<void>>;
  let raceFirstLookup: ReturnType<typeof createDeferred<boolean>>;
  let raceSecondLookup: ReturnType<typeof createDeferred<boolean>>;
  let raceTenantJoinAttempts: number;
  let raceActionProcessed: number;
  let raceConnectionCount: number;
  let defaultGatewayConnectionBySocketId: Map<string, Promise<void>[]>;
  let sharedSessionRoomJoinAttempts: number;
  let sharedTenantRoomJoinAttempts: number;

  const payloadByToken = new Map<string, AccessPayload>();
  const jwtService = {
    verify: jest.fn((token: string) => {
      const payload = payloadByToken.get(token);
      if (!payload) throw new Error('invalid test token');
      return payload;
    }),
  } as unknown as jest.Mocked<JwtService>;

  const connect = (url: string, token: string): Promise<ClientSocket> => new Promise((resolve, reject) => {
    const client = io(url, {
      auth: { token },
      forceNew: true,
      reconnection: false,
      transports: ['websocket'],
    });
    clients.push(client);
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });

  const waitForDisconnect = (client: ClientSocket): Promise<string> => {
    if (!client.connected) return Promise.resolve('already disconnected');
    return new Promise((resolve) => client.once('disconnect', resolve));
  };

  const waitForTenantRoom = async (
    client: ClientSocket,
    tenantId: string,
    namespace = '/',
  ): Promise<void> => {
    const socketNamespace = socketServer.of(namespace);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const serverSocket = socketNamespace.sockets.get(client.id);
      if (serverSocket?.rooms.has(`tenant_${tenantId}`)) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('Socket did not pass post-connect session authorization');
  };

  beforeAll(async () => {
    activeSessions = new Set(['sid-a', 'sid-b', 'sid-race', 'sid-shared']);
    raceLookupCount = 0;
    raceFirstLookupStarted = createDeferred<void>();
    raceSecondLookupStarted = createDeferred<void>();
    raceFirstLookup = createDeferred<boolean>();
    raceSecondLookup = createDeferred<boolean>();
    raceTenantJoinAttempts = 0;
    raceActionProcessed = 0;
    raceConnectionCount = 0;
    defaultGatewayConnectionBySocketId = new Map();
    sharedSessionRoomJoinAttempts = 0;
    sharedTenantRoomJoinAttempts = 0;
    payloadByToken.set('token-a', {
      sid: 'sid-a', sub: 'user-a', tenantId: 'tenant-a', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    payloadByToken.set('token-b', {
      sid: 'sid-b', sub: 'user-b', tenantId: 'tenant-b', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    payloadByToken.set('token-race', {
      sid: 'sid-race', sub: 'user-race', tenantId: 'tenant-race', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    payloadByToken.set('token-shared', {
      sid: 'sid-shared', sub: 'user-shared', tenantId: 'tenant-shared', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    registry = new SocketSessionRegistry();
    refreshTokenService = {
      isActiveAccessSession: jest.fn(async (
        sid: string,
        funcionarioId: string,
        tenantId: string | null,
      ) => {
        if (sid === 'sid-race') {
          raceLookupCount += 1;
          if (raceLookupCount === 1) {
            raceFirstLookupStarted.resolve();
            return raceFirstLookup.promise;
          }
          if (raceLookupCount === 2) {
            raceSecondLookupStarted.resolve();
            return raceSecondLookup.promise;
          }
        }
        return activeSessions.has(sid);
      }),
    } as jest.Mocked<Pick<RefreshTokenService, 'isActiveAccessSession'>>;
    httpServer = createHttpServer();
    socketServer = new SocketIoServer(httpServer, {
      cors: { origin: '*' },
    });

    pedidosGateway = new PedidosGateway(
      jwtService,
      {} as PublicComandaTokenService,
      refreshTokenService as unknown as RefreshTokenService,
      registry,
    );
    pedidosGateway.afterInit(socketServer);
    turnoGateway = new TurnoGateway(
      jwtService,
      refreshTokenService as unknown as RefreshTokenService,
      registry,
    );
    turnoGateway.afterInit(socketServer);
    socketServer.on('connection', (client) => {
      if (client.handshake.auth?.token === 'token-shared') {
        const originalJoin = client.join.bind(client);
        (client as any).join = (rooms: string | string[]) => {
          const roomNames = Array.isArray(rooms) ? rooms : [rooms];
          if (roomNames.includes('auth_session_sid-shared')) sharedSessionRoomJoinAttempts++;
          if (roomNames.includes('tenant_tenant-shared')) sharedTenantRoomJoinAttempts++;
          return originalJoin(rooms);
        };
      }
      if (client.handshake.auth?.token === 'token-race') {
        raceConnectionCount += 1;
        const originalJoin = client.join.bind(client);
        (client as any).join = (room: string | string[]) => {
          if (room === 'tenant_tenant-race') raceTenantJoinAttempts += 1;
          return originalJoin(room);
        };
        client.on('sensitive-action', () => { raceActionProcessed += 1; });
      }
      const callbacks = defaultGatewayConnectionBySocketId.get(client.id) ?? [];
      callbacks.push(pedidosGateway.handleConnection(client));
      defaultGatewayConnectionBySocketId.set(client.id, callbacks);
      client.on('disconnect', () => pedidosGateway.handleDisconnect(client));
    });
    socketServer.on('connection', (client) => {
      const callbacks = defaultGatewayConnectionBySocketId.get(client.id) ?? [];
      callbacks.push(turnoGateway.handleConnection(client));
      defaultGatewayConnectionBySocketId.set(client.id, callbacks);
      client.on('disconnect', () => turnoGateway.handleDisconnect(client));
    });

    const funcionariosNamespace = socketServer.of('/funcionarios');
    funcionariosGateway = new FuncionariosGateway(
      jwtService,
      refreshTokenService as unknown as RefreshTokenService,
      registry,
    );
    funcionariosGateway.afterInit(funcionariosNamespace as unknown as SocketIoServer);
    funcionariosNamespace.on('connection', (client) => {
      funcionariosGateway.handleConnection(client);
      client.on('disconnect', () => funcionariosGateway.handleDisconnect(client));
    });

    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    port = (httpServer.address() as AddressInfo).port;
  });

  beforeEach(() => {
    clients = [];
  });

  afterEach(() => {
    const disconnects = clients.map((client) => {
      if (!client.connected) {
        client.disconnect();
        return Promise.resolve();
      }
      const disconnected = new Promise<void>((resolve) => client.once('disconnect', () => resolve()));
      client.disconnect();
      return disconnected;
    });
    return Promise.all(disconnects).then(() => undefined);
  });

  afterAll(async () => {
    pedidosGateway.onModuleDestroy();
    turnoGateway.onModuleDestroy();
    funcionariosGateway.onModuleDestroy();
    await new Promise<void>((resolve) => socketServer.close(() => resolve()));
  });

  it('single-flights default namespace gateways and counts one active socket', async () => {
    const scheduleExpirySpy = jest.spyOn(
      BaseTenantGateway.prototype as any,
      'scheduleSessionExpiry',
    );
    try {
      const metricsBefore = BaseTenantGateway.getMetrics();
      expect(metricsBefore.activeConnections).toBe(0);

      const client = await connect(`http://127.0.0.1:${port}`, 'token-shared');
      await waitForTenantRoom(client, 'tenant-shared');
      const gatewayCallbacks = defaultGatewayConnectionBySocketId.get(client.id) ?? [];
      expect(gatewayCallbacks).toHaveLength(2);
      await Promise.all(gatewayCallbacks);

      const serverSocket = socketServer.sockets.sockets.get(client.id);
      expect(serverSocket).toBeDefined();
      expect(serverSocket?.rooms.has('auth_session_sid-shared')).toBe(true);
      expect(serverSocket?.rooms.has('tenant_tenant-shared')).toBe(true);
      expect(sharedSessionRoomJoinAttempts).toBe(1);
      expect(sharedTenantRoomJoinAttempts).toBe(1);
      expect(
        refreshTokenService.isActiveAccessSession.mock.calls.filter(([sid]) => sid === 'sid-shared'),
      ).toHaveLength(2); // One handshake lookup plus one post-connect lookup.
      expect(scheduleExpirySpy).toHaveBeenCalledTimes(1);

      const connectedMetrics = BaseTenantGateway.getMetrics();
      expect(connectedMetrics.totalConnections).toBe(metricsBefore.totalConnections + 1);
      expect(connectedMetrics.activeConnections).toBe(1);

      const serverDisconnected = new Promise<void>((resolve) => {
        serverSocket!.once('disconnect', () => resolve());
      });
      client.disconnect();
      await serverDisconnected;

      const disconnectedMetrics = BaseTenantGateway.getMetrics();
      expect(disconnectedMetrics.totalConnections).toBe(metricsBefore.totalConnections + 1);
      expect(disconnectedMetrics.activeConnections).toBe(0);
    } finally {
      scheduleExpirySpy.mockRestore();
    }
  }, 15_000);

  it('closes the pre-connect revoke race and holds events until the post-connect lookup', async () => {
    const baseUrl = `http://127.0.0.1:${port}`;
    const client = io(baseUrl, {
      auth: { token: 'token-race' },
      forceNew: true,
      reconnection: false,
      transports: ['websocket'],
    });
    clients.push(client);
    const connected = new Promise<void>((resolve, reject) => {
      client.once('connect', () => resolve());
      client.once('connect_error', reject);
    });

    await raceFirstLookupStarted.promise;
    activeSessions.delete('sid-race');
    registry.disconnectSession('sid-race');
    raceFirstLookup.resolve(true); // The pre-connect lookup returns stale data.

    await connected;
    await raceSecondLookupStarted.promise;
    const disconnected = waitForDisconnect(client);
    client.emit('sensitive-action', { value: 'must-not-run' });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const serverSocket = socketServer.sockets.sockets.get(client.id);
    expect(raceConnectionCount).toBe(1);
    expect(raceTenantJoinAttempts).toBe(0);
    expect(serverSocket?.rooms.has('tenant_tenant-race')).toBe(false);
    expect(raceActionProcessed).toBe(0);

    raceSecondLookup.resolve(false);
    await disconnected;
    expect(client.connected).toBe(false);
    expect(raceTenantJoinAttempts).toBe(0);
    expect(raceActionProcessed).toBe(0);
    expect(socketServer.sockets.sockets.has(client.id)).toBe(false);

    const reconnect = connect(baseUrl, 'token-race');
    await expect(reconnect).rejects.toThrow();
    expect(raceConnectionCount).toBe(1);
  }, 15_000);

  it('disconnects both gateways for a revoked sid, denies reconnect, and keeps tenant B isolated', async () => {
    const baseUrl = `http://127.0.0.1:${port}`;
    const ordersA = await connect(baseUrl, 'token-a');
    const ordersB = await connect(baseUrl, 'token-b');
    const anonymousOrders = await connect(baseUrl, '');
    const funcionariosA = await connect(`${baseUrl}/funcionarios`, 'token-a');
    const funcionariosB = await connect(`${baseUrl}/funcionarios`, 'token-b');
    await Promise.all([
      waitForTenantRoom(ordersA, 'tenant-a'),
      waitForTenantRoom(ordersB, 'tenant-b'),
      waitForTenantRoom(funcionariosA, 'tenant-a', '/funcionarios'),
      waitForTenantRoom(funcionariosB, 'tenant-b', '/funcionarios'),
    ]);

    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      'sid-a', 'user-a', 'tenant-a',
    );
    expect(refreshTokenService.isActiveAccessSession).toHaveBeenCalledWith(
      'sid-b', 'user-b', 'tenant-b',
    );
    expect(anonymousOrders.connected).toBe(true);

    let ordersBReceivedPrivateEvent = false;
    ordersB.once('tenant-private', () => { ordersBReceivedPrivateEvent = true; });
    const ordersAEvent = new Promise((resolve) => ordersA.once('tenant-private', resolve));
    (pedidosGateway as any).emitToTenant('tenant-a', 'tenant-private', { tenant: 'tenant-a' });
    await expect(ordersAEvent).resolves.toEqual({ tenant: 'tenant-a' });

    let tenantBReceivedPrivateEvent = false;
    funcionariosB.once('tenant-private', () => { tenantBReceivedPrivateEvent = true; });
    const tenantAEvent = new Promise((resolve) => funcionariosA.once('tenant-private', resolve));
    (funcionariosGateway as any).emitToTenant('tenant-a', 'tenant-private', { tenant: 'tenant-a' });
    await expect(tenantAEvent).resolves.toEqual({ tenant: 'tenant-a' });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(ordersBReceivedPrivateEvent).toBe(false);
    expect(tenantBReceivedPrivateEvent).toBe(false);

    const ordersDisconnected = waitForDisconnect(ordersA);
    const funcionariosDisconnected = waitForDisconnect(funcionariosA);
    activeSessions.delete('sid-a');
    registry.disconnectSession('sid-a');
    await Promise.all([ordersDisconnected, funcionariosDisconnected]);
    expect(ordersB.connected).toBe(true);
    expect(funcionariosB.connected).toBe(true);
    expect(anonymousOrders.connected).toBe(true);

    const ordersReconnect = connect(baseUrl, 'token-a');
    const funcionariosReconnect = connect(`${baseUrl}/funcionarios`, 'token-a');
    await expect(ordersReconnect).rejects.toThrow();
    await expect(funcionariosReconnect).rejects.toThrow();
    expect(funcionariosB.connected).toBe(true);

    const tenantBEvent = new Promise((resolve) => funcionariosB.once('tenant-private', resolve));
    (funcionariosGateway as any).emitToTenant('tenant-b', 'tenant-private', { tenant: 'tenant-b' });
    await expect(tenantBEvent).resolves.toEqual({ tenant: 'tenant-b' });
  }, 15_000);
});
