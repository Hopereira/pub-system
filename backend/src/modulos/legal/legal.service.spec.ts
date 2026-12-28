import { Test, TestingModule } from '@nestjs/testing';
import { LegalService } from './legal.service';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ForbiddenException } from '@nestjs/common';

let tenantTransactionActive = false;
const tenantManager = { query: jest.fn() };
const tenantQueryRunner = {
  manager: tenantManager,
  connect: jest.fn().mockResolvedValue(undefined),
  startTransaction: jest.fn(async () => { tenantTransactionActive = true; }),
  query: jest.fn(),
  commitTransaction: jest.fn(async () => { tenantTransactionActive = false; }),
  rollbackTransaction: jest.fn(async () => { tenantTransactionActive = false; }),
  release: jest.fn().mockResolvedValue(undefined),
  get isTransactionActive() { return tenantTransactionActive; },
};

const mockDataSource = {
  query: jest.fn(),
  transaction: jest.fn(),
  createQueryRunner: jest.fn(() => tenantQueryRunner as any),
};

const mockConfigService = {
  get: jest.fn(),
};

const manager = tenantManager;

describe('LegalService', () => {
  let service: LegalService;

  beforeEach(async () => {
    jest.clearAllMocks();
    tenantTransactionActive = false;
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
      const tenantId = '11111111-1111-4111-8111-111111111111';
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: tenantId }]);
      manager.query
        .mockResolvedValueOnce([{ id: 'doc-uuid' }]) // SELECT document
        .mockResolvedValueOnce(undefined); // INSERT

      await service.saveLegalAcceptance({
        tenantId,
        userId: 'user-1',
        userEmail: 'test@test.com',
        documentType: 'TERMS_OF_USE',
        documentVersion: '1.0',
        acceptedAt: new Date(),
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
        source: 'public_registration',
      });

      expect(tenantQueryRunner.query).toHaveBeenCalledWith(
        `SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      expect(manager.query).toHaveBeenCalledTimes(2);
      expect(manager.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO legal_acceptances'),
        expect.any(Array),
      );
    });

    it('should not throw if insert fails (non-blocking)', async () => {
      mockConfigService.get.mockReturnValue('true');
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: '11111111-1111-4111-8111-111111111111' }]);
      manager.query
        .mockResolvedValueOnce([]) // no active doc found
        .mockRejectedValueOnce(new Error('DB error'));

      await expect(
        service.saveLegalAcceptance({
          tenantId: '11111111-1111-4111-8111-111111111111',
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

  describe('latest legal acceptance', () => {
    it('reads acceptance within the authenticated tenant transaction', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const acceptedAt = new Date('2026-12-27T00:00:00.000Z');
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: tenantId }]);
      manager.query.mockResolvedValueOnce([
        { document_type: 'TERMS_OF_USE', document_version: '1.1', accepted_at: acceptedAt },
      ]);

      await expect(service.getLatestAcceptances('user-a', tenantId)).resolves.toEqual({
        TERMS_OF_USE: { version: '1.1', acceptedAt },
      });

      expect(tenantQueryRunner.query).toHaveBeenCalledWith(
        `SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      expect(manager.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM legal_acceptances'), ['user-a', tenantId]);
      expect(tenantQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    });

    it('rejects missing or malformed tenant context before opening a runner', async () => {
      await expect(service.getLatestAcceptances('user-a', '')).rejects.toThrow(ForbiddenException);
      await expect(service.getLatestAcceptances('user-a', 'tenant-a')).rejects.toThrow(ForbiddenException);
      expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('latest account cookie consent', () => {
    it('sets transaction-local tenant context and returns the latest account-scoped record', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const expected = { user_id: 'user-a', tenant_id: tenantId, session_id: null };
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: tenantId }]);
      tenantManager.query.mockResolvedValueOnce([expected]);

      await expect(service.getLatestCookieConsent({ tenantId, userId: 'user-a' })).resolves.toEqual(expected);

      expect(tenantQueryRunner.query).toHaveBeenCalledWith(
        `SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      expect(tenantManager.query).toHaveBeenCalledWith(expect.stringContaining('session_id IS NULL'), [tenantId, 'user-a']);
      expect(tenantManager.query.mock.calls[0][0]).toContain('ORDER BY created_at DESC, id DESC');
      expect(tenantQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(tenantQueryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('returns null when this account has no stored consent', async () => {
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: '11111111-1111-4111-8111-111111111111' }]);
      tenantManager.query.mockResolvedValueOnce([]);

      await expect(service.getLatestCookieConsent({ tenantId: '11111111-1111-4111-8111-111111111111', userId: 'user-a' })).resolves.toBeNull();
    });

    it('rejects absent or malformed tenant context before opening a runner', async () => {
      await expect(service.getLatestCookieConsent({ tenantId: '', userId: 'user-a' })).rejects.toThrow(ForbiddenException);
      await expect(service.getLatestCookieConsent({ tenantId: 'tenant-a', userId: 'user-a' })).rejects.toThrow(ForbiddenException);
      expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('authenticated legal acceptance', () => {
    beforeEach(() => {
      manager.query.mockReset();
      tenantQueryRunner.query.mockReset();
      tenantTransactionActive = false;
      mockDataSource.transaction.mockReset();
    });

    it('records current versions atomically with tenant and audit evidence', async () => {
      mockConfigService.get.mockReturnValue('true');
      const tenantId = '11111111-1111-4111-8111-111111111111';
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: tenantId }]);
      manager.query
        .mockResolvedValueOnce([
          { id: 'terms-11', type: 'TERMS_OF_USE', version: '1.1' },
          { id: 'privacy-11', type: 'PRIVACY_POLICY', version: '1.1' },
        ])
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);

      const result = await service.acceptCurrentDocuments({
        tenantId,
        userId: 'user-1',
        userEmail: 'user@example.test',
        ipAddress: '192.0.2.15',
        userAgent: 'synthetic-test',
      });

      expect(result.termsVersion).toBe('1.1');
      expect(result.privacyVersion).toBe('1.1');
      expect(tenantQueryRunner.query).toHaveBeenCalledWith(
        `SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
      expect(manager.query).toHaveBeenCalledTimes(3);
      expect(tenantQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(manager.query.mock.calls[1][1]).toEqual(expect.arrayContaining([
        tenantId, 'user-1', 'user@example.test', 'terms-11', 'TERMS_OF_USE', '1.1',
        '192.0.2.15', 'synthetic-test',
      ]));
      expect(manager.query.mock.calls[2][1]).toEqual(expect.arrayContaining([
        tenantId, 'user-1', 'user@example.test', 'privacy-11', 'PRIVACY_POLICY', '1.1',
      ]));
      expect(manager.query.mock.calls[1][0]).toContain("'authenticated_reaccept'");
    });

    it('does not write if an active document version is missing', async () => {
      mockConfigService.get.mockReturnValue('true');
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: '11111111-1111-4111-8111-111111111111' }]);
      manager.query.mockResolvedValueOnce([{ id: 'terms-11', type: 'TERMS_OF_USE', version: '1.1' }]);

      await expect(service.acceptCurrentDocuments({
        tenantId: '11111111-1111-4111-8111-111111111111',
        userId: 'user-1',
        userEmail: null,
        ipAddress: null,
        userAgent: null,
      })).rejects.toThrow('As versões legais vigentes não estão disponíveis.');

      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(tenantQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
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

    it('rejects invalid tenant context before opening a runner', async () => {
      mockConfigService.get.mockReturnValue('true');

      await expect(service.acceptCurrentDocuments({
        tenantId: 'tenant-a',
        userId: 'user-1',
        userEmail: null,
        ipAddress: null,
        userAgent: null,
      })).rejects.toThrow(ForbiddenException);

      expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('recordCookieConsent', () => {
    const input = {
      tenantId: '11111111-1111-4111-8111-111111111111',
      userId: 'user-a',
      essential: true as const,
      functional: false,
      analytics: true,
      marketing: false,
      consentVersion: '1.0',
      ipAddress: '192.0.2.15',
    };

    beforeEach(() => {
      tenantManager.query.mockReset();
      tenantQueryRunner.query.mockReset();
      tenantTransactionActive = false;
    });

    it('appends account-scoped consent with no session identity', async () => {
      const record = {
        id: 'consent-a',
        tenant_id: input.tenantId,
        user_id: 'user-a',
        session_id: null,
        consent_version: '1.0',
      };
      tenantQueryRunner.query.mockResolvedValueOnce([{ set_config: input.tenantId }]);
      tenantManager.query.mockResolvedValueOnce([record]);

      await expect(service.recordCookieConsent(input)).resolves.toEqual(record);

      expect(tenantQueryRunner.query).toHaveBeenNthCalledWith(
        1,
        "SELECT set_config('app.current_tenant_id', $1, true)",
        [input.tenantId],
      );
      const [insertSql, insertValues] = tenantManager.query.mock.calls[0];
      expect(insertSql).toContain('INSERT INTO cookie_preferences');
      expect(insertSql).toContain('VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8)');
      expect(insertSql).toContain('RETURNING id');
      expect(insertSql).not.toMatch(/\bUPDATE\b|ON CONFLICT/i);
      expect(insertValues).toEqual([
        input.tenantId, 'user-a', true, false, true, false, '1.0', '192.0.2.15',
      ]);
    });

    it.each([
      ['unsupported version', { ...input, consentVersion: '2.0' }],
      ['non-boolean analytics', { ...input, analytics: 'true' as any }],
      ['essential disabled', { ...input, essential: false as any }],
      ['malformed tenant', { ...input, tenantId: 'tenant-a' }],
    ])('rejects %s before database access', async (_label, invalidInput) => {
      await expect(service.recordCookieConsent(invalidInput as any)).rejects.toThrow();
      expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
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

