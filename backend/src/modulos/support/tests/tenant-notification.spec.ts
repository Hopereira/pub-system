import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { TenantNotificationService } from '../tenant-notification.service';
import { TenantSupportNotification } from '../entities/tenant-support-notification.entity';

const TENANT_A = 'tenant-aaa-0001';
const TENANT_B = 'tenant-bbb-0002';

const makeNotif = (overrides: Partial<TenantSupportNotification> = {}): TenantSupportNotification => ({
  id: 'notif-001',
  tenantId: TENANT_A,
  type: 'support_reply',
  severity: 'info',
  title: 'O suporte respondeu seu chamado',
  message: 'Abra o ticket para ver a resposta.',
  supportTicketId: 'ticket-001',
  isRead: false,
  readAt: null,
  metadata: null,
  createdAt: new Date('2026-01-01T10:00:00Z'),
  ...overrides,
} as TenantSupportNotification);

describe('TenantNotificationService', () => {
  let service: TenantNotificationService;
  let repo: any;

  beforeEach(async () => {
    repo = {
      create: jest.fn(),
      save: jest.fn(),
      findOne: jest.fn(),
      findAndCount: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TenantNotificationService,
        { provide: getRepositoryToken(TenantSupportNotification), useValue: repo },
      ],
    }).compile();

    service = module.get<TenantNotificationService>(TenantNotificationService);
  });

  describe('create', () => {
    it('cria notificação com tenantId obrigatório', async () => {
      const notif = makeNotif();
      repo.create.mockReturnValue(notif);
      repo.save.mockResolvedValue(notif);

      const result = await service.create({
        tenantId: TENANT_A,
        type: 'support_reply',
        title: 'O suporte respondeu seu chamado',
        supportTicketId: 'ticket-001',
      });

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT_A }));
      expect(result?.id).toBe('notif-001');
    });

    it('retorna null (non-blocking) se save falhar', async () => {
      repo.create.mockReturnValue(makeNotif());
      repo.save.mockRejectedValue(new Error('DB error'));

      const result = await service.create({ tenantId: TENANT_A, type: 'support_reply', title: 'Teste' });
      expect(result).toBeNull();
    });

    it('usa severity info por padrão', async () => {
      const notif = makeNotif();
      repo.create.mockReturnValue(notif);
      repo.save.mockResolvedValue(notif);

      await service.create({ tenantId: TENANT_A, type: 'support_reply', title: 'Teste' });

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ severity: 'info' }));
    });

    it('usa severity success quando especificado', async () => {
      const notif = makeNotif({ severity: 'success' });
      repo.create.mockReturnValue(notif);
      repo.save.mockResolvedValue(notif);

      await service.create({ tenantId: TENANT_A, type: 'support_resolved', severity: 'success', title: 'Resolvido' });

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
    });
  });

  describe('listForTenant', () => {
    it('retorna apenas notificações do tenant autenticado', async () => {
      const notifs = [makeNotif(), makeNotif({ id: 'notif-002' })];
      repo.findAndCount.mockResolvedValue([notifs, 2]);
      repo.count.mockResolvedValue(2);

      const result = await service.listForTenant(TENANT_A);

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: TENANT_A }) }),
      );
      expect(result.data).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.unread).toBe(2);
    });

    it('tenant B não recebe notificações do tenant A', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);
      repo.count.mockResolvedValue(0);

      const result = await service.listForTenant(TENANT_B);

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: TENANT_B }) }),
      );
      expect(result.data).toHaveLength(0);
    });

    it('safe response não contém tenantId exposto', async () => {
      const notif = makeNotif();
      repo.findAndCount.mockResolvedValue([[notif], 1]);
      repo.count.mockResolvedValue(1);

      const result = await service.listForTenant(TENANT_A);
      const dto = result.data[0];

      expect((dto as any).tenantId).toBeUndefined();
      expect(dto.id).toBeDefined();
      expect(dto.type).toBeDefined();
      expect(dto.isRead).toBeDefined();
    });
  });

  describe('countUnread', () => {
    it('retorna contagem de não lidas apenas do tenant', async () => {
      repo.count.mockResolvedValue(3);

      const count = await service.countUnread(TENANT_A);

      expect(repo.count).toHaveBeenCalledWith({ where: { tenantId: TENANT_A, isRead: false } });
      expect(count).toBe(3);
    });

    it('retorna 0 se não houver não lidas', async () => {
      repo.count.mockResolvedValue(0);
      expect(await service.countUnread(TENANT_B)).toBe(0);
    });
  });

  describe('markRead', () => {
    it('marca como lida se notificação pertence ao tenant', async () => {
      repo.findOne.mockResolvedValue(makeNotif());
      repo.update.mockResolvedValue({ affected: 1 });

      await service.markRead('notif-001', TENANT_A);

      expect(repo.update).toHaveBeenCalledWith('notif-001', expect.objectContaining({ isRead: true }));
    });

    it('lança ForbiddenException se tenant errado tenta marcar como lida', async () => {
      repo.findOne.mockResolvedValue(makeNotif({ tenantId: TENANT_A }));

      await expect(service.markRead('notif-001', TENANT_B)).rejects.toThrow(ForbiddenException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('lança NotFoundException se notificação não existe', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(service.markRead('inexistente', TENANT_A)).rejects.toThrow(NotFoundException);
    });
  });

  describe('markAllRead', () => {
    it('usa WHERE tenant_id para não afetar outros tenants', async () => {
      const qb: any = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 2 }),
      };
      repo.createQueryBuilder.mockReturnValue(qb);

      await service.markAllRead(TENANT_A);

      expect(qb.where).toHaveBeenCalledWith(
        expect.stringContaining('tenant_id'),
        expect.objectContaining({ tenantId: TENANT_A }),
      );
    });
  });
});
