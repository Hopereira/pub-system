import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SuperAdminService } from '../services/super-admin.service';
import { LifecycleType, TenantStatus } from '../entities/tenant.entity';

const actor = {
  id: 'super-admin-id',
  email: 'super@admin.com',
  ip: '127.0.0.1',
  userAgent: 'Jest',
};

const makeTenant = (overrides: Record<string, any> = {}) => ({
  id: 'tenant-1',
  nome: 'Bar Teste',
  slug: 'bar-teste',
  status: TenantStatus.ATIVO,
  lifecycleType: LifecycleType.NORMAL,
  config: {},
  ...overrides,
});

const makeQueryBuilder = (admin: any = null) => ({
  innerJoin: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  getOne: jest.fn().mockResolvedValue(admin),
});

const makeService = ({
  tenant = makeTenant(),
  admin = { id: 'admin-1', nome: 'Admin', email: 'admin@tenant.com', cargo: 'ADMIN' },
  emailReject = false,
}: {
  tenant?: any;
  admin?: any;
  emailReject?: boolean;
} = {}) => {
  const tenantRepository = {
    findOne: jest.fn().mockResolvedValue(tenant),
    save: jest.fn(async (data) => data),
  };
  const funcionarioRepository = {
    findOne: jest.fn().mockResolvedValue(admin),
    createQueryBuilder: jest.fn().mockReturnValue(makeQueryBuilder(admin)),
  };
  const auditService = {
    log: jest.fn().mockResolvedValue({ id: 'audit-1' }),
  };
  const timeline = {
    recordEvent: jest.fn(),
  };
  const cloudflareDnsService = {
    deleteSubdomain: jest.fn().mockResolvedValue(false),
  };
  const emailService = {
    sendTenantSuspendedEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
    sendTenantDeactivatedEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
    sendTenantScheduledDeletionEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
  };

  if (emailReject) {
    emailService.sendTenantSuspendedEmail.mockRejectedValue(new Error('SMTP down'));
    emailService.sendTenantDeactivatedEmail.mockRejectedValue(new Error('SMTP down'));
  }

  const noopRepository = {
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    save: jest.fn(),
    createQueryBuilder: jest.fn().mockReturnValue(makeQueryBuilder()),
  };

  const service = new SuperAdminService(
    timeline as any,
    tenantRepository as any,
    funcionarioRepository as any,
    noopRepository as any,
    noopRepository as any,
    noopRepository as any,
    noopRepository as any,
    noopRepository as any,
    noopRepository as any,
    noopRepository as any,
    { query: jest.fn().mockResolvedValue([]) } as any,
    cloudflareDnsService as any,
    auditService as any,
    emailService as any,
  );

  return { service, tenantRepository, funcionarioRepository, auditService, timeline, cloudflareDnsService, emailService };
};

