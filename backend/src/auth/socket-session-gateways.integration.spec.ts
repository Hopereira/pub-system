import { createServer as createHttpServer, Server as HttpServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import { Server as SocketIoServer } from 'socket.io';
import { Socket as ClientSocket, io } from 'socket.io-client';
import { FuncionariosGateway } from '../modulos/funcionario/funcionarios.gateway';
import { PedidosGateway } from '../modulos/pedido/pedidos.gateway';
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

describe('Socket session revocation across tenant gateways', () => {
  let httpServer: HttpServer;
  let socketServer: SocketIoServer;
  let port: number;
  let registry: SocketSessionRegistry;
  let pedidosGateway: PedidosGateway;
  let funcionariosGateway: FuncionariosGateway;
  let refreshTokenService: jest.Mocked<Pick<RefreshTokenService, 'isActiveAccessSession'>>;
  let activeSessions: Set<string>;
  let clients: ClientSocket[];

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

  beforeAll(async () => {
    activeSessions = new Set(['sid-a', 'sid-b']);
    payloadByToken.set('token-a', {
      sid: 'sid-a', sub: 'user-a', tenantId: 'tenant-a', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    payloadByToken.set('token-b', {
      sid: 'sid-b', sub: 'user-b', tenantId: 'tenant-b', cargo: 'ATENDENTE',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    registry = new SocketSessionRegistry();
    refreshTokenService = {
      isActiveAccessSession: jest.fn(async (
        sid: string,
        funcionarioId: string,
        tenantId: string | null,
      ) => activeSessions.has(sid)),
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
    socketServer.on('connection', (client) => {
      pedidosGateway.handleConnection(client);
      client.on('disconnect', () => pedidosGateway.handleDisconnect(client));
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
    funcionariosGateway.onModuleDestroy();
    await new Promise<void>((resolve) => socketServer.close(() => resolve()));
  });

  it('disconnects both gateways for a revoked sid, denies reconnect, and keeps tenant B isolated', async () => {
    const baseUrl = `http://127.0.0.1:${port}`;
    const ordersA = await connect(baseUrl, 'token-a');
    const ordersB = await connect(baseUrl, 'token-b');
    const anonymousOrders = await connect(baseUrl, '');
    const funcionariosA = await connect(`${baseUrl}/funcionarios`, 'token-a');
    const funcionariosB = await connect(`${baseUrl}/funcionarios`, 'token-b');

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
