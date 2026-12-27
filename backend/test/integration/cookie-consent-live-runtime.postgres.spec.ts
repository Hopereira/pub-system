import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DataSource, QueryRunner } from 'typeorm';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../../src/auth/strategies/jwt.strategy';
import { RefreshTokenService } from '../../src/auth/refresh-token.service';
import { TenantContextService } from '../../src/common/tenant/tenant-context.service';
import { EnableCookiePreferencesTenantRls1797379300000 } from '../../src/database/migrations/1797379300000-EnableCookiePreferencesTenantRls';
import { grantRuntimeApplicationTablePrivileges } from '../../src/database/runtime-role-privileges';
import { CookieConsentController } from '../../src/modulos/legal/cookie-consent.controller';
import { LegalService } from '../../src/modulos/legal/legal.service';
import { assertSafeTestDatabase } from '../helpers/assert-safe-test-database';

const JWT_SECRET = 'op44-cookie-consent-live-runtime-synthetic-test-secret';

function createDataSource(username: string, password: string | undefined, database: string): DataSource {
  assertSafeTestDatabase({
    nodeEnv: process.env.NODE_ENV,
    host: process.env.DB_HOST,
    database,
    databaseUrl: process.env.DATABASE_URL,
    allowedHosts: ['localhost', '127.0.0.1', 'pubsystem-op44-02-pg'],
  });
  if (!database.endsWith('_test')) {
    throw new Error('This proof requires a disposable PostgreSQL database ending with _test.');
  }
  return new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
    username,
    password,
    database,
    ssl: false,
    synchronize: false,
    logging: false,
    extra: { max: 2 },
  });
}

function quotedIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('cookie consent HTTP route with the restricted runtime role', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const runId = randomUUID().replace(/-/g, '');
  const isolatedDatabase = `op44_cookie_http_${runId}_test`;
  const runtimeRole = `op44_cookie_http_${runId}`;
  const runtimePassword = randomUUID();
  let sourceDataSource: DataSource;
  let setupDataSource: DataSource;
  let runtimeDataSource: DataSource;
  let app: INestApplication;
  let appRef: TestingModule;
  let runtimeRoleCreated = false;
  let isolatedDatabaseCreated = false;
  let tableCreated = false;

  beforeAll(async () => {
    sourceDataSource = createDataSource(process.env.DB_USER!, process.env.DB_PASSWORD, process.env.DB_DATABASE!);
    await sourceDataSource.initialize();
    const [roleState] = await sourceDataSource.query(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
    );
    if (!roleState?.rolsuper) throw new Error('Synthetic setup role must be superuser.');

    await sourceDataSource.query(`CREATE DATABASE ${quotedIdentifier(isolatedDatabase)}`);
    isolatedDatabaseCreated = true;
    setupDataSource = createDataSource(process.env.DB_USER!, process.env.DB_PASSWORD, isolatedDatabase);
    await setupDataSource.initialize();
    await setupDataSource.query(`
      CREATE TABLE public.cookie_preferences (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        tenant_id uuid,
        user_id uuid,
        session_id varchar(255),
        essential boolean NOT NULL DEFAULT true,
        functional boolean NOT NULL DEFAULT false,
        analytics boolean NOT NULL DEFAULT false,
        marketing boolean NOT NULL DEFAULT false,
        consent_version varchar(20) NOT NULL DEFAULT '1.0',
        ip_address varchar(45),
        created_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT pk_cookie_preferences PRIMARY KEY (id)
      )
    `);
    tableCreated = true;
    const migrationRunner = setupDataSource.createQueryRunner();
    await migrationRunner.connect();
    try {
      await migrationRunner.startTransaction();
      await new EnableCookiePreferencesTenantRls1797379300000().up(migrationRunner);
      await migrationRunner.commitTransaction();
    } finally {
      if (migrationRunner.isTransactionActive) await migrationRunner.rollbackTransaction();
      await migrationRunner.release();
    }

    await setupDataSource.query(
      `CREATE ROLE ${quotedIdentifier(runtimeRole)} LOGIN PASSWORD '${runtimePassword}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`,
    );
    runtimeRoleCreated = true;
    await setupDataSource.query(`GRANT CONNECT ON DATABASE ${quotedIdentifier(isolatedDatabase)} TO ${quotedIdentifier(runtimeRole)}`);
    await setupDataSource.query(`GRANT USAGE ON SCHEMA public TO ${quotedIdentifier(runtimeRole)}`);
    await grantRuntimeApplicationTablePrivileges(setupDataSource, runtimeRole);
    runtimeDataSource = createDataSource(runtimeRole, runtimePassword, isolatedDatabase);
    await runtimeDataSource.initialize();
    const refreshTokenService = { isActiveAccessSession: jest.fn().mockResolvedValue(true) };

    appRef = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: JWT_SECRET })],
      controllers: [CookieConsentController],
      providers: [
        LegalService,
        JwtAuthGuard,
        JwtStrategy,
        { provide: DataSource, useValue: runtimeDataSource },
        { provide: ConfigService, useValue: { getOrThrow: () => JWT_SECRET } },
        { provide: RefreshTokenService, useValue: refreshTokenService },
        { provide: TenantContextService, useValue: { getTenantIdOrNull: () => null } },
      ],
    }).compile();
    app = appRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
    if (runtimeDataSource?.isInitialized) await runtimeDataSource.destroy();
    if (setupDataSource?.isInitialized && tableCreated) {
      const migrationRunner = setupDataSource.createQueryRunner();
      await migrationRunner.connect();
      try {
        await migrationRunner.startTransaction();
        await new EnableCookiePreferencesTenantRls1797379300000().down(migrationRunner);
        await migrationRunner.commitTransaction();
      } finally {
        if (migrationRunner.isTransactionActive) await migrationRunner.rollbackTransaction();
        await migrationRunner.release();
      }
      await setupDataSource.query('DROP TABLE public.cookie_preferences');
    }
    if (setupDataSource?.isInitialized) {
      if (runtimeRoleCreated) await setupDataSource.query(`DROP OWNED BY ${quotedIdentifier(runtimeRole)}`);
      await setupDataSource.destroy();
    }
    if (sourceDataSource?.isInitialized && isolatedDatabaseCreated) {
      if (runtimeRoleCreated) await sourceDataSource.query(`DROP ROLE IF EXISTS ${quotedIdentifier(runtimeRole)}`);
      await sourceDataSource.query(`DROP DATABASE IF EXISTS ${quotedIdentifier(isolatedDatabase)} WITH (FORCE)`);
    }
    if (sourceDataSource?.isInitialized) await sourceDataSource.destroy();
  }, 60000);

  it('authenticates, appends consent through LegalService, and reads it under tenant RLS', async () => {
    const jwt = app.get(JwtService).sign({
      sub: userA,
      sid: '00000000-0000-4000-8000-000000000001',
      tenantId: tenantA,
      cargo: 'ADMIN',
      email: 'cookie-test@example.invalid',
    });

    await request(app.getHttpServer())
      .post('/legal/cookie-consent')
      .send({ essential: true, functional: true, analytics: false, marketing: false, consentVersion: '1.0' })
      .expect(401);

    const response = await request(app.getHttpServer())
      .post('/legal/cookie-consent')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ essential: true, functional: true, analytics: false, marketing: true, consentVersion: '1.0' })
      .expect(201);

    expect(appRef.get(RefreshTokenService).isActiveAccessSession).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      userA,
      tenantA,
    );

    expect(response.body).toMatchObject({
      tenant_id: tenantA,
      user_id: userA,
      session_id: null,
      essential: true,
      functional: true,
      analytics: false,
      marketing: true,
      consent_version: '1.0',
    });

    const runner: QueryRunner = runtimeDataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
      const fromTenantB = await runner.query(
        'SELECT id FROM public.cookie_preferences WHERE id = $1',
        [response.body.id],
      );
      expect(fromTenantB).toHaveLength(0);
      await runner.commitTransaction();

      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      const fromTenantA = await runner.query(
        'SELECT tenant_id, user_id, session_id, consent_version FROM public.cookie_preferences WHERE id = $1',
        [response.body.id],
      );
      expect(fromTenantA).toEqual([expect.objectContaining({
        tenant_id: tenantA,
        user_id: userA,
        session_id: null,
        consent_version: '1.0',
      })]);
      await runner.commitTransaction();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