describe('SuperAdminService tenant lifecycle emails', () => {
  describe('trial end-date semantics', () => {
    const trialEndsAt = new Date('2026-07-23T12:00:00.000Z');

    it('clears and audits the end date when ending a trial manually', async () => {
      const { service, tenantRepository, auditService, timeline } = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt }),
      });

      await service.endTrial('tenant-1', 'Encerramento solicitado', actor);

      expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.INATIVO,
        trialEndsAt: null,
      }));
      expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
        oldData: expect.objectContaining({ status: TenantStatus.TRIAL, trialEndsAt }),
        newData: expect.objectContaining({ trialEndDateCleared: true }),
      }));
      expect(timeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
        metadata: expect.objectContaining({ previousTrialEndsAt: trialEndsAt, trialEndDateCleared: true }),
      }));
    });

    it('clears the date when suspending an expired trial', async () => {
      const expiredAt = new Date(Date.now() - 1);
      const { service, tenantRepository } = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt: expiredAt }),
      });

      await service.suspendByTrial('tenant-1', 'Trial vencido', actor);

      expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.SUSPENSO,
        trialEndsAt: null,
      }));
    });

    it('clears the date in generic suspension and soft delete of a trial', async () => {
      const suspended = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt }),
      });
      await suspended.service.suspendTenant('tenant-1', 'Suspensão administrativa', actor);
      expect(suspended.tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.SUSPENSO,
        trialEndsAt: null,
      }));

      const deleted = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt }),
      });
      await deleted.service.deleteTenant('tenant-1', 'Encerramento administrativo', actor);
      expect(deleted.tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.INATIVO,
        trialEndsAt: null,
      }));
    });

    it('clears a residual date while reactivating and cancelling deletion', async () => {
      const { service, tenantRepository } = makeService({
        tenant: makeTenant({
          status: TenantStatus.SUSPENSO,
          trialEndsAt,
          scheduledDeletionAt: new Date('2026-08-01T12:00:00.000Z'),
        }),
      });

      await service.reactivateTenant('tenant-1', 'Reativação aprovada', actor);

      expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.ATIVO,
        trialEndsAt: null,
        scheduledDeletionAt: null,
      }));
    });

    it('converts a trial to an active DEMO_INTERNAL and clears its date', async () => {
      const { service, tenantRepository } = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt }),
      });

      await service.markAsDemo('tenant-1', 'Uso interno', actor);

      expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.ATIVO,
        lifecycleType: LifecycleType.DEMO_INTERNAL,
        trialEndsAt: null,
      }));
    });

    it('keeps the current trial and updates its end date when extending it', async () => {
      const { service, tenantRepository } = makeService({
        tenant: makeTenant({ status: TenantStatus.TRIAL, trialEndsAt }),
      });

      await service.extendTrial('tenant-1', 3, 'Extensão aprovada', actor);

      expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        status: TenantStatus.TRIAL,
        trialEndsAt: expect.any(Date),
      }));
    });
  });

  describe('suspendTenant', () => {
    it('envia e-mail para o admin do tenant quando suspensão é bem-sucedida', async () => {
      const { service, emailService } = makeService();

      await service.suspendTenant('tenant-1', 'Inadimplência confirmada', actor);

      expect(emailService.sendTenantSuspendedEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'admin@tenant.com',
          nomeEstabelecimento: 'Bar Teste',
          slug: 'bar-teste',
          nomeAdmin: 'Admin',
          reason: 'Inadimplência confirmada',
          actorEmail: actor.email,
        }),
      );
    });

    it('continua a suspensão se o e-mail falhar', async () => {
      const { service, tenantRepository } = makeService({ emailReject: true });

      await expect(service.suspendTenant('tenant-1', 'Inadimplência confirmada', actor)).resolves.toEqual(
        expect.objectContaining({ status: TenantStatus.SUSPENSO }),
      );
      expect(tenantRepository.save).toHaveBeenCalled();
    });

    it('continua a suspensão e não envia e-mail se não houver adminEmail', async () => {
      const { service, emailService } = makeService({ admin: null });

      await expect(service.suspendTenant('tenant-1', 'Inadimplência confirmada', actor)).resolves.toEqual(
        expect.objectContaining({ status: TenantStatus.SUSPENSO }),
      );
      expect(emailService.sendTenantSuspendedEmail).not.toHaveBeenCalled();
    });

    it('não envia e-mail se a operação falhar antes de persistir', async () => {
      const { service, emailService } = makeService({ tenant: null });

      await expect(service.suspendTenant('tenant-1', 'Inadimplência confirmada', actor)).rejects.toThrow(ForbiddenException);
      expect(emailService.sendTenantSuspendedEmail).not.toHaveBeenCalled();
    });
  });

  describe('deleteTenant', () => {
    it('envia e-mail para o admin do tenant quando soft delete é bem-sucedido', async () => {
      const { service, emailService } = makeService();

      await service.deleteTenant('tenant-1', 'Contrato encerrado pelo cliente', actor);

      expect(emailService.sendTenantDeactivatedEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'admin@tenant.com',
          nomeEstabelecimento: 'Bar Teste',
          slug: 'bar-teste',
          nomeAdmin: 'Admin',
          reason: 'Contrato encerrado pelo cliente',
          actorEmail: actor.email,
        }),
      );
    });

    it('continua o soft delete se o e-mail falhar', async () => {
      const { service } = makeService({ emailReject: true });

      await expect(service.deleteTenant('tenant-1', 'Contrato encerrado pelo cliente', actor)).resolves.toEqual({
        success: true,
        message: 'Tenant Bar Teste deletado com sucesso',
      });
    });

    it('continua o soft delete e não envia e-mail se não houver adminEmail', async () => {
      const { service, emailService } = makeService({ admin: null });

      await expect(service.deleteTenant('tenant-1', 'Contrato encerrado pelo cliente', actor)).resolves.toEqual({
        success: true,
        message: 'Tenant Bar Teste deletado com sucesso',
      });
      expect(emailService.sendTenantDeactivatedEmail).not.toHaveBeenCalled();
    });

    it('não envia e-mail se a operação falhar antes de persistir', async () => {
      const { service, emailService } = makeService({ tenant: null });

      await expect(service.deleteTenant('tenant-1', 'Contrato encerrado pelo cliente', actor)).rejects.toThrow(NotFoundException);
      expect(emailService.sendTenantDeactivatedEmail).not.toHaveBeenCalled();
    });

    it('não envia e-mail para tenant DEMO_INTERNAL bloqueado', async () => {
      const { service, emailService } = makeService({ tenant: makeTenant({ lifecycleType: LifecycleType.DEMO_INTERNAL }) });

      await expect(service.deleteTenant('tenant-1', 'Contrato encerrado pelo cliente', actor)).rejects.toThrow(ForbiddenException);
      expect(emailService.sendTenantDeactivatedEmail).not.toHaveBeenCalled();
    });
  });
});
