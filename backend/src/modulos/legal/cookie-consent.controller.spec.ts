import { BadRequestException, ForbiddenException, INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy';
import { RefreshTokenService } from '../../auth/refresh-token.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { LegalService } from './legal.service';
import { CookieConsentController } from './cookie-consent.controller';
import { RecordCookieConsentDto } from './dto/record-cookie-consent.dto';

describe('CookieConsentController', () => {
  const legalService = { recordCookieConsent: jest.fn(), getLatestCookieConsent: jest.fn() };
  const tenantContext = { getTenantIdOrNull: jest.fn() };
  let controller: CookieConsentController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new CookieConsentController(legalService as any, tenantContext as any);
  });

  it('records account identity from the authenticated request and ignores submitted identity', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-a');
    legalService.recordCookieConsent.mockResolvedValue({ id: 'consent-a', session_id: null });

    await controller.record(
      {
        essential: true,
        functional: true,
        analytics: false,
        marketing: false,
        consentVersion: '1.0',
        tenantId: 'tenant-b',
        userId: 'user-b',
        sessionId: 'client-session',
      } as any,
      {
        user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' },
        headers: { 'x-forwarded-for': '192.0.2.15, 10.0.0.2' },
        ip: '127.0.0.1',
      } as any,
    );

    expect(legalService.recordCookieConsent).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      userId: 'user-a',
      essential: true,
      functional: true,
      analytics: false,
      marketing: false,
      consentVersion: '1.0',
      ipAddress: null,
    });
  });

  it('loads account consent using only authenticated user and tenant identity', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-a');
    legalService.getLatestCookieConsent.mockResolvedValue({ user_id: 'user-a', tenant_id: 'tenant-a' });

    await expect(controller.latest({
      user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' },
    } as any)).resolves.toEqual({ user_id: 'user-a', tenant_id: 'tenant-a' });

    expect(legalService.getLatestCookieConsent).toHaveBeenCalledWith({ tenantId: 'tenant-a', userId: 'user-a' });
  });

  it('does not persist spoofed, malformed, or overlong request IP values', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-a');

    await controller.record(
      {
        essential: true,
        functional: false,
        analytics: false,
        marketing: false,
        consentVersion: '1.0',
      },
      {
        user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' },
        headers: { 'x-forwarded-for': '198.51.100.66, invalid-ip' },
        ip: 'this-is-not-an-ip-and-is-longer-than-45-characters',
      } as any,
    );

    expect(legalService.recordCookieConsent).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-a',
      userId: 'user-a',
      ipAddress: null,
    }));
  });

  it('rejects a tenant-context mismatch and super admin identities', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-b');
    await expect(controller.record(
      { essential: true, functional: false, analytics: false, marketing: false, consentVersion: '1.0' },
      { user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' }, headers: {}, ip: null } as any,
    )).rejects.toThrow(ForbiddenException);

    tenantContext.getTenantIdOrNull.mockReturnValue(null);
    await expect(controller.record(
      { essential: true, functional: false, analytics: false, marketing: false, consentVersion: '1.0' },
      { user: { id: 'root', tenantId: null, cargo: 'SUPER_ADMIN' }, headers: {}, ip: null } as any,
    )).rejects.toThrow(ForbiddenException);
    expect(legalService.recordCookieConsent).not.toHaveBeenCalled();
  });

  it('rejects unsupported flags, versions, and client identity fields through the runtime validation pipe', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
    const bodyMetadata = { type: 'body', metatype: RecordCookieConsentDto, data: undefined } as any;
    const base = {
      essential: true,
      functional: false,
      analytics: false,
      marketing: false,
      consentVersion: '1.0',
    };

    await expect(pipe.transform({ ...base, consentVersion: '2.0' }, bodyMetadata))
      .rejects.toThrow(BadRequestException);
    await expect(pipe.transform({ ...base, analytics: 'false' }, bodyMetadata))
      .rejects.toThrow(BadRequestException);
    await expect(pipe.transform({ ...base, essential: false }, bodyMetadata))
      .rejects.toThrow(BadRequestException);
    await expect(pipe.transform({ ...base, tenantId: 'tenant-b' }, bodyMetadata))
      .rejects.toThrow(BadRequestException);
  });
});

describe('CookieConsentController authenticated HTTP tenant boundary', () => {
  const JWT_SECRET = 'synthetic-cookie-consent-http-test-secret';
  const tenantA = '973941fc-079f-4f3c-ad16-0bc0d7a3a5e1';
  const tenantB = '973941fc-079f-4f3c-ad16-0bc0d7a3a5e2';
  const userA = '973941fc-079f-4f3c-ad16-0bc0d7a3a5e3';
  const sessionId = '973941fc-079f-4f3c-ad16-0bc0d7a3a5e4';
  const isActiveAccessSession = jest.fn().mockResolvedValue(true);
  const recordCookieConsent = jest.fn().mockResolvedValue({ id: 'synthetic-consent' });
  const getLatestCookieConsent = jest.fn().mockResolvedValue(null);
  const getTenantIdOrNull = jest.fn();
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: JWT_SECRET })],
      controllers: [CookieConsentController],
      providers: [
        JwtAuthGuard,
        JwtStrategy,
        { provide: LegalService, useValue: { recordCookieConsent, getLatestCookieConsent } },
        { provide: ConfigService, useValue: { getOrThrow: () => JWT_SECRET } },
        { provide: RefreshTokenService, useValue: { isActiveAccessSession } },
        { provide: TenantContextService, useValue: { getTenantIdOrNull } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('denies mismatched JWT tenant and context before calling LegalService', async () => {
    getTenantIdOrNull.mockReturnValue(tenantB);
    const jwt = app.get(JwtService).sign({ sub: userA, sid: sessionId, tenantId: tenantA, cargo: 'ADMIN' });
    const preferences = {
      essential: true, functional: true, analytics: false, marketing: false, consentVersion: '1.0',
    };

    await request(app.getHttpServer())
      .post('/legal/cookie-consent')
      .set('Authorization', `Bearer ${jwt}`)
      .send(preferences)
      .expect(403);
    expect(recordCookieConsent).not.toHaveBeenCalled();

    getTenantIdOrNull.mockReturnValue(tenantA);
    await request(app.getHttpServer())
      .post('/legal/cookie-consent')
      .set('Authorization', `Bearer ${jwt}`)
      .send(preferences)
      .expect(201);
    expect(recordCookieConsent).toHaveBeenCalledTimes(1);
    expect(recordCookieConsent).toHaveBeenCalledWith(expect.objectContaining({ tenantId: tenantA, userId: userA }));
    expect(isActiveAccessSession).toHaveBeenCalledWith(sessionId, userA, tenantA);
  });

  it('requires JWT and scopes GET to the authenticated account', async () => {
    getTenantIdOrNull.mockReturnValue(tenantA);
    const jwt = app.get(JwtService).sign({ sub: userA, sid: sessionId, tenantId: tenantA, cargo: 'ADMIN' });

    await request(app.getHttpServer()).get('/legal/cookie-consent').expect(401);
    await request(app.getHttpServer())
      .get('/legal/cookie-consent')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(200);

    expect(getLatestCookieConsent).toHaveBeenCalledWith({ tenantId: tenantA, userId: userA });
  });
});
