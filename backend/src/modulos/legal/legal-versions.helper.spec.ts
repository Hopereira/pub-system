import { Test, TestingModule } from '@nestjs/testing';
import { LegalVersionsHelper } from './legal-versions.helper';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';

const mockDataSource = { query: jest.fn() };
const mockConfigService = { get: jest.fn() };

describe('LegalVersionsHelper', () => {
  let helper: LegalVersionsHelper;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LegalVersionsHelper,
        { provide: DataSource, useValue: mockDataSource },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    helper = module.get<LegalVersionsHelper>(LegalVersionsHelper);
  });

  describe('getCurrentLegalVersions', () => {
    it('should return versions from database when query succeeds', async () => {
      mockDataSource.query.mockResolvedValueOnce([
        { type: 'TERMS_OF_USE', version: '1.1' },
        { type: 'PRIVACY_POLICY', version: '1.0' },
        { type: 'COOKIE_POLICY', version: '1.0' },
      ]);

      const result = await helper.getCurrentLegalVersions();

      expect(result.termsVersion).toBe('1.1');
      expect(result.privacyVersion).toBe('1.0');
      expect(result.cookieVersion).toBe('1.0');
      expect(result.source).toBe('database');
      expect(result.fetchedAt).toBeDefined();
    });

    it('should return fallback versions when database query fails', async () => {
      mockDataSource.query.mockRejectedValueOnce(new Error('DB connection error'));

      const result = await helper.getCurrentLegalVersions();

      expect(result.termsVersion).toBe('1.0');
      expect(result.privacyVersion).toBe('1.0');
      expect(result.cookieVersion).toBe('1.0');
      expect(result.source).toBe('fallback');
    });

    it('should fallback to 1.0 for missing document types', async () => {
      mockDataSource.query.mockResolvedValueOnce([
        { type: 'TERMS_OF_USE', version: '2.0' },
      ]);

      const result = await helper.getCurrentLegalVersions();

      expect(result.termsVersion).toBe('2.0');
      expect(result.privacyVersion).toBe('1.0');
      expect(result.cookieVersion).toBe('1.0');
      expect(result.source).toBe('database');
    });

    it('should never throw even on complete failure', async () => {
      mockDataSource.query.mockRejectedValueOnce(new Error('Fatal DB error'));

      await expect(helper.getCurrentLegalVersions()).resolves.not.toThrow();
    });
  });

  describe('getForceReacceptConfig', () => {
    it('does not force reaccept while acceptance persistence is disabled', async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === 'LEGAL_FORCE_REACCEPT') return 'true';
        if (key === 'LEGAL_ACCEPTANCE_V2_ENABLED') return 'false';
        return undefined;
      });

      const result = await helper.getForceReacceptConfig();

      expect(result.enabled).toBe(false);
      expect(mockDataSource.query).not.toHaveBeenCalled();
    });

    it('should return enabled=false when LEGAL_FORCE_REACCEPT is false', async () => {
      mockConfigService.get.mockImplementation((key: string) => key === 'LEGAL_FORCE_REACCEPT' ? 'false' : 'true');

      const result = await helper.getForceReacceptConfig();

      expect(result.enabled).toBe(false);
      expect(mockDataSource.query).not.toHaveBeenCalled();
    });

    it('should return enabled=true with db versions when flag is true and no override', async () => {
      mockConfigService.get.mockImplementation((key: string, def?: string) => {
        if (key === 'LEGAL_FORCE_REACCEPT') return 'true';
        if (key === 'LEGAL_ACCEPTANCE_V2_ENABLED') return 'true';
        return def ?? undefined;
      });
      mockDataSource.query.mockResolvedValueOnce([
        { type: 'TERMS_OF_USE', version: '1.1' },
        { type: 'PRIVACY_POLICY', version: '1.0' },
        { type: 'COOKIE_POLICY', version: '1.0' },
      ]);

      const result = await helper.getForceReacceptConfig();

      expect(result.enabled).toBe(true);
      expect(result.requiredTermsVersion).toBe('1.1');
      expect(result.requiredPrivacyVersion).toBe('1.0');
    });

    it('should use env override versions when provided', async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === 'LEGAL_FORCE_REACCEPT') return 'true';
        if (key === 'LEGAL_ACCEPTANCE_V2_ENABLED') return 'true';
        if (key === 'LEGAL_FORCE_REACCEPT_TERMS_VERSION') return '2.0';
        if (key === 'LEGAL_FORCE_REACCEPT_PRIVACY_VERSION') return '1.5';
        return undefined;
      });
      mockDataSource.query.mockResolvedValueOnce([
        { type: 'TERMS_OF_USE', version: '1.1' },
        { type: 'PRIVACY_POLICY', version: '1.0' },
        { type: 'COOKIE_POLICY', version: '1.0' },
      ]);

      const result = await helper.getForceReacceptConfig();

      expect(result.enabled).toBe(true);
      expect(result.requiredTermsVersion).toBe('2.0');
      expect(result.requiredPrivacyVersion).toBe('1.5');
    });
  });
});

