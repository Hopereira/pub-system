import { BadRequestException } from '@nestjs/common';
import { PublicRegistrationController } from './public-registration.controller';

describe('PublicRegistrationController legal version validation', () => {
  const provisioning = { generateSlug: jest.fn() };
  const legalService = { saveLegalAcceptance: jest.fn() };
  const legalVersions = { getCurrentLegalVersions: jest.fn() };
  const config = { get: jest.fn() };
  const leadService = {};
  const tenantRepository = {};
  let controller: PublicRegistrationController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new PublicRegistrationController(
      provisioning as any,
      legalService as any,
      legalVersions as any,
      config as any,
      leadService as any,
      tenantRepository as any,
    );
  });

  it('rejects stale accepted versions before provisioning a tenant', async () => {
    config.get.mockReturnValue('true');
    legalVersions.getCurrentLegalVersions.mockResolvedValue({
      termsVersion: '1.1',
      privacyVersion: '1.1',
      cookieVersion: '1.0',
      fetchedAt: new Date().toISOString(),
      source: 'database',
    });

    await expect(controller.registrar({
      nomeEstabelecimento: 'Synthetic Pub',
      nomeAdmin: 'Synthetic Admin',
      emailAdmin: 'admin@example.test',
      senhaAdmin: 'Synthetic@123',
      plano: 'FREE',
      acceptedTerms: true,
      acceptedPrivacy: true,
      acceptedTermsVersion: '1.0',
      acceptedPrivacyVersion: '1.1',
    } as any, { headers: {}, ip: '127.0.0.1' } as any)).rejects.toThrow(BadRequestException);

    expect(provisioning.generateSlug).not.toHaveBeenCalled();
    expect(legalService.saveLegalAcceptance).not.toHaveBeenCalled();
  });

  it('rejects fallback versions when persistence is enabled', async () => {
    config.get.mockReturnValue('true');
    legalVersions.getCurrentLegalVersions.mockResolvedValue({
      termsVersion: '1.0',
      privacyVersion: '1.0',
      cookieVersion: '1.0',
      fetchedAt: new Date().toISOString(),
      source: 'fallback',
    });

    await expect(controller.registrar({
      nomeEstabelecimento: 'Synthetic Pub',
      nomeAdmin: 'Synthetic Admin',
      emailAdmin: 'admin@example.test',
      senhaAdmin: 'Synthetic@123',
      plano: 'FREE',
      acceptedTerms: true,
      acceptedPrivacy: true,
      acceptedTermsVersion: '1.0',
      acceptedPrivacyVersion: '1.0',
    } as any, { headers: {}, ip: '127.0.0.1' } as any)).rejects.toThrow(BadRequestException);

    expect(provisioning.generateSlug).not.toHaveBeenCalled();
  });
});

