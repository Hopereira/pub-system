import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { RedisIoAdapter } from '../src/common/adapters/redis-io.adapter';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { Namespace, Server } from 'socket.io';
import { io, Socket } from 'socket.io-client';
import { randomBytes, randomUUID } from 'crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RefreshTokenService } from '../src/auth/refresh-token.service';
import { FuncionariosGateway } from '../src/modulos/funcionario/funcionarios.gateway';
import { TurnoGateway } from '../src/modulos/turno/turno.gateway';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

type TenantFixture = {
  id: string;
  employeeId: string;
  email: string;
};

type AuthFixtureManifest = {
  syntheticPassword: string;
  tenantA: TenantFixture;
  tenantAOtherEmployee: TenantFixture;
  tenantB: TenantFixture;
};

type LoginSession = {
  accessToken: string;
  refreshCookie: string;
  sid: string;
};

type CheckoutEvent = {
  funcionarioId: string;
};

jest.setTimeout(120_000);

const describeSyntheticAuth =
  process.env.OP41_AUTH_SYNTHETIC_RUN === '1' ? describe : describe.skip;

describeSyntheticAuth('synthetic AppModule Auth + Socket.IO session journey', () => {
  let app: INestApplication | undefined;
  let socketA: Socket | undefined;
  let socketB: Socket | undefined;
  let expiringSocket: Socket | undefined;
  let sharedSidSockets: Socket[] = [];
  let funcionariosSocketA: Socket | undefined;
  let funcionariosSocketB: Socket | undefined;
  let raceSocket: Socket | undefined;
  let raceLogoutControlSocket: Socket | undefined;
  let raceLogoutControlFuncionariosSocket: Socket | undefined;
  let socketAdapter: RedisIoAdapter | undefined;
  let appJwtService: JwtService | undefined;
  let runtimeDataSource: DataSource | undefined;
  let tenantA: TenantFixture;
  let tenantAOtherEmployee: TenantFixture;
  let tenantB: TenantFixture;
  let syntheticPassword: string;
  let appPort: number;

  const readRefreshRows = async (tenantId: string, query: string, params: unknown[]) => {
    if (!runtimeDataSource) throw new Error('AppModule runtime DataSource is not available');
    return runtimeDataSource.transaction(async (manager) => {
      // Assertions use the AppModule NOBYPASSRLS role and transaction-local tenant context.
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      return manager.query(query, params);
    });
  };
  const updateRefreshRows = async (tenantId: string, query: string, params: unknown[]) => {
    if (!runtimeDataSource) throw new Error('AppModule runtime DataSource is not available');
    return runtimeDataSource.transaction(async (manager) => {
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      return manager.query(query, params);
    });
  };
  let apiUrl: string;

  const requiredEnv = (name: string): string => {
    const value = process.env[name]?.trim();
    if (!value) throw new Error('Missing OP41 synthetic setting: ' + name);
    return value;
  };

  const isPrivateIpv4Literal = (host: string): boolean => {
    const parts = host.split('.').map(Number);
    const canonical = parts.length === 4 && parts.every((part, index) =>
      Number.isInteger(part) && part >= 0 && part <= 255 && String(part) === host.split('.')[index],
    );
    return canonical && (
      parts[0] === 10 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    );
  };

  const extractCookiePair = (headers: string[] | string | undefined, name: string): string => {
    const headerList = Array.isArray(headers) ? headers : headers ? [headers] : [];
    const header = headerList.find((value) => value.startsWith(name + '='));
    const cookiePair = header?.split(';', 1)[0];
    if (!cookiePair) throw new Error('Expected synthetic auth cookie was not set');
    return cookiePair;
  };

  const readSid = (token: string): string => {
    const payloadSegment = token.split('.')[1];
    if (!payloadSegment) throw new Error('Access token payload is missing');
    const payload = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8'));
    if (typeof payload.sid !== 'string' || payload.sid.length === 0) {
      throw new Error('Access token has no session identifier');
    }
    return payload.sid;
  };

  const successful = (status: number): boolean => status >= 200 && status < 300;

  const login = async (tenant: TenantFixture): Promise<LoginSession> => {
    const response = await request(app!.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenant.id)
      .send({ email: tenant.email, senha: syntheticPassword });
    if (!successful(response.status) || typeof response.body.access_token !== 'string') {
      throw new Error('Synthetic login failed with HTTP ' + response.status);
    }
    const accessToken = response.body.access_token as string;
    return {
      accessToken,
      refreshCookie: extractCookiePair(response.headers['set-cookie'], 'refresh_token'),
      sid: readSid(accessToken),
    };
  };

  const connectSocket = (token: string, namespace = ''): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const socket = io(apiUrl + namespace, {
        auth: { token },
        transports: ['websocket'],
        reconnection: false,
        timeout: 5_000,
      });
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Timed out connecting synthetic Socket.IO client'));
      }, 7_000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('Active synthetic session was rejected by Socket.IO'));
      });
    });

  const waitForSocketInRoom = async (
    namespace: Server | Namespace,
    room: string,
    socketId: string,
  ): Promise<void> => {
    const deadline = Date.now() + 7_000;
    while (Date.now() < deadline) {
      const sockets = await namespace.in(room).fetchSockets();
      if (sockets.some((socket) => socket.id === socketId)) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('Timed out waiting for synthetic Socket.IO tenant room membership');
  };

  const reconnectOutcome = (token: string, namespace = ''): Promise<string> =>
    new Promise((resolve, reject) => {
      const socket = io(apiUrl + namespace, {
        auth: { token },
        transports: ['websocket'],
        reconnection: false,
        timeout: 5_000,
      });
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Timed out checking revoked-session Socket.IO rejection'));
      }, 7_000);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.close();
        resolve('connected');
      });
      socket.once('connect_error', (error: Error) => {
        clearTimeout(timer);
        socket.close();
        resolve(error.message);
      });
    });

  const waitForEvent = <T>(socket: Socket, eventName: string): Promise<T> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(eventName, listener);
        reject(new Error('Timed out waiting for synthetic Socket.IO event'));
      }, 7_000);
      const listener = (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      };
      socket.once(eventName, listener as (...args: any[]) => void);
    });

  const waitForDisconnect = (socket: Socket, timeoutMs = 12_000): Promise<void> =>
    new Promise((resolve, reject) => {
      if (!socket.connected) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        socket.off('disconnect', onDisconnect);
        reject(new Error('Timed out waiting for synthetic Socket.IO disconnect'));
      }, timeoutMs);
      const onDisconnect = () => {
        clearTimeout(timer);
        resolve();
      };
      socket.once('disconnect', onDisconnect);
    });

  const waitForSocketDeliveryBarrier = async (
    namespace: Server | Namespace,
    socket: Socket,
  ): Promise<void> => {
    const barrierEvent = `__op41_delivery_barrier_${randomUUID()}`;
    const delivered = waitForEvent<void>(socket, barrierEvent);
    namespace.to(socket.id).emit(barrierEvent);
    await delivered;
  };

  beforeAll(async () => {
    const host = requiredEnv('OP41_AUTH_PG_HOST');
    const dbPort = Number(requiredEnv('OP41_AUTH_PG_PORT'));
    const database = requiredEnv('OP41_AUTH_DB_NAME');
    const redisHost = requiredEnv('OP41_AUTH_REDIS_HOST');
    const redisPort = Number(requiredEnv('OP41_AUTH_REDIS_PORT'));
    appPort = Number(requiredEnv('OP41_AUTH_API_PORT'));

    const internalNetworkRun = process.env.OP41_AUTH_INTERNAL_NETWORK_RUN === '1';
    if (internalNetworkRun) {
      const pinnedPgHost = requiredEnv('OP41_AUTH_PINNED_PG_HOST');
      const pinnedRedisHost = requiredEnv('OP41_AUTH_PINNED_REDIS_HOST');
      if (
        host !== pinnedPgHost || !isPrivateIpv4Literal(host) || !isPrivateIpv4Literal(pinnedRedisHost) ||
        redisHost !== '127.0.0.1'
      ) {
        throw new Error('Internal Auth harness requires pinned private PostgreSQL/Redis IPs and the local DB15 relay');
      }
    } else if (
      host !== '127.0.0.1' || redisHost !== '127.0.0.1' ||
      process.env.OP41_AUTH_PINNED_PG_HOST || process.env.OP41_AUTH_PINNED_REDIS_HOST
    ) {
      throw new Error('Synthetic Auth harness accepts loopback endpoints only outside pinned internal mode');
    }
    if (!Number.isInteger(dbPort) || !Number.isInteger(redisPort) || !Number.isInteger(appPort)) {
      throw new Error('Synthetic Auth harness ports must be integers');
    }
    if (!/^op41_[a-z0-9_]+_test$/i.test(database)) {
      throw new Error('Synthetic Auth harness requires a unique *_test database');
    }
    if (process.env.DATABASE_URL) {
      throw new Error('Synthetic Auth harness refuses DATABASE_URL');
    }

    process.env.NODE_ENV = 'test';
    process.env.DB_HOST = host;
    process.env.DB_PORT = String(dbPort);
    process.env.DB_DATABASE = database;
    process.env.DB_SSL = 'false';
    process.env.REDIS_HOST = redisHost;
    process.env.REDIS_PORT = String(redisPort);
    process.env.SOCKET_IO_REDIS_ENABLED = 'true';
    process.env.FRONTEND_URL = 'http://127.0.0.1:3001';
    process.env.JWT_SECRET = randomBytes(48).toString('base64url');
    process.env.PUBLIC_COMANDA_TOKEN_SECRET = randomBytes(48).toString('base64url');
    process.env.LOG_LEVEL = 'warn';
    process.env.EMAIL_ENABLED = 'false';
    process.env.SENTRY_ENABLED = 'false';
    delete process.env.DATABASE_URL;
    apiUrl = 'http://127.0.0.1:' + appPort;

    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host,
      database,
      databaseUrl: process.env.DATABASE_URL,
      allowedHosts: [host],
    });

    if (process.env.OP41_AUTH_RUNTIME_ROLE_PRECREATED !== '1') {
      throw new Error('Synthetic Auth harness requires a precreated restricted runtime role');
    }
    const runtimeUser = requiredEnv('OP41_AUTH_RUNTIME_USER');
    const runtimePassword = requiredEnv('OP41_AUTH_RUNTIME_PASSWORD');
    if (!/^op41_rt_[a-z0-9_]+$/i.test(runtimeUser)) {
      throw new Error('Synthetic runtime role has an unexpected name');
    }
    let fixtureData: AuthFixtureManifest;
    try {
      fixtureData = JSON.parse(requiredEnv('OP41_AUTH_FIXTURE_JSON')) as AuthFixtureManifest;
    } catch {
      throw new Error('Synthetic fixture coordinator did not provide valid fixture metadata');
    }
    const fixtures = [fixtureData?.tenantA, fixtureData?.tenantAOtherEmployee, fixtureData?.tenantB];
    if (
      typeof fixtureData?.syntheticPassword !== 'string' || fixtureData.syntheticPassword.length < 20 ||
      fixtures.some((fixture) => !fixture || typeof fixture.id !== 'string' || !fixture.id ||
        typeof fixture.employeeId !== 'string' || !fixture.employeeId ||
        typeof fixture.email !== 'string' || !/^op41-auth-[a-z0-9-]+@example\.invalid$/i.test(fixture.email)) ||
      fixtureData.tenantA.id !== fixtureData.tenantAOtherEmployee.id ||
      fixtureData.tenantA.id === fixtureData.tenantB.id ||
      new Set(fixtures.map((fixture) => fixture.employeeId)).size !== fixtures.length
    ) {
      throw new Error('Synthetic fixture metadata is incomplete or not tenant-isolated');
    }
    syntheticPassword = fixtureData.syntheticPassword;
    tenantA = fixtureData.tenantA;
    tenantAOtherEmployee = fixtureData.tenantAOtherEmployee;
    tenantB = fixtureData.tenantB;

    process.env.DB_USER = runtimeUser;
    process.env.DB_PASSWORD = runtimePassword;
    const { AppModule } = await import('../src/app.module');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    appJwtService = moduleFixture.get(JwtService);
    socketAdapter = new RedisIoAdapter(app);
    await socketAdapter.connectToRedis(true);
    app.useWebSocketAdapter(socketAdapter);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();

    runtimeDataSource = moduleFixture.get<DataSource>(DataSource);
    const runtimeIdentity = await runtimeDataSource.query(
      'SELECT current_database() AS database, current_user AS name, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    if (
      runtimeIdentity[0]?.database !== database ||
      runtimeIdentity[0]?.name !== runtimeUser ||
      runtimeIdentity[0]?.rolsuper !== false ||
      runtimeIdentity[0]?.rolcreatedb !== false ||
      runtimeIdentity[0]?.rolcreaterole !== false ||
      runtimeIdentity[0]?.rolbypassrls !== false
    ) {
      throw new Error('AppModule did not connect through the synthetic restricted role');
    }

    await app.listen(appPort, '127.0.0.1');
  }, 60_000);

  afterAll(async () => {
    socketA?.disconnect();
    socketB?.disconnect();
    expiringSocket?.disconnect();
    for (const socket of sharedSidSockets) socket.disconnect();
    funcionariosSocketA?.disconnect();
    funcionariosSocketB?.disconnect();
    raceSocket?.disconnect();
    raceLogoutControlSocket?.disconnect();
    raceLogoutControlFuncionariosSocket?.disconnect();
    try {
      if (app) await app.close();
    } finally {
      if (socketAdapter) await socketAdapter.closeRedisClients();
    }
  }, 30_000);

  it('correlates login/rotation/revocation to tenant-isolated Socket.IO sessions', async () => {
    const loginA = await login(tenantA);
    const loginAOtherEmployee = await login(tenantAOtherEmployee);
    const loginB = await login(tenantB);

    const employeeASessions = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + loginA.accessToken)
      .set('x-tenant-id', tenantA.id);
    expect(employeeASessions.status).toBe(200);
    expect(employeeASessions.body.map((session: { id: string }) => session.id)).toContain(loginA.sid);
    expect(employeeASessions.body.map((session: { id: string }) => session.id)).not.toContain(
      loginAOtherEmployee.sid,
    );
    const tenantBSessions = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .set('x-tenant-id', tenantB.id);
    expect(tenantBSessions.status).toBe(200);
    expect(tenantBSessions.body.map((session: { id: string }) => session.id)).toEqual([loginB.sid]);

    const concurrentSessionRequests = await Promise.all(
      Array.from({ length: 12 }, (_, index) => {
        const usesTenantA = index % 2 === 0;
        const session = usesTenantA ? loginA : loginB;
        const tenant = usesTenantA ? tenantA : tenantB;
        return request(app!.getHttpServer())
          .get('/auth/sessions')
          .set('Authorization', 'Bearer ' + session.accessToken)
          .set('x-tenant-id', tenant.id)
          .then((response) => ({ response, usesTenantA }));
      }),
    );
    for (const { response, usesTenantA } of concurrentSessionRequests) {
      expect(response.status).toBe(200);
      const sessionIds = response.body.map((session: { id: string }) => session.id);
      if (usesTenantA) {
        expect(sessionIds).toContain(loginA.sid);
        expect(sessionIds).not.toContain(loginAOtherEmployee.sid);
        expect(sessionIds).not.toContain(loginB.sid);
      } else {
        expect(sessionIds).toEqual([loginB.sid]);
        expect(sessionIds).not.toContain(loginA.sid);
      }
    }
    const runtimePool = await runtimeDataSource!.query(
      'SELECT count(*)::int AS connection_count FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user',
    );
    expect(Number(runtimePool[0]?.connection_count)).toBeGreaterThan(1);

    const initialRows = [
      ...(await readRefreshRows(tenantA.id,
        'SELECT id, revoked, tenant_id, "expiresAt" FROM refresh_tokens WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [tenantA.id, [loginA.sid]],
      )),
      ...(await readRefreshRows(tenantB.id,
        'SELECT id, revoked, tenant_id, "expiresAt" FROM refresh_tokens WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [tenantB.id, [loginB.sid]],
      )),
    ];
    expect(initialRows).toHaveLength(2);
    expect(initialRows.find((row) => row.id === loginA.sid)).toMatchObject({
      id: loginA.sid,
      revoked: false,
      tenant_id: tenantA.id,
    });
    expect(initialRows.find((row) => row.id === loginB.sid)).toMatchObject({
      id: loginB.sid,
      revoked: false,
      tenant_id: tenantB.id,
    });

    // Wait for both session and tenant membership before rotating; otherwise a
    // disconnect or cross-tenant negative could pass before room joins complete.
    sharedSidSockets = await Promise.all(Array.from({ length: 8 }, (_, index) =>
      connectSocket(loginA.accessToken, index % 2 === 0 ? '' : '/funcionarios'),
    ));
    const turnoGateway = app!.get(TurnoGateway);
    const sharedSidDisconnects = sharedSidSockets.map((socket) => waitForDisconnect(socket));
    await Promise.all(sharedSidSockets.flatMap((socket, index) => {
      const namespace = index % 2 === 0
        ? turnoGateway.server
        : app!.get(FuncionariosGateway).server;
      return [
        waitForSocketInRoom(namespace, 'auth_session_' + loginA.sid, socket.id),
        waitForSocketInRoom(namespace, 'tenant_' + tenantA.id, socket.id),
      ];
    }));

    const concurrentRefreshes = await Promise.all([
      request(app!.getHttpServer())
        .post('/auth/refresh')
        .set('x-tenant-id', tenantA.id)
        .set('Cookie', loginA.refreshCookie)
        .send({}),
      request(app!.getHttpServer())
        .post('/auth/refresh')
        .set('x-tenant-id', tenantA.id)
        .set('Cookie', loginA.refreshCookie)
        .send({}),
    ]);
    const successfulRotations = concurrentRefreshes.filter(
      (response) => successful(response.status) && typeof response.body.access_token === 'string',
    );
    const rejectedRotations = concurrentRefreshes.filter((response) => response.status === 401);
    expect(successfulRotations).toHaveLength(1);
    expect(rejectedRotations).toHaveLength(1);
    const refreshA = successfulRotations[0];

    const rotatedAccessToken = refreshA.body.access_token as string;
    const rotatedSid = readSid(rotatedAccessToken);
    expect(rotatedSid).not.toBe(loginA.sid);

    const rotatedRows = await readRefreshRows(
      tenantA.id,
      'SELECT id, revoked, tenant_id, "expiresAt" FROM refresh_tokens WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantA.id, [loginA.sid, rotatedSid]],
    );
    expect(rotatedRows.find((row) => row.id === loginA.sid)?.revoked).toBe(true);
    expect(rotatedRows.find((row) => row.id === rotatedSid)).toMatchObject({
      id: rotatedSid,
      revoked: false,
      tenant_id: tenantA.id,
    });
    expect(
      new Date(rotatedRows.find((row) => row.id === rotatedSid).expiresAt).getTime(),
    ).toBeGreaterThan(Date.now());
    const activeTenantRefreshRows = await readRefreshRows(
      tenantA.id,
      'SELECT id FROM refresh_tokens WHERE tenant_id = $1 AND revoked = false AND "expiresAt" > NOW()',
      [tenantA.id],
    );
    expect(activeTenantRefreshRows).toEqual([{ id: rotatedSid }]);

    await Promise.all(sharedSidDisconnects);
    expect(sharedSidSockets.every((socket) => !socket.connected)).toBe(true);
    expect(await Promise.all([
      reconnectOutcome(loginA.accessToken),
      reconnectOutcome(loginA.accessToken, '/funcionarios'),
    ])).toEqual(['Unauthorized', 'Unauthorized']);
    expect(await Promise.all([
      reconnectOutcome(rotatedAccessToken),
      reconnectOutcome(rotatedAccessToken, '/funcionarios'),
    ])).toEqual(['connected', 'connected']);

    socketA = await connectSocket(rotatedAccessToken);
    socketB = await connectSocket(loginB.accessToken);
    funcionariosSocketA = await connectSocket(rotatedAccessToken, '/funcionarios');
    funcionariosSocketB = await connectSocket(loginB.accessToken, '/funcionarios');
    const funcionariosGateway = app!.get(FuncionariosGateway);
    await Promise.all([
      waitForSocketInRoom(turnoGateway.server, 'auth_session_' + rotatedSid, socketA!.id),
      waitForSocketInRoom(turnoGateway.server, 'auth_session_' + loginB.sid, socketB!.id),
      waitForSocketInRoom(funcionariosGateway.server, 'auth_session_' + rotatedSid, funcionariosSocketA.id),
      waitForSocketInRoom(funcionariosGateway.server, 'auth_session_' + loginB.sid, funcionariosSocketB.id),
      waitForSocketInRoom(turnoGateway.server, 'tenant_' + tenantA.id, socketA!.id),
      waitForSocketInRoom(turnoGateway.server, 'tenant_' + tenantB.id, socketB!.id),
      waitForSocketInRoom(funcionariosGateway.server, 'tenant_' + tenantA.id, funcionariosSocketA.id),
      waitForSocketInRoom(funcionariosGateway.server, 'tenant_' + tenantB.id, funcionariosSocketB.id),
    ]);
    const waitForTenantAUpdate = waitForEvent(funcionariosSocketA, 'funcionarios.atualizados');
    const tenantBUpdate = jest.fn();
    funcionariosSocketB.on('funcionarios.atualizados', tenantBUpdate);
    funcionariosGateway.emitFuncionariosAtualizados(tenantA.id);
    await waitForTenantAUpdate;
    await waitForSocketDeliveryBarrier(funcionariosGateway.server, funcionariosSocketB);
    expect(tenantBUpdate).not.toHaveBeenCalled();

    const expiringToken = appJwtService!.sign(
      {
        id: tenantB.employeeId,
        sub: tenantB.employeeId,
        tenantId: tenantB.id,
        sid: loginB.sid,
        cargo: 'GARCOM',
      },
      { expiresIn: '8s' },
    );
    expiringSocket = await connectSocket(expiringToken);
    const expirationDisconnect = waitForDisconnect(expiringSocket);
    await expirationDisconnect;
    expect(expiringSocket.connected).toBe(false);
    expect(socketB.connected).toBe(true);
    expiringSocket = undefined;
    let checkoutCountA = 0;
    let checkoutCountB = 0;
    socketA.on('funcionario_check_out', () => checkoutCountA++);
    socketB.on('funcionario_check_out', () => checkoutCountB++);

    const checkInA = await request(app!.getHttpServer())
      .post('/turnos/check-in')
      .set('Authorization', 'Bearer ' + rotatedAccessToken)
      .send({ funcionarioId: tenantB.employeeId });
    expect(checkInA.status).toBe(201);
    expect(checkInA.body.funcionarioId).toBe(tenantA.employeeId);

    const checkInB = await request(app!.getHttpServer())
      .post('/turnos/check-in')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .send({ funcionarioId: tenantA.employeeId });
    expect(checkInB.status).toBe(201);
    expect(checkInB.body.funcionarioId).toBe(tenantB.employeeId);

    const statusA = await request(app!.getHttpServer())
      .get('/turnos/me/status')
      .set('Authorization', 'Bearer ' + rotatedAccessToken);
    const statusB = await request(app!.getHttpServer())
      .get('/turnos/me/status')
      .set('Authorization', 'Bearer ' + loginB.accessToken);
    expect(statusA.status).toBe(200);
    expect(statusB.status).toBe(200);
    expect(statusA.body.hasActiveTurno).toBe(true);
    expect(statusB.body.hasActiveTurno).toBe(true);

    // This is employee-shift checkout (/turnos/check-out), not payment checkout evidence.
    const waitBCheckout = waitForEvent<CheckoutEvent>(socketB, 'funcionario_check_out');
    const checkOutB = await request(app!.getHttpServer())
      .post('/turnos/check-out')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .send({ funcionarioId: tenantA.employeeId });
    expect(checkOutB.status).toBe(200);
    expect(checkOutB.body.funcionarioId).toBe(tenantB.employeeId);
    expect((await waitBCheckout).funcionarioId).toBe(tenantB.employeeId);
    await waitForSocketDeliveryBarrier(turnoGateway.server, socketA);
    expect(checkoutCountA).toBe(0);
    expect(checkoutCountB).toBe(1);

    const waitACheckout = waitForEvent<CheckoutEvent>(socketA, 'funcionario_check_out');
    const checkOutA = await request(app!.getHttpServer())
      .post('/turnos/check-out')
      .set('Authorization', 'Bearer ' + rotatedAccessToken)
      .send({ funcionarioId: tenantB.employeeId });
    expect(checkOutA.status).toBe(200);
    expect(checkOutA.body.funcionarioId).toBe(tenantA.employeeId);
    expect((await waitACheckout).funcionarioId).toBe(tenantA.employeeId);
    await waitForSocketDeliveryBarrier(turnoGateway.server, socketB);
    expect(checkoutCountA).toBe(1);
    expect(checkoutCountB).toBe(1);

    const connectedSocketA = socketA!;
    const logoutDisconnect = waitForDisconnect(connectedSocketA);
    const funcionariosLogoutDisconnect = waitForDisconnect(funcionariosSocketA!);
    const logout = await request(app!.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', 'Bearer ' + rotatedAccessToken)
      .send({});
    expect(successful(logout.status)).toBe(true);
    await Promise.all([logoutDisconnect, funcionariosLogoutDisconnect]);
    expect(connectedSocketA.connected).toBe(false);
    expect(funcionariosSocketA!.connected).toBe(false);

    const revokedRow = await readRefreshRows(
      tenantA.id,
      'SELECT revoked FROM refresh_tokens WHERE tenant_id = $1 AND id = $2',
      [tenantA.id, rotatedSid],
    );
    expect(revokedRow[0]?.revoked).toBe(true);
    expect(await Promise.all([
      reconnectOutcome(rotatedAccessToken),
      reconnectOutcome(rotatedAccessToken, '/funcionarios'),
    ])).toEqual(['Unauthorized', 'Unauthorized']);
    expect(socketB.connected).toBe(true);

    const raceRefreshSession = await login(tenantA);
    const raceLogoutControlSession = await login(tenantA);
    expect(raceLogoutControlSession.sid).not.toBe(raceRefreshSession.sid);
    const raceOtherEmployeeSession = await login(tenantAOtherEmployee);
    raceSocket = await connectSocket(raceRefreshSession.accessToken);
    raceLogoutControlSocket = await connectSocket(raceLogoutControlSession.accessToken);
    raceLogoutControlFuncionariosSocket = await connectSocket(
      raceLogoutControlSession.accessToken,
      '/funcionarios',
    );
    const raceSocketDisconnect = waitForDisconnect(raceSocket);
    const raceLogoutControlDisconnect = waitForDisconnect(raceLogoutControlSocket);
    const raceLogoutControlFuncionariosDisconnect = waitForDisconnect(
      raceLogoutControlFuncionariosSocket,
    );
    await Promise.all([
      waitForSocketInRoom(turnoGateway.server, 'auth_session_' + raceRefreshSession.sid, raceSocket.id),
      waitForSocketInRoom(turnoGateway.server, 'tenant_' + tenantA.id, raceSocket.id),
      waitForSocketInRoom(turnoGateway.server, 'auth_session_' + raceLogoutControlSession.sid, raceLogoutControlSocket.id),
      waitForSocketInRoom(turnoGateway.server, 'tenant_' + tenantA.id, raceLogoutControlSocket.id),
      waitForSocketInRoom(funcionariosGateway.server, 'auth_session_' + raceLogoutControlSession.sid, raceLogoutControlFuncionariosSocket.id),
      waitForSocketInRoom(funcionariosGateway.server, 'tenant_' + tenantA.id, raceLogoutControlFuncionariosSocket.id),
    ]);

    const refreshTokenService = app!.get(RefreshTokenService);
    const originalActiveSessionLookup = refreshTokenService.isActiveAccessSession.bind(
      refreshTokenService,
    );
    const activeSessionLookupMs: number[] = [];
    const activeSessionLookupSpy = jest
      .spyOn(refreshTokenService, 'isActiveAccessSession')
      .mockImplementation(async (...args) => {
        const startedAt = process.hrtime.bigint();
        try {
          return await originalActiveSessionLookup(...args);
        } finally {
          activeSessionLookupMs.push(
            Number(process.hrtime.bigint() - startedAt) / 1_000_000,
          );
        }
      });

    try {
      for (let sample = 0; sample < 5; sample += 1) {
        const response = await request(app!.getHttpServer())
          .get('/auth/sessions')
          .set('Authorization', 'Bearer ' + raceLogoutControlSession.accessToken)
          .set('x-tenant-id', tenantA.id);
        expect(response.status).toBe(200);
      }
    } finally {
      activeSessionLookupSpy.mockRestore();
    }

    expect(activeSessionLookupMs).toHaveLength(5);
    expect(activeSessionLookupMs.every(Number.isFinite)).toBe(true);
    const sortedLookupMs = [...activeSessionLookupMs].sort((left, right) => left - right);
    const roundMs = (duration: number): number => Math.round(duration * 1000) / 1000;
    const lookupEvidence = {
      classification: 'synthetic AppModule + PostgreSQL + Redis',
      measure: 'RefreshTokenService.isActiveAccessSession duration per HTTP request',
      sampleCount: activeSessionLookupMs.length,
      samplesMs: activeSessionLookupMs.map(roundMs),
      medianMs: roundMs(sortedLookupMs[Math.floor((sortedLookupMs.length - 1) / 2)]),
      p95Ms: roundMs(sortedLookupMs[Math.ceil(sortedLookupMs.length * 0.95) - 1]),
      maxMs: roundMs(sortedLookupMs[sortedLookupMs.length - 1]),
      note: 'Includes TypeORM and the active-session query; not a production load benchmark.',
      recordedAt: new Date().toISOString(),
    };
    const evidenceDirectory = resolve(requiredEnv('OP41_AUTH_EVIDENCE_DIR'));
    mkdirSync(evidenceDirectory, { recursive: true });
    writeFileSync(
      join(evidenceDirectory, `auth-http-sid-lookup-${randomUUID()}.json`),
      JSON.stringify(lookupEvidence, null, 2) + '\n',
      { encoding: 'utf8', flag: 'wx' },
    );

    const [raceRefresh, raceLogoutAll] = await Promise.all([
      request(app!.getHttpServer())
        .post('/auth/refresh')
        .set('x-tenant-id', tenantA.id)
        .set('Cookie', raceRefreshSession.refreshCookie)
        .send({}),
      request(app!.getHttpServer())
        .post('/auth/logout-all')
        .set('Authorization', 'Bearer ' + raceLogoutControlSession.accessToken)
        .send({}),
    ]);

    expect(successful(raceLogoutAll.status)).toBe(true);
    expect(successful(raceRefresh.status) || raceRefresh.status === 401).toBe(true);
    await Promise.all([
      raceSocketDisconnect,
      raceLogoutControlDisconnect,
      raceLogoutControlFuncionariosDisconnect,
    ]);
    expect(raceSocket.connected).toBe(false);
    expect(raceLogoutControlSocket.connected).toBe(false);
    expect(raceLogoutControlFuncionariosSocket.connected).toBe(false);
    expect(socketB.connected).toBe(true);
    expect(funcionariosSocketB.connected).toBe(true);
    const raceProbeAccessToken =
      successful(raceRefresh.status) && typeof raceRefresh.body.access_token === 'string'
        ? raceRefresh.body.access_token as string
        : raceRefreshSession.accessToken;
    const raceProbeSessionId = readSid(raceProbeAccessToken);
    expect(raceProbeSessionId).not.toBe(raceLogoutControlSession.sid);
    const revokedHttpRequest = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + raceProbeAccessToken);
    expect(revokedHttpRequest.status).toBe(401);

    const logoutRaceSessionIds = [...new Set([
      raceRefreshSession.sid,
      raceProbeSessionId,
      raceLogoutControlSession.sid,
    ])];
    const logoutRaceRows = await readRefreshRows(
      tenantA.id,
      'SELECT id, revoked FROM refresh_tokens WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantA.id, logoutRaceSessionIds],
    );
    expect(logoutRaceRows).toHaveLength(logoutRaceSessionIds.length);
    expect(logoutRaceRows.every((row) => row.revoked)).toBe(true);
    expect(await Promise.all([
      reconnectOutcome(raceRefreshSession.accessToken),
      reconnectOutcome(raceRefreshSession.accessToken, '/funcionarios'),
      reconnectOutcome(raceProbeAccessToken),
      reconnectOutcome(raceProbeAccessToken, '/funcionarios'),
      reconnectOutcome(raceLogoutControlSession.accessToken),
      reconnectOutcome(raceLogoutControlSession.accessToken, '/funcionarios'),
    ])).toEqual([
      'Unauthorized', 'Unauthorized', 'Unauthorized',
      'Unauthorized', 'Unauthorized', 'Unauthorized',
    ]);

    const otherEmployeeSessions = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + raceOtherEmployeeSession.accessToken)
      .set('x-tenant-id', tenantA.id);
    expect(otherEmployeeSessions.status).toBe(200);
    expect(otherEmployeeSessions.body.map((session: { id: string }) => session.id).sort()).toEqual(
      [loginAOtherEmployee.sid, raceOtherEmployeeSession.sid].sort(),
    );
    const otherEmployeeRows = await readRefreshRows(
      tenantA.id,
      'SELECT id, revoked FROM refresh_tokens WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantA.id, [loginAOtherEmployee.sid, raceOtherEmployeeSession.sid]],
    );
    expect(otherEmployeeRows).toHaveLength(2);
    expect(otherEmployeeRows.every((row) => !row.revoked)).toBe(true);
    const tenantBSessionsAfterLogoutAll = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .set('x-tenant-id', tenantB.id);
    expect(tenantBSessionsAfterLogoutAll.status).toBe(200);
    expect(tenantBSessionsAfterLogoutAll.body.map((session: { id: string }) => session.id)).toEqual([
      loginB.sid,
    ]);
    const tenantBRow = await readRefreshRows(
      tenantB.id,
      'SELECT revoked FROM refresh_tokens WHERE tenant_id = $1 AND id = $2',
      [tenantB.id, loginB.sid],
    );
    expect(tenantBRow[0]?.revoked).toBe(false);

    const persistedExpirySession = await login(tenantB);
    // This forces only the persisted refresh-row expiry into the past; it does
    // not certify natural JWT expiry or elapsed access-token TTL behavior.
    const expiredRows = await updateRefreshRows(
      tenantB.id,
      'UPDATE refresh_tokens SET "expiresAt" = NOW() - INTERVAL \'1 second\' WHERE tenant_id = $1 AND id = $2 RETURNING id',
      [tenantB.id, persistedExpirySession.sid],
    );
    expect(expiredRows).toEqual([{ id: persistedExpirySession.sid }]);
    const persistedExpiryState = await readRefreshRows(
      tenantB.id,
      'SELECT id, revoked, "expiresAt" <= NOW() AS expired FROM refresh_tokens WHERE tenant_id = $1 AND id = $2',
      [tenantB.id, persistedExpirySession.sid],
    );
    expect(persistedExpiryState).toEqual([{
      id: persistedExpirySession.sid,
      revoked: false,
      expired: true,
    }]);
    const expiredRefresh = await request(app!.getHttpServer())
      .post('/auth/refresh')
      .set('x-tenant-id', tenantB.id)
      .set('Cookie', persistedExpirySession.refreshCookie)
      .send({});
    expect(expiredRefresh.status).toBe(401);
    const expiredHttpSession = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + persistedExpirySession.accessToken)
      .set('x-tenant-id', tenantB.id);
    expect(expiredHttpSession.status).toBe(401);
    expect(await Promise.all([
      reconnectOutcome(persistedExpirySession.accessToken),
      reconnectOutcome(persistedExpirySession.accessToken, '/funcionarios'),
    ])).toEqual(['Unauthorized', 'Unauthorized']);
  });
});
