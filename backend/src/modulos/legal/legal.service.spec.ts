import { Test, TestingModule } from '@nestjs/testing';
import { LegalService } from './legal.service';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ForbiddenException } from '@nestjs/common';

const mockDataSource = {
  query: jest.fn(),
};

const mockConfigService = {
  get: jest.fn(),
};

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
