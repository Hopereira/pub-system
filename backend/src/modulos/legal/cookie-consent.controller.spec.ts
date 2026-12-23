import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { CookieConsentController } from './cookie-consent.controller';
import { RecordCookieConsentDto } from './dto/record-cookie-consent.dto';

describe('CookieConsentController', () => {
  const legalService = { recordCookieConsent: jest.fn() };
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
