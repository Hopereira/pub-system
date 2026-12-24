import { Test, TestingModule } from '@nestjs/testing';
import { LegalService } from './legal.service';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ForbiddenException } from '@nestjs/common';

const mockDataSource = {
  query: jest.fn(),
  transaction: jest.fn(),
};

const mockConfigService = {
  get: jest.fn(),
};

const manager = { query: jest.fn() };

describe('LegalService', () => {
  let service: LegalService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LegalService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<LegalService>(LegalService);
  });

  describe('saveLegalAcceptance', () => {
    it('should skip when LEGAL_ACCEPTANCE_V2_ENABLED=false', async () => {
      mockConfigService.get.mockReturnValue('false');

      await service.saveLegalAcceptance({
        tenantId: 'tenant-1',
        userId: 'user-1',
        userEmail: 'test@test.com',
        documentType: 'TERMS_OF_USE',
        documentVersion: '1.0',
        acceptedAt: new Date(),
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
        source: 'public_registration',
      });

      expect(mockDataSource.query).not.toHaveBeenCalled();
    });

    it('should insert when LEGAL_ACCEPTANCE_V2_ENABLED=true', async () => {
      mockConfigService.get.mockReturnValue('true');
      mockDataSource.query
        .mockResolvedValueOnce([{ id: 'doc-uuid' }]) // SELECT document
        .mockResolvedValueOnce(undefined); // INSERT

      await service.saveLegalAcceptance({
        tenantId: 'tenant-1',
        userId: 'user-1',
        userEmail: 'test@test.com',
        documentType: 'TERMS_OF_USE',
        documentVersion: '1.0',
        acceptedAt: new Date(),
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
        source: 'public_registration',
      });

      expect(mockDataSource.query).toHaveBeenCalledTimes(2);
      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO legal_acceptances'),
        expect.any(Array),
      );
    });

    it('should not throw if insert fails (non-blocking)', async () => {
      mockConfigService.get.mockReturnValue('true');
      mockDataSource.query
        .mockResolvedValueOnce([]) // no active doc found
        .mockRejectedValueOnce(new Error('DB error'));

      await expect(
        service.saveLegalAcceptance({
          tenantId: 'tenant-1',
          userId: 'user-1',
          userEmail: 'test@test.com',
          documentType: 'TERMS_OF_USE',
          documentVersion: '1.0',
          acceptedAt: new Date(),
          ipAddress: null,
          userAgent: null,
          source: 'public_registration',
        }),
      ).resolves.not.toThrow();
    });
  });

  describe('latest account cookie consent', () => {
    it('sets transaction-local tenant context and returns the latest account-scoped record', async () => {
      const expected = { user_id: 'user-a', tenant_id: 'tenant-a', session_id: null };
      manager.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([expected]);
      mockDataSource.transaction.mockImplementation(async (callback: (value: typeof manager) => unknown) => callback(manager));

      await expect(service.getLatestCookieConsent({ tenantId: 'tenant-a', userId: 'user-a' })).resolves.toEqual(expected);

      expect(manager.query).toHaveBeenNthCalledWith(1,
        `SELECT set_config('app.current_tenant_id', $1, true)`, ['tenant-a']);
      expect(manager.query).toHaveBeenNthCalledWith(2, expect.stringContaining('session_id IS NULL'), ['tenant-a', 'user-a']);
      expect(manager.query.mock.calls[1][0]).toContain('ORDER BY created_at DESC, id DESC');
    });

    it('returns null when this account has no stored consent', async () => {
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      mockDataSource.transaction.mockImplementation(async (callback: (value: typeof manager) => unknown) => callback(manager));

      await expect(service.getLatestCookieConsent({ tenantId: 'tenant-a', userId: 'user-a' })).resolves.toBeNull();
    });
  });

  describe('authenticated legal acceptance', () => {
    beforeEach(() => {
      manager.query.mockReset();
      mockDataSource.transaction.mockReset();
      mockDataSource.transaction.mockImplementation((callback: (manager: any) => unknown) => callback(manager));
    });

    it('records current versions atomically with tenant and audit evidence', async () => {
      mockConfigService.get.mockReturnValue('true');
      manager.query
        .mockResolvedValueOnce([
          { id: 'terms-11', type: 'TERMS_OF_USE', version: '1.1' },
          { id: 'privacy-11', type: 'PRIVACY_POLICY', version: '1.1' },
        ])
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);

      const result = await service.acceptCurrentDocuments({
        tenantId: 'tenant-1',
        userId: 'user-1',
        userEmail: 'user@example.test',
        ipAddress: '192.0.2.15',
        userAgent: 'synthetic-test',
      });

      expect(result.termsVersion).toBe('1.1');
      expect(result.privacyVersion).toBe('1.1');
      expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(manager.query).toHaveBeenCalledTimes(3);
      expect(manager.query.mock.calls[1][1]).toEqual(expect.arrayContaining([
        'tenant-1', 'user-1', 'user@example.test', 'terms-11', 'TERMS_OF_USE', '1.1',
        '192.0.2.15', 'synthetic-test',
      ]));
      expect(manager.query.mock.calls[2][1]).toEqual(expect.arrayContaining([
        'tenant-1', 'user-1', 'user@example.test', 'privacy-11', 'PRIVACY_POLICY', '1.1',
      ]));
      expect(manager.query.mock.calls[1][0]).toContain("'authenticated_reaccept'");
    });

    it('does not write if an active document version is missing', async () => {
      mockConfigService.get.mockReturnValue('true');
      manager.query.mockResolvedValueOnce([{ id: 'terms-11', type: 'TERMS_OF_USE', version: '1.1' }]);

      await expect(service.acceptCurrentDocuments({
        tenantId: 'tenant-1',
        userId: 'user-1',
        userEmail: null,
        ipAddress: null,
        userAgent: null,
      })).rejects.toThrow('As versões legais vigentes não estão disponíveis.');

      expect(manager.query).toHaveBeenCalledTimes(1);
    });

    it('rejects authenticated acceptance when persistence is disabled', async () => {
      mockConfigService.get.mockReturnValue('false');

      await expect(service.acceptCurrentDocuments({
        tenantId: 'tenant-1',
        userId: 'user-1',
        userEmail: null,
        ipAddress: null,
        userAgent: null,
      })).rejects.toThrow(ForbiddenException);

      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('recordCookieConsent', () => {
    const input = {
      tenantId: 'tenant-a',
      userId: 'user-a',
      essential: true as const,
      functional: false,
      analytics: true,
      marketing: false,
      consentVersion: '1.0',
      ipAddress: '192.0.2.15',
    };

    beforeEach(() => {
      manager.query.mockReset();
      mockDataSource.transaction.mockReset();
      mockDataSource.transaction.mockImplementation((callback: (manager: any) => unknown) => callback(manager));
    });

    it('appends account-scoped consent with no session identity', async () => {
      const record = {
        id: 'consent-a',
        tenant_id: 'tenant-a',
        user_id: 'user-a',
        session_id: null,
        consent_version: '1.0',
      };
      manager.query
        .mockResolvedValueOnce([{ set_config: 'tenant-a' }])
        .mockResolvedValueOnce([record]);

      await expect(service.recordCookieConsent(input)).resolves.toEqual(record);

      expect(manager.query).toHaveBeenNthCalledWith(
        1,
        "SELECT set_config('app.current_tenant_id', $1, true)",
        ['tenant-a'],
      );
      const [insertSql, insertValues] = manager.query.mock.calls[1];
      expect(insertSql).toContain('INSERT INTO cookie_preferences');
      expect(insertSql).toContain('VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8)');
      expect(insertSql).toContain('RETURNING id');
      expect(insertSql).not.toMatch(/\bUPDATE\b|ON CONFLICT/i);
      expect(insertValues).toEqual([
        'tenant-a', 'user-a', true, false, true, false, '1.0', '192.0.2.15',
      ]);
    });

    it.each([
      ['unsupported version', { ...input, consentVersion: '2.0' }],
      ['non-boolean analytics', { ...input, analytics: 'true' as any }],
      ['essential disabled', { ...input, essential: false as any }],
    ])('rejects %s before database access', async (_label, invalidInput) => {
      await expect(service.recordCookieConsent(invalidInput as any)).rejects.toThrow();
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('createPrivacyRequest', () => {
    it('should create a privacy request with a generated protocol', async () => {
      mockDataSource.query.mockResolvedValueOnce([
        {
          id: 'req-uuid',
          protocol: 'LGPD-ABC-DEF',
          status: 'PENDING',
          created_at: new Date(),
        },
      ]);

      const result = await service.createPrivacyRequest({
        requestType: 'access',
        name: 'João Silva',
        email: 'joao@test.com',
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
      });

      expect(result.protocol).toBeDefined();
      expect(result.status).toBe('PENDING');
      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO privacy_requests'),
        expect.any(Array),
      );
    });

    it('should throw ForbiddenException for invalid requestType', async () => {
      await expect(
        service.createPrivacyRequest({
          requestType: 'invalid_type',
          name: 'Test',
          email: 'test@test.com',
          ipAddress: null,
          userAgent: null,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should sanitize long inputs', async () => {
      mockDataSource.query.mockResolvedValueOnce([
        {
          id: 'req-uuid',
          protocol: 'LGPD-XYZ',
          status: 'PENDING',
          created_at: new Date(),
        },
      ]);

      const longName = 'A'.repeat(300);
      const longMessage = 'B'.repeat(3000);

      await service.createPrivacyRequest({
        requestType: 'deletion',
        name: longName,
        email: 'test@test.com',
        message: longMessage,
        ipAddress: null,
        userAgent: null,
      });

      const callArgs = mockDataSource.query.mock.calls[0][1];
      expect(callArgs[1].length).toBeLessThanOrEqual(255); // name
      expect(callArgs[4].length).toBeLessThanOrEqual(2000); // message
    });
  });

  describe('updatePrivacyRequestStatus', () => {
    it('should throw ForbiddenException for invalid status', async () => {
      await expect(
        service.updatePrivacyRequestStatus('some-id', 'INVALID'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should update status when valid', async () => {
      mockDataSource.query.mockResolvedValueOnce(undefined);

      await service.updatePrivacyRequestStatus('some-id', 'COMPLETED');

      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE privacy_requests'),
        expect.any(Array),
      );
    });
  });

  describe('listPrivacyRequests', () => {
    it('should list with tenant filter when tenantId provided', async () => {
      mockDataSource.query
        .mockResolvedValueOnce([]) // rows
        .mockResolvedValueOnce([{ total: '0' }]); // count

      await service.listPrivacyRequests(1, 10, 'tenant-1');

      const firstCallQuery = mockDataSource.query.mock.calls[0][0];
      expect(firstCallQuery).toContain('WHERE tenant_id');
    });

    it('should list all without tenant filter for super admin', async () => {
      mockDataSource.query
        .mockResolvedValueOnce([]) // rows
        .mockResolvedValueOnce([{ total: '0' }]); // count

      await service.listPrivacyRequests(1, 10);

      const firstCallQuery = mockDataSource.query.mock.calls[0][0];
      expect(firstCallQuery).not.toContain('WHERE tenant_id');
    });
  });
});

