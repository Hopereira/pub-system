import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { RedisIoAdapter } from '../src/common/adapters/redis-io.adapter';
import * as cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { io, Socket } from 'socket.io-client';
import { randomBytes, randomUUID } from 'crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RefreshTokenService } from '../src/auth/refresh-token.service';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

type TenantFixture = {
  id: string;
  employeeId: string;
  email: string;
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
  let ownerClient: Client | undefined;
  let socketA: Socket | undefined;
  let socketB: Socket | undefined;
  let expiringSocket: Socket | undefined;
  let socketAdapter: RedisIoAdapter | undefined;
  let appJwtService: JwtService | undefined;
  let runtimeDataSource: DataSource | undefined;
  let tenantA: TenantFixture;
  let tenantAOtherEmployee: TenantFixture;
  let tenantB: TenantFixture;
  let syntheticPassword: string;
  let appPort: number;
  let apiUrl: string;

  const requiredEnv = (name: string): string => {
    const value = process.env[name]?.trim();
    if (!value) throw new Error('Missing OP41 synthetic setting: ' + name);
    return value;
  };

  const quoteIdentifier = (value: string): string => '"' + value.replace(/"/g, '""') + '"';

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

  const connectSocket = (token: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const socket = io(apiUrl, {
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

  const reconnectRejected = (token: string): Promise<boolean> =>
    new Promise((resolve, reject) => {
      const socket = io(apiUrl, {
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
        resolve(false);
      });
      socket.once('connect_error', () => {
        clearTimeout(timer);
        socket.close();
        resolve(true);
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

  beforeAll(async () => {
    const host = requiredEnv('OP41_AUTH_PG_HOST');
    const dbPort = Number(requiredEnv('OP41_AUTH_PG_PORT'));
    const database = requiredEnv('OP41_AUTH_DB_NAME');
    const ownerUser = requiredEnv('OP41_AUTH_OWNER_USER');
    const ownerPassword = requiredEnv('OP41_AUTH_OWNER_PASSWORD');
    const redisHost = requiredEnv('OP41_AUTH_REDIS_HOST');
    const redisPort = Number(requiredEnv('OP41_AUTH_REDIS_PORT'));
    appPort = Number(requiredEnv('OP41_AUTH_API_PORT'));

    if (host !== '127.0.0.1' || redisHost !== '127.0.0.1') {
      throw new Error('Synthetic Auth harness accepts loopback database and Redis only');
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
      allowedHosts: ['127.0.0.1'],
    });

    const runKey = randomUUID().replace(/-/g, '').slice(0, 16);
    const precreatedRuntimeRole = process.env.OP41_AUTH_RUNTIME_ROLE_PRECREATED === '1';
    const runtimeUser = precreatedRuntimeRole
      ? requiredEnv('OP41_AUTH_RUNTIME_USER')
      : 'op41_rt_' + runKey;
    const runtimePassword = precreatedRuntimeRole
      ? requiredEnv('OP41_AUTH_RUNTIME_PASSWORD')
      : randomBytes(36).toString('base64url');
    if (precreatedRuntimeRole && !/^op41_rt_[a-z0-9_]+$/i.test(runtimeUser)) {
      throw new Error('Synthetic precreated runtime role has an unexpected name');
    }
    syntheticPassword = randomBytes(24).toString('base64url');

    ownerClient = new Client({
      host,
      port: dbPort,
      user: ownerUser,
      password: ownerPassword,
      database,
      connectionTimeoutMillis: 5_000,
    });
    await ownerClient.connect();

    const databaseCheck = await ownerClient.query('SELECT current_database() AS name');
    if (databaseCheck.rows[0]?.name !== database) {
      throw new Error('Synthetic owner connection reached an unexpected database');
    }
    if (process.env.OP41_AUTH_OWNER_ROLE_RESTRICTED === '1') {
      const fixtureIdentity = await ownerClient.query(
        'SELECT current_user AS name, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
      );
      if (
        fixtureIdentity.rows[0]?.name !== ownerUser ||
        fixtureIdentity.rows[0]?.rolsuper !== false ||
        fixtureIdentity.rows[0]?.rolcreatedb !== false ||
        fixtureIdentity.rows[0]?.rolcreaterole !== false ||
        fixtureIdentity.rows[0]?.rolbypassrls !== false
      ) {
        throw new Error('Synthetic fixture owner must remain restricted and NOBYPASSRLS');
      }
    }

    if (!precreatedRuntimeRole) {
      const createRole = await ownerClient.query(
        'SELECT format($1::text, $2::text, $3::text) AS statement',
        ['CREATE ROLE %I LOGIN PASSWORD %L', runtimeUser, runtimePassword],
      );
      const createRoleStatement = createRole.rows[0]?.statement;
      if (
        typeof createRoleStatement !== 'string' ||
        !createRoleStatement.startsWith('CREATE ROLE op41_rt_') ||
        !createRoleStatement.includes(' LOGIN PASSWORD ')
      ) {
        throw new Error('Synthetic runtime-role statement has an unexpected shape');
      }
      await ownerClient.query(createRoleStatement);
      await ownerClient.query(
        'GRANT CONNECT ON DATABASE ' + quoteIdentifier(database) + ' TO ' + quoteIdentifier(runtimeUser),
      );
      await ownerClient.query(
        'GRANT USAGE ON SCHEMA public TO ' + quoteIdentifier(runtimeUser),
      );
      await ownerClient.query(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ' + quoteIdentifier(runtimeUser),
      );
      await ownerClient.query(
        'GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ' + quoteIdentifier(runtimeUser),
      );
    } else {
      const runtimeGrants = await ownerClient.query(
        `SELECT has_database_privilege($1, current_database(), 'CONNECT') AS can_connect,
                has_schema_privilege($1, 'public', 'USAGE') AS can_use_schema,
                has_table_privilege($1, 'tenants', 'SELECT') AS can_read_tenants,
                has_table_privilege($1, 'tenants', 'INSERT') AS can_seed_tenants`,
        [runtimeUser],
      );
      if (
        runtimeGrants.rows[0]?.can_connect !== true ||
        runtimeGrants.rows[0]?.can_use_schema !== true ||
        runtimeGrants.rows[0]?.can_read_tenants !== true ||
        runtimeGrants.rows[0]?.can_seed_tenants !== true
      ) {
        throw new Error('Precreated synthetic runtime role lacks required database grants');
      }
    }

    const roleFlags = await ownerClient.query(
      'SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = $1',
      [runtimeUser],
    );
    if (
      roleFlags.rows.length !== 1 ||
      roleFlags.rows[0].rolsuper ||
      roleFlags.rows[0].rolcreatedb ||
      roleFlags.rows[0].rolcreaterole ||
      roleFlags.rows[0].rolbypassrls
    ) {
      throw new Error('Synthetic AppModule role must remain non-owner and unprivileged');
    }

    const suffix = runKey;
    const tenantAResult = await ownerClient.query(
      'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
      ['Synthetic Auth A ' + suffix, 'op41-auth-a-' + suffix, 'PRO', 'ATIVO'],
    );
    const tenantBResult = await ownerClient.query(
      'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
      ['Synthetic Auth B ' + suffix, 'op41-auth-b-' + suffix, 'PRO', 'ATIVO'],
    );
    const tenantAId = tenantAResult.rows[0].id as string;
    const tenantBId = tenantBResult.rows[0].id as string;
    const emailA = 'op41-auth-a-' + suffix + '@example.invalid';
    const emailAOtherEmployee = 'op41-auth-a-peer-' + suffix + '@example.invalid';
    const emailB = 'op41-auth-b-' + suffix + '@example.invalid';
    const passwordHash = await bcrypt.hash(syntheticPassword, 10);

    const employeeAResult = await ownerClient.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM A', emailA, passwordHash, 'GARCOM', 'ATIVO', tenantAId],
    );
    const employeeAOtherResult = await ownerClient.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM A peer', emailAOtherEmployee, passwordHash, 'GARCOM', 'ATIVO', tenantAId],
    );
    const employeeBResult = await ownerClient.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM B', emailB, passwordHash, 'GARCOM', 'ATIVO', tenantBId],
    );
    tenantA = { id: tenantAId, employeeId: employeeAResult.rows[0].id, email: emailA };
    tenantAOtherEmployee = {
      id: tenantAId,
      employeeId: employeeAOtherResult.rows[0].id,
      email: emailAOtherEmployee,
    };
    tenantB = { id: tenantBId, employeeId: employeeBResult.rows[0].id, email: emailB };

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
      'SELECT current_user AS name, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    if (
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
    try {
      if (app) await app.close();
    } finally {
      try {
        if (socketAdapter) await socketAdapter.closeRedisClients();
      } finally {
        if (ownerClient) await ownerClient.end();
      }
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

    const initialRows = await ownerClient!.query(
      'SELECT id, revoked, tenant_id, "expiresAt" FROM refresh_tokens WHERE id = ANY($1::uuid[])',
      [[loginA.sid, loginB.sid]],
    );
    expect(initialRows.rows).toHaveLength(2);
    expect(initialRows.rows.find((row) => row.id === loginA.sid)).toMatchObject({
      id: loginA.sid,
      revoked: false,
      tenant_id: tenantA.id,
    });
    expect(initialRows.rows.find((row) => row.id === loginB.sid)).toMatchObject({
      id: loginB.sid,
      revoked: false,
      tenant_id: tenantB.id,
    });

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

    const rotatedRows = await ownerClient!.query(
      'SELECT id, revoked, tenant_id, "expiresAt" FROM refresh_tokens WHERE id = ANY($1::uuid[])',
      [[loginA.sid, rotatedSid]],
    );
    expect(rotatedRows.rows.find((row) => row.id === loginA.sid)?.revoked).toBe(true);
    expect(rotatedRows.rows.find((row) => row.id === rotatedSid)).toMatchObject({
      id: rotatedSid,
      revoked: false,
      tenant_id: tenantA.id,
    });
    expect(
      new Date(rotatedRows.rows.find((row) => row.id === rotatedSid).expiresAt).getTime(),
    ).toBeGreaterThan(Date.now());
    const activeTenantRefreshRows = await ownerClient!.query(
      'SELECT id FROM refresh_tokens WHERE tenant_id = $1 AND revoked = false AND "expiresAt" > NOW()',
      [tenantA.id],
    );
    expect(activeTenantRefreshRows.rows).toEqual([{ id: rotatedSid }]);

    socketA = await connectSocket(rotatedAccessToken);
    socketB = await connectSocket(loginB.accessToken);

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

    const waitBCheckout = waitForEvent<CheckoutEvent>(socketB, 'funcionario_check_out');
    const checkOutB = await request(app!.getHttpServer())
      .post('/turnos/check-out')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .send({ funcionarioId: tenantA.employeeId });
    expect(checkOutB.status).toBe(200);
    expect(checkOutB.body.funcionarioId).toBe(tenantB.employeeId);
    expect((await waitBCheckout).funcionarioId).toBe(tenantB.employeeId);
    await new Promise((resolve) => setTimeout(resolve, 250));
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
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(checkoutCountA).toBe(1);
    expect(checkoutCountB).toBe(1);

    const connectedSocketA = socketA!;
    const logoutDisconnect = waitForDisconnect(connectedSocketA);
    const logout = await request(app!.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', 'Bearer ' + rotatedAccessToken)
      .send({});
    expect(successful(logout.status)).toBe(true);
    await logoutDisconnect;
    expect(connectedSocketA.connected).toBe(false);

    const revokedRow = await ownerClient!.query(
      'SELECT revoked FROM refresh_tokens WHERE id = $1',
      [rotatedSid],
    );
    expect(revokedRow.rows[0]?.revoked).toBe(true);
    expect(await reconnectRejected(rotatedAccessToken)).toBe(true);
    expect(socketB.connected).toBe(true);

    const raceRefreshSession = await login(tenantA);
    const raceLogoutControlSession = await login(tenantA);
    const raceOtherEmployeeSession = await login(tenantAOtherEmployee);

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
    const raceProbeAccessToken =
      successful(raceRefresh.status) && typeof raceRefresh.body.access_token === 'string'
        ? raceRefresh.body.access_token as string
        : raceRefreshSession.accessToken;
    const raceProbeSessionId = readSid(raceProbeAccessToken);
    const revokedHttpRequest = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + raceProbeAccessToken);
    expect(revokedHttpRequest.status).toBe(401);

    const logoutRaceSessionIds = [...new Set([
      raceRefreshSession.sid,
      raceProbeSessionId,
      raceLogoutControlSession.sid,
    ])];
    const logoutRaceRows = await ownerClient!.query(
      'SELECT id, revoked FROM refresh_tokens WHERE id = ANY($1::uuid[])',
      [logoutRaceSessionIds],
    );
    expect(logoutRaceRows.rows).toHaveLength(logoutRaceSessionIds.length);
    expect(logoutRaceRows.rows.every((row) => row.revoked)).toBe(true);
    expect(await reconnectRejected(raceProbeAccessToken)).toBe(true);

    const otherEmployeeSessions = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + raceOtherEmployeeSession.accessToken)
      .set('x-tenant-id', tenantA.id);
    expect(otherEmployeeSessions.status).toBe(200);
    expect(otherEmployeeSessions.body.map((session: { id: string }) => session.id).sort()).toEqual(
      [loginAOtherEmployee.sid, raceOtherEmployeeSession.sid].sort(),
    );
    const otherEmployeeRows = await ownerClient!.query(
      'SELECT id, revoked FROM refresh_tokens WHERE id = ANY($1::uuid[])',
      [[loginAOtherEmployee.sid, raceOtherEmployeeSession.sid]],
    );
    expect(otherEmployeeRows.rows).toHaveLength(2);
    expect(otherEmployeeRows.rows.every((row) => !row.revoked)).toBe(true);
    const tenantBSessionsAfterLogoutAll = await request(app!.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', 'Bearer ' + loginB.accessToken)
      .set('x-tenant-id', tenantB.id);
    expect(tenantBSessionsAfterLogoutAll.status).toBe(200);
    expect(tenantBSessionsAfterLogoutAll.body.map((session: { id: string }) => session.id)).toEqual([
      loginB.sid,
    ]);
    const tenantBRow = await ownerClient!.query(
      'SELECT revoked FROM refresh_tokens WHERE id = $1',
      [loginB.sid],
    );
    expect(tenantBRow.rows[0]?.revoked).toBe(false);
  });
});
