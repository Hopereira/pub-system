import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { AppModule } from '../src/app.module';
import { RefreshToken } from '../src/auth/entities/refresh-token.entity';
import { RefreshTokenService } from '../src/auth/refresh-token.service';
import { AuthService } from '../src/auth/auth.service';

const testPassword = '007G-Test-Only-Passphrase!';

function setCookieHeaders(response: request.Response): string[] {
  const raw: unknown = response.headers['set-cookie'];
  if (Array.isArray(raw)) {
    return raw.filter((value): value is string => typeof value === 'string');
  }
  return typeof raw === 'string' ? [raw] : [];
}

function cookiePair(response: request.Response, name: string): string {
  const cookies = setCookieHeaders(response);
  const header = cookies.find((value) => value.startsWith(`${name}=`));
  if (!header) throw new Error(`Cookie ${name} ausente`);
  return header.split(';', 1)[0];
}

describe('Auth multi-sessão (007H, somente dados sintéticos)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let jwtService: JwtService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    dataSource = app.get(DataSource);
    jwtService = app.get(JwtService);
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  }, 30000);

  async function createUser(
    email: string,
    cargo: 'SUPER_ADMIN' | 'GARCOM',
    tenantId: string | null = null,
  ): Promise<string> {
    const hash = await bcrypt.hash(testPassword, 4);
    const result = await dataSource.query(
      `INSERT INTO funcionarios (id, nome, email, senha, cargo, status, tenant_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'ATIVO', $5) RETURNING id`,
      [email.split('@')[0], email, hash, cargo, tenantId],
    );
    return result[0].id;
  }

  async function createTenant(label: string): Promise<string> {
    const suffix = randomUUID().slice(0, 8);
    const result = await dataSource.query(
      `INSERT INTO tenants (id, nome, slug, status)
       VALUES (gen_random_uuid(), $1, $2, 'ATIVO') RETURNING id`,
      [`007G ${label}`, `security-007g-${label}-${suffix}`],
    );
    return result[0].id;
  }

  function login(email: string, tenantId?: string): request.Test {
    const call = request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, senha: testPassword });
    if (tenantId) call.set('x-tenant-id', tenantId);
    return call;
  }

  function refresh(cookie: string, tenantId?: string): request.Test {
    const call = request(app.getHttpServer()).post('/auth/refresh').set('Cookie', cookie);
    if (tenantId) call.set('x-tenant-id', tenantId);
    return call;
  }

  function listSessions(accessToken: string): request.Test {
    return request(app.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  it('define cookies httpOnly e lista somente sessões do usuário autenticado', async () => {
    const suffix = randomUUID();
    const emailA = `admin-a-${suffix}@007g.local.test`;
    const emailB = `admin-b-${suffix}@007g.local.test`;
    await createUser(emailA, 'SUPER_ADMIN');
    await createUser(emailB, 'SUPER_ADMIN');

    const sessionA1 = await login(emailA).expect(201);
    const sessionA2 = await login(emailA).expect(201);
    const sessionB = await login(emailB).expect(201);

    expect(sessionA1.body.refresh_token).toBeUndefined();
    expect(sessionA1.body.tenant_id).toBeNull();
    const setCookies = setCookieHeaders(sessionA1);
    expect(
      setCookies.some(
        (cookie) => cookie.startsWith('refresh_token=') && /HttpOnly/i.test(cookie),
      ),
    ).toBe(true);
    expect(
      setCookies.some(
        (cookie) => cookie.startsWith('access_token=') && /HttpOnly/i.test(cookie),
      ),
    ).toBe(true);

    const cookieA2 = cookiePair(sessionA2, 'refresh_token').split('=')[1];
    const refreshA2 = await dataSource.getRepository(RefreshToken).findOne({ where: { token: cookieA2 } });
    expect(refreshA2).toBeDefined();

    const sessionsA = await listSessions(sessionA1.body.access_token).expect(200);
    const sessionsB = await listSessions(sessionB.body.access_token).expect(200);
    const idsA = new Set((sessionsA.body as Array<{ id: string }>).map((session) => session.id));
    const idsB = new Set((sessionsB.body as Array<{ id: string }>).map((session) => session.id));

    expect(idsA.size).toBe(2);
    expect(idsA.has(refreshA2!.id)).toBe(true);
    expect(idsB.size).toBe(1);
    expect([...idsA].some((id) => idsB.has(id))).toBe(false);
  });

  it('logout-all revoga as sessões do usuário sem revogar outro usuário', async () => {
    const suffix = randomUUID();
    const emailA = `logout-a-${suffix}@007g.local.test`;
    const emailB = `logout-b-${suffix}@007g.local.test`;
    await createUser(emailA, 'SUPER_ADMIN');
    await createUser(emailB, 'SUPER_ADMIN');

    const sessionA = await login(emailA).expect(201);
    const sessionB = await login(emailB).expect(201);
    await request(app.getHttpServer())
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${sessionA.body.access_token}`)
      .expect(201);

    await refresh(cookiePair(sessionA, 'refresh_token')).expect(401);
    await refresh(cookiePair(sessionB, 'refresh_token')).expect(201);
  });

  it('logout revoga uma sessão, preserva outra e refresh rotaciona o token', async () => {
    const email = `logout-one-${randomUUID()}@007g.local.test`;
    await createUser(email, 'SUPER_ADMIN');

    const sessionA = await login(email).expect(201);
    const sessionB = await login(email).expect(201);
    const cookieA = cookiePair(sessionA, 'refresh_token');
    const cookieB = cookiePair(sessionB, 'refresh_token');

    const logout = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${sessionA.body.access_token}`)
      .set('Cookie', cookieA)
      .expect(201);
    const cleared = setCookieHeaders(logout);
    expect(
      cleared.some(
        (cookie) =>
          cookie.startsWith('refresh_token=') && /Expires=Thu, 01 Jan 1970/i.test(cookie),
      ),
    ).toBe(true);
    expect(
      cleared.some(
        (cookie) =>
          cookie.startsWith('access_token=') && /Expires=Thu, 01 Jan 1970/i.test(cookie),
      ),
    ).toBe(true);

    await refresh(cookieA).expect(401);
    const rotated = await refresh(cookieB).expect(201);
    const cookieBRotated = cookiePair(rotated, 'refresh_token');
    await refresh(cookieB).expect(401);
    await refresh(cookieBRotated).expect(201);
  });

  it('isola login e refresh entre tenants e vincula o JWT ao tenant resolvido', async () => {
    const tenantA = await createTenant('a');
    const tenantB = await createTenant('b');
    const suffix = randomUUID();
    const emailA = `staff-a-${suffix}@007g.local.test`;
    const emailB = `staff-b-${suffix}@007g.local.test`;
    await createUser(emailA, 'GARCOM', tenantA);
    await createUser(emailB, 'GARCOM', tenantB);

    const loginA = await login(emailA, tenantA).expect(201);
    const loginB = await login(emailB, tenantB).expect(201);
    expect(loginA.body.tenant_id).toBe(tenantA);
    expect(loginB.body.tenant_id).toBe(tenantB);
    expect(loginA.body.user.id).not.toBe(loginB.body.user.id);
    expect(jwtService.verify(loginA.body.access_token).tenantId).toBe(tenantA);
    expect(jwtService.verify(loginB.body.access_token).tenantId).toBe(tenantB);

    await login(emailA, tenantB).expect(401);
    await login(emailB, tenantA).expect(401);
    await refresh(cookiePair(loginA, 'refresh_token'), tenantB).expect(403);
    const refreshedA = await refresh(cookiePair(loginA, 'refresh_token'), tenantA).expect(201);
    expect(refreshedA.body.tenant_id).toBe(tenantA);
  });

  it('rejeita refresh inválido ou expirado e access token expirado', async () => {
    const email = `expired-${randomUUID()}@007g.local.test`;
    await createUser(email, 'SUPER_ADMIN');
    await refresh('refresh_token=not-a-real-token').expect(401);

    const session = await login(email).expect(201);
    const refreshToken = cookiePair(session, 'refresh_token').split('=')[1];
    await dataSource.getRepository(RefreshToken).update(
      { token: refreshToken },
      { expiresAt: new Date(Date.now() - 60_000) },
    );
    await refresh(cookiePair(session, 'refresh_token')).expect(401);

    const expiredAccess = jwtService.sign(
      { sub: session.body.user.id, cargo: 'SUPER_ADMIN', tenantId: null },
      { expiresIn: '-1s' },
    );
    await listSessions(expiredAccess).expect(401);
    await listSessions('not-a-valid-jwt').expect(401);
  });

  it('não permite que o logout autenticado como A revogue o refresh cookie de B', async () => {
    const suffix = randomUUID();
    const emailA = `cross-logout-a-${suffix}@007h.local.test`;
    const emailB = `cross-logout-b-${suffix}@007h.local.test`;
    await createUser(emailA, 'SUPER_ADMIN');
    await createUser(emailB, 'SUPER_ADMIN');

    const sessionA = await login(emailA).expect(201);
    const sessionB = await login(emailB).expect(201);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${sessionA.body.access_token}`)
      .set('Cookie', cookiePair(sessionB, 'refresh_token'))
      .expect(201);

    await refresh(cookiePair(sessionB, 'refresh_token')).expect(201);
  });

  it('nega revogação individual de sessão alheia e preserva o refresh token do proprietário', async () => {
    const suffix = randomUUID();
    const emailA = `cross-revoke-a-${suffix}@007h.local.test`;
    const emailB = `cross-revoke-b-${suffix}@007h.local.test`;
    await createUser(emailA, 'SUPER_ADMIN');
    await createUser(emailB, 'SUPER_ADMIN');

    const sessionA = await login(emailA).expect(201);
    const sessionB = await login(emailB).expect(201);
    const tokenB = cookiePair(sessionB, 'refresh_token').split('=')[1];
    const recordB = await dataSource.getRepository(RefreshToken).findOne({ where: { token: tokenB } });
    expect(recordB).toBeDefined();

    await request(app.getHttpServer())
      .delete(`/auth/sessions/${recordB!.id}`)
      .set('Authorization', `Bearer ${sessionA.body.access_token}`)
      .expect(404);
    await refresh(cookiePair(sessionB, 'refresh_token')).expect(201);
  });

  it('rejeita sub ausente ou inválido antes de consultar ou revogar sessões', async () => {
    const email = `invalid-sub-${randomUUID()}@007h.local.test`;
    const userId = await createUser(email, 'SUPER_ADMIN');
    const session = await login(email).expect(201);
    const token = cookiePair(session, 'refresh_token').split('=')[1];
    const record = await dataSource.getRepository(RefreshToken).findOne({ where: { token } });
    expect(record).toBeDefined();

    const sessionQuery = jest.spyOn(RefreshTokenService.prototype, 'getUserActiveSessions');
    const revokeOne = jest.spyOn(RefreshTokenService.prototype, 'revokeSessionById');
    const logoutAll = jest.spyOn(AuthService.prototype, 'logoutAll');
    const tokens = [
      jwtService.sign({ cargo: 'SUPER_ADMIN', tenantId: null }),
      jwtService.sign({ sub: 'not-a-uuid', cargo: 'SUPER_ADMIN', tenantId: null }),
    ];

    for (const accessToken of tokens) {
      await listSessions(accessToken).expect(401);
      await request(app.getHttpServer())
        .post('/auth/logout-all')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .delete(`/auth/sessions/${record!.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
    }

    expect(sessionQuery).not.toHaveBeenCalled();
    expect(revokeOne).not.toHaveBeenCalled();
    expect(logoutAll).not.toHaveBeenCalled();
    await refresh(cookiePair(session, 'refresh_token')).expect(201);
    expect(userId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('isola listagem e revogação de sessões entre tenants distintos', async () => {
    const tenantA = await createTenant('session-a');
    const tenantB = await createTenant('session-b');
    const suffix = randomUUID();
    const emailA = `tenant-session-a-${suffix}@007h.local.test`;
    const emailB = `tenant-session-b-${suffix}@007h.local.test`;
    const userA = await createUser(emailA, 'GARCOM', tenantA);
    const userB = await createUser(emailB, 'GARCOM', tenantB);

    const sessionA = await login(emailA, tenantA).expect(201);
    const sessionB = await login(emailB, tenantB).expect(201);
    const tokenA = cookiePair(sessionA, 'refresh_token').split('=')[1];
    const tokenB = cookiePair(sessionB, 'refresh_token').split('=')[1];
    const recordA = await dataSource.getRepository(RefreshToken).findOne({ where: { token: tokenA } });
    const recordB = await dataSource.getRepository(RefreshToken).findOne({ where: { token: tokenB } });
    expect(recordA).toBeDefined();
    expect(recordB).toBeDefined();

    const sessionsA = await listSessions(sessionA.body.access_token).expect(200);
    const sessionsB = await listSessions(sessionB.body.access_token).expect(200);
    expect((sessionsA.body as Array<{ id: string }>).map((row) => row.id)).toEqual([recordA!.id]);
    expect((sessionsB.body as Array<{ id: string }>).map((row) => row.id)).toEqual([recordB!.id]);

    await request(app.getHttpServer())
      .delete(`/auth/sessions/${recordB!.id}`)
      .set('Authorization', `Bearer ${sessionA.body.access_token}`)
      .expect(404);
    await refresh(cookiePair(sessionA, 'refresh_token')).expect(201);
    await refresh(cookiePair(sessionB, 'refresh_token')).expect(201);
    expect(userA).not.toBe(userB);
  });
});
