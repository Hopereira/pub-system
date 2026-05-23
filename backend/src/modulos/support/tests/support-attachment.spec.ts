import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { ForbiddenException, BadRequestException, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { SupportAttachmentService, AttachmentActor } from '../support-attachment.service';
import { SupportAttachment } from '../entities/support-attachment.entity';
import { SupportTicket } from '../entities/support-ticket.entity';
import { SupportTicketComment } from '../entities/support-ticket-comment.entity';
import { GcsStorageService } from '../../../shared/storage/gcs-storage.service';
import { AuditService } from '../../audit/audit.service';

const makeFile = (overrides: Partial<Express.Multer.File> = {}): Express.Multer.File => ({
  fieldname: 'file',
  originalname: 'screenshot.png',
  mimetype: 'image/png',
  buffer: Buffer.from('fake-image-content'),
  size: 1024,
  destination: '',
  filename: '',
  path: '',
  stream: null as any,
  ...overrides,
} as Express.Multer.File);

const mockTicket = {
  id: 'ticket-uuid-1',
  tenantId: 'tenant-uuid-1',
  title: 'Erro na tela',
  status: 'open',
};

const mockActor: AttachmentActor = {
  id: 'user-uuid-1',
  email: 'admin@tenant.com',
  role: 'ADMIN',
  tenantId: 'tenant-uuid-1',
  ip: '127.0.0.1',
  userAgent: 'jest-test',
};

const mockSuperAdmin: AttachmentActor = {
  id: 'super-uuid-1',
  email: 'super@system.com',
  role: 'SUPER_ADMIN',
};

describe('SupportAttachmentService', () => {
  let service: SupportAttachmentService;
  let ticketRepo: any;
  let attachmentRepo: any;
  let commentRepo: any;
  let gcsStorage: any;
  let auditService: any;
  let configService: any;

  beforeEach(async () => {
    ticketRepo = {
      findOne: jest.fn().mockResolvedValue(mockTicket),
    };
    attachmentRepo = {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation((data) => ({ id: 'attach-uuid-1', ...data, createdAt: new Date() })),
      save: jest.fn().mockImplementation((a) => Promise.resolve({ ...a, id: 'attach-uuid-1', createdAt: new Date() })),
      findOne: jest.fn().mockResolvedValue({
        id: 'attach-uuid-1',
        ticketId: 'ticket-uuid-1',
        tenantId: 'tenant-uuid-1',
        commentId: null,
        originalFileName: 'screenshot.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        storageKey: 'tenants/tenant-uuid-1/support/ticket-uuid-1/stored.png',
        status: 'active',
        createdAt: new Date(),
      }),
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    commentRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'comment-uuid-1', ticketId: 'ticket-uuid-1' }),
    };
    gcsStorage = {
      uploadFileWithKey: jest.fn().mockResolvedValue('https://storage.googleapis.com/bucket/key'),
      getSignedUrl: jest.fn().mockResolvedValue('https://signed-url.example.com/file'),
      deleteFile: jest.fn().mockResolvedValue(undefined),
    };
    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };
    configService = {
      get: jest.fn().mockImplementation((key: string) => {
        const map: Record<string, string> = {
          SUPPORT_ATTACHMENTS_ENABLED: 'true',
          SUPPORT_ATTACHMENTS_MAX_FILE_MB: '10',
          SUPPORT_ATTACHMENTS_MAX_FILES_PER_TICKET: '5',
          SUPPORT_ATTACHMENTS_ALLOWED_MIME_TYPES: 'image/png,image/jpeg,image/webp,application/pdf',
          GCS_BUCKET_NAME: 'test-bucket',
        };
        return map[key];
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SupportAttachmentService,
        { provide: getRepositoryToken(SupportAttachment), useValue: attachmentRepo },
        { provide: getRepositoryToken(SupportTicket), useValue: ticketRepo },
        { provide: getRepositoryToken(SupportTicketComment), useValue: commentRepo },
        { provide: GcsStorageService, useValue: gcsStorage },
        { provide: AuditService, useValue: auditService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<SupportAttachmentService>(SupportAttachmentService);
  });

  // ─── Feature flag ────────────────────────────────────────────────────────────

  describe('feature flag', () => {
    it('bloqueia upload quando flag está desabilitada', async () => {
      configService.get.mockReturnValue(undefined);
      await expect(service.upload(makeFile(), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(ForbiddenException);
    });

    it('bloqueia listByTicket silenciosamente quando flag desabilitada', async () => {
      configService.get.mockReturnValue(undefined);
      const result = await service.listByTicket('ticket-uuid-1', mockActor);
      expect(result).toEqual([]);
    });

    it('bloqueia getDownloadUrl quando flag desabilitada', async () => {
      configService.get.mockReturnValue(undefined);
      await expect(service.getDownloadUrl('ticket-uuid-1', 'attach-uuid-1', mockActor))
        .rejects.toThrow(ForbiddenException);
    });

    it('permite upload quando flag é "true"', async () => {
      const result = await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      expect(result.id).toBeDefined();
    });
  });

  // ─── MIME type e extensão ─────────────────────────────────────────────────

  describe('validação de MIME type', () => {
    it('bloqueia MIME type não permitido (text/html)', async () => {
      await expect(service.upload(makeFile({ mimetype: 'text/html' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia MIME type executável (application/x-msdownload)', async () => {
      await expect(service.upload(makeFile({ mimetype: 'application/x-msdownload' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia extensão .exe', async () => {
      await expect(service.upload(makeFile({ originalname: 'malware.exe', mimetype: 'image/png' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia extensão .sh', async () => {
      await expect(service.upload(makeFile({ originalname: 'script.sh', mimetype: 'image/png' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia extensão .html', async () => {
      await expect(service.upload(makeFile({ originalname: 'page.html', mimetype: 'text/html' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia extensão .svg', async () => {
      await expect(service.upload(makeFile({ originalname: 'image.svg', mimetype: 'image/svg+xml' }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('permite image/png', async () => {
      const result = await service.upload(makeFile({ mimetype: 'image/png', originalname: 'screen.png' }), 'ticket-uuid-1', null, mockActor);
      expect(result.mimeType).toBe('image/png');
    });

    it('permite application/pdf', async () => {
      const result = await service.upload(makeFile({ mimetype: 'application/pdf', originalname: 'doc.pdf' }), 'ticket-uuid-1', null, mockActor);
      expect(result.mimeType).toBe('application/pdf');
    });
  });

  // ─── Tamanho ──────────────────────────────────────────────────────────────

  describe('validação de tamanho', () => {
    it('bloqueia arquivo acima do limite (10MB)', async () => {
      const big = makeFile({ size: 11 * 1024 * 1024 });
      await expect(service.upload(big, 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('bloqueia arquivo vazio (0 bytes)', async () => {
      await expect(service.upload(makeFile({ size: 0, buffer: Buffer.alloc(0) }), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('permite arquivo dentro do limite', async () => {
      const result = await service.upload(makeFile({ size: 500 * 1024 }), 'ticket-uuid-1', null, mockActor);
      expect(result).toBeDefined();
    });
  });

  // ─── Tenant isolation ─────────────────────────────────────────────────────

  describe('isolamento multi-tenant', () => {
    it('bloqueia tenant tentando fazer upload em ticket de outro tenant', async () => {
      ticketRepo.findOne.mockResolvedValue({ ...mockTicket, tenantId: 'outro-tenant' });
      const outroActor = { ...mockActor, tenantId: 'tenant-uuid-1' };
      await expect(service.upload(makeFile(), 'ticket-uuid-1', null, outroActor))
        .rejects.toThrow(ForbiddenException);
    });

    it('SUPER_ADMIN pode fazer upload em ticket de qualquer tenant', async () => {
      ticketRepo.findOne.mockResolvedValue({ ...mockTicket, tenantId: 'outro-tenant' });
      const result = await service.upload(makeFile(), 'ticket-uuid-1', null, mockSuperAdmin);
      expect(result).toBeDefined();
    });

    it('bloqueia tenant listando anexos de ticket de outro tenant', async () => {
      ticketRepo.findOne.mockResolvedValue({ ...mockTicket, tenantId: 'outro-tenant' });
      await expect(service.listByTicket('ticket-uuid-1', mockActor))
        .rejects.toThrow(ForbiddenException);
    });

    it('SUPER_ADMIN pode listar anexos de qualquer tenant', async () => {
      ticketRepo.findOne.mockResolvedValue({ ...mockTicket, tenantId: 'outro-tenant' });
      const result = await service.listByTicket('ticket-uuid-1', mockSuperAdmin);
      expect(Array.isArray(result)).toBe(true);
    });

    it('bloqueia download de anexo de outro tenant', async () => {
      attachmentRepo.findOne.mockResolvedValue({
        id: 'attach-uuid-1', ticketId: 'ticket-uuid-1', tenantId: 'outro-tenant',
        status: 'active', storageKey: 'tenants/outro-tenant/support/t/f.png',
        originalFileName: 'f.png', mimeType: 'image/png',
      });
      await expect(service.getDownloadUrl('ticket-uuid-1', 'attach-uuid-1', mockActor))
        .rejects.toThrow(ForbiddenException);
    });
  });

  // ─── Limite por ticket ────────────────────────────────────────────────────

  describe('limite por ticket', () => {
    it('bloqueia upload quando ticket já atingiu 5 arquivos', async () => {
      attachmentRepo.count.mockResolvedValue(5);
      await expect(service.upload(makeFile(), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(BadRequestException);
    });

    it('registra audit UPLOAD_BLOCKED quando limite é atingido', async () => {
      attachmentRepo.count.mockResolvedValue(5);
      await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor).catch(() => {});
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SUPPORT_ATTACHMENT_UPLOAD_BLOCKED' }),
      );
    });
  });

  // ─── Audit ────────────────────────────────────────────────────────────────

  describe('audit logs', () => {
    it('registra SUPPORT_ATTACHMENT_UPLOADED após upload bem-sucedido', async () => {
      await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SUPPORT_ATTACHMENT_UPLOADED' }),
      );
    });

    it('audit log NÃO contém path absoluto ou storageKey', async () => {
      await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      const call = auditService.log.mock.calls[0][0];
      expect(JSON.stringify(call.newData)).not.toContain('storageKey');
      expect(JSON.stringify(call.newData)).not.toContain('/usr/src');
      expect(JSON.stringify(call.newData)).not.toContain('tenants/');
    });

    it('registra SUPPORT_ATTACHMENT_DELETED no soft delete', async () => {
      await service.softDelete('ticket-uuid-1', 'attach-uuid-1', mockActor);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SUPPORT_ATTACHMENT_DELETED' }),
      );
    });
  });

  // ─── Download seguro ──────────────────────────────────────────────────────

  describe('download', () => {
    it('retorna signedUrl temporária (não o storageKey)', async () => {
      const result = await service.getDownloadUrl('ticket-uuid-1', 'attach-uuid-1', mockActor);
      expect(result.signedUrl).toContain('signed-url.example.com');
      expect(result).not.toHaveProperty('storageKey');
    });

    it('retorna mensagem amigável se anexo não existe', async () => {
      attachmentRepo.findOne.mockResolvedValue(null);
      await expect(service.getDownloadUrl('ticket-uuid-1', 'attach-uuid-1', mockActor))
        .rejects.toThrow(NotFoundException);
    });

    it('retorna mensagem amigável se GCS falhar', async () => {
      gcsStorage.getSignedUrl.mockRejectedValue(new Error('GCS unavailable'));
      await expect(service.getDownloadUrl('ticket-uuid-1', 'attach-uuid-1', mockActor))
        .rejects.toThrow(NotFoundException);
    });
  });

  // ─── Safe response ────────────────────────────────────────────────────────

  describe('safe response', () => {
    it('resposta não contém storageKey', async () => {
      const result = await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      expect(result).not.toHaveProperty('storageKey');
    });

    it('resposta não contém storedFileName', async () => {
      const result = await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      expect(result).not.toHaveProperty('storedFileName');
    });

    it('resposta contém campos esperados', async () => {
      const result = await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor);
      expect(result).toHaveProperty('id');
      expect(result).toHaveProperty('ticketId');
      expect(result).toHaveProperty('originalFileName');
      expect(result).toHaveProperty('mimeType');
      expect(result).toHaveProperty('sizeBytes');
      expect(result).toHaveProperty('status');
    });
  });

  // ─── Cleanup em falha ─────────────────────────────────────────────────────

  describe('cleanup em falha', () => {
    it('remove arquivo do GCS se falhar ao salvar no banco', async () => {
      attachmentRepo.save.mockRejectedValue(new Error('DB error'));
      await service.upload(makeFile(), 'ticket-uuid-1', null, mockActor).catch(() => {});
      expect(gcsStorage.deleteFile).toHaveBeenCalled();
    });

    it('lança InternalServerErrorException se GCS falhar no upload', async () => {
      gcsStorage.uploadFileWithKey.mockRejectedValue(new Error('GCS error'));
      await expect(service.upload(makeFile(), 'ticket-uuid-1', null, mockActor))
        .rejects.toThrow(InternalServerErrorException);
    });
  });
});
