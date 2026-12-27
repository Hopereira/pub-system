import { ForbiddenException } from '@nestjs/common';
import { LegalAcceptancesController } from './legal-acceptances.controller';

describe('LegalAcceptancesController', () => {
  const legalService = {
    getLatestAcceptances: jest.fn(),
    acceptCurrentDocuments: jest.fn(),
  };
  const tenantContext = { getTenantIdOrNull: jest.fn() };
  let controller: LegalAcceptancesController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new LegalAcceptancesController(legalService as any, tenantContext as any);
  });

  it('scopes acceptance status to the authenticated user and tenant', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-a');
    legalService.getLatestAcceptances.mockResolvedValue({});

    await controller.getMine({ user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' } } as any);

    expect(legalService.getLatestAcceptances).toHaveBeenCalledWith('user-a', 'tenant-a');
  });

  it('records both current document acceptances against JWT identity and audit headers', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-a');
    legalService.acceptCurrentDocuments.mockResolvedValue({ termsVersion: '1.1', privacyVersion: '1.1' });

    await controller.acceptCurrent(
      { acceptedTerms: true, acceptedPrivacy: true },
      {
        user: { id: 'user-a', tenantId: 'tenant-a', email: 'admin@example.test', cargo: 'ADMIN' },
        headers: { 'x-forwarded-for': '192.0.2.15, 10.0.0.2', 'user-agent': 'synthetic-test' },
        ip: '127.0.0.1',
      } as any,
    );

    expect(legalService.acceptCurrentDocuments).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-a',
      userId: 'user-a',
      userEmail: 'admin@example.test',
      ipAddress: '192.0.2.15',
      userAgent: 'synthetic-test',
    }));
  });

  it('rejects missing consent, super admin, or a tenant context mismatch', async () => {
    tenantContext.getTenantIdOrNull.mockReturnValue('tenant-b');
    await expect(controller.acceptCurrent(
      { acceptedTerms: true, acceptedPrivacy: false },
      { user: { id: 'user-a', tenantId: 'tenant-a', cargo: 'ADMIN' }, headers: {}, ip: null } as any,
    )).rejects.toThrow(ForbiddenException);

    await expect(controller.getMine({ user: { id: 'super', tenantId: null, cargo: 'SUPER_ADMIN' } } as any))
      .rejects.toThrow(ForbiddenException);
    expect(legalService.acceptCurrentDocuments).not.toHaveBeenCalled();
  });
});

