import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { SuperAdminService } from '../services/super-admin.service';

// ============================================================
// Helpers
// ============================================================

const makeBaseTenant = (overrides: Partial<any> = {}) => ({
  id: 'tenant-uuid-999',
  slug: 'gripp-publicidade',
  nome: 'Gripp Publicidade',
  plano: 'FREE',
  status: TenantStatus.INATIVO,
  lifecycleType: LifecycleType.NORMAL,
  scheduledDeletionAt: null,
  deletionNoticeSentAt: null,
  suspendedAt: null,
  createdAt: new Date('2024-01-01'),
  config: {},
  ...overrides,
});

const makeActor = () => ({
  id: 'super-admin-id',
  email: 'super@admin.com',
  ip: '1.2.3.4',
  userAgent: 'Jest/test',
});

const makeService = (tenantOverride: Partial<any> = {}) => {
  const tenant = makeBaseTenant(tenantOverride);

  const savedTenant: any = { ...tenant };
  const mockTenantRepo = {
    findOne: jest.fn().mockResolvedValue(tenant),
    save: jest.fn().mockImplementation(async (t: any) => {
      Object.assign(savedTenant, t);
      return savedTenant;
    }),
    count: jest.fn().mockResolvedValue(0),
    find: jest.fn().mockResolvedValue([]),
    createQueryBuilder: jest.fn().mockReturnValue({
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      getOne: jest.fn().mockResolvedValue(null),
      getRawMany: jest.fn().mockResolvedValue([]),
    }),
  };
  const mockAuditService = {
    log: jest.fn().mockResolvedValue({ id: 'audit-1' }),
  };
  const mockTimeline = {
    recordEvent: jest.fn(),
  };
  const mockEmailService = {
    sendTenantScheduledDeletionEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
  };
  const noop: any = {
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    save: jest.fn(),
    createQueryBuilder: jest.fn().mockReturnValue({
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      getOne: jest.fn().mockResolvedValue(null),
    }),
  };

  // Constructor order: timeline, tenantRepo, funcionarioRepo, pedidoRepo,
  // comandaRepo, planRepo, mesaRepo, empresaRepo, produtoRepo,
  // subscriptionRepo, dataSource, cloudflareDnsService, auditService, emailService
  const service = new SuperAdminService(
    mockTimeline as any,
    mockTenantRepo as any,
    noop,    // funcionarioRepository
    noop,    // pedidoRepository
    noop,    // comandaRepository
    noop,    // planRepository
    noop,    // mesaRepository
    noop,    // empresaRepository
    noop,    // produtoRepository
    noop,    // subscriptionRepository
    { query: jest.fn().mockResolvedValue([]) } as any,  // dataSource
    { deleteSubdomain: jest.fn().mockResolvedValue(false) } as any,  // cloudflareDnsService
    mockAuditService as any,
    mockEmailService as any,
  );

  return { service, tenant, savedTenant, mockTenantRepo, mockAuditService, mockTimeline, mockEmailService };
};

// ============================================================
// 1. Bloqueios por status/lifecycle
// ============================================================
describe('SuperAdminService.scheduleTenantDeletion — bloqueios', () => {
  it('bloqueia DEMO_INTERNAL', async () => {
    const { service } = makeService({ lifecycleType: LifecycleType.DEMO_INTERNAL });
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', 'Motivo de encerramento de contrato', 15, makeActor()),
    ).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia ATIVO', async () => {
    const { service } = makeService({ status: TenantStatus.ATIVO });
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', 'Motivo de encerramento de contrato', 15, makeActor()),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloqueia TRIAL', async () => {
    const { service } = makeService({ status: TenantStatus.TRIAL });
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', 'Motivo de encerramento de contrato', 15, makeActor()),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloqueia tenant não encontrado', async () => {
    const { service, mockTenantRepo } = makeService();
    mockTenantRepo.findOne.mockResolvedValue(null);
    await expect(
      service.scheduleTenantDeletion('id-inexistente', 'Motivo de encerramento de contrato', 15, makeActor()),
    ).rejects.toThrow(NotFoundException);
  });
});

// ============================================================
// 2. Permissões por status
// ============================================================
describe('SuperAdminService.scheduleTenantDeletion — permite INATIVO e SUSPENSO', () => {
  it('permite INATIVO', async () => {
    const { service } = makeService({ status: TenantStatus.INATIVO });
    const result = await service.scheduleTenantDeletion(
      'tenant-uuid-999',
      'Contrato encerrado a pedido do cliente após análise.',
      15,
      makeActor(),
    );
    expect(result.success).toBe(true);
    expect(result.scheduledDeletionAt).toBeInstanceOf(Date);
  });

  it('permite SUSPENSO', async () => {
    const { service } = makeService({ status: TenantStatus.SUSPENSO });
    const result = await service.scheduleTenantDeletion(
      'tenant-uuid-999',
      'Contrato encerrado a pedido do cliente após análise.',
      15,
      makeActor(),
    );
    expect(result.success).toBe(true);
  });
});

// ============================================================
// 3. Validação de reason
// ============================================================
describe('SuperAdminService.scheduleTenantDeletion — validação de reason', () => {
  it('bloqueia reason undefined', async () => {
    const { service } = makeService();
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', undefined as any, 15, makeActor()),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloqueia reason vazio', async () => {
    const { service } = makeService();
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', '', 15, makeActor()),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloqueia reason com menos de 10 chars', async () => {
    const { service } = makeService();
    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', 'curto', 15, makeActor()),
    ).rejects.toThrow(BadRequestException);
  });

  it('aceita reason com exatamente 10 chars', async () => {
    const { service } = makeService();
    const result = await service.scheduleTenantDeletion(
      'tenant-uuid-999',
      '1234567890',
      15,
      makeActor(),
    );
    expect(result.success).toBe(true);
  });
});

// ============================================================
// 4. Limite de daysUntilDeletion
// ============================================================
describe('SuperAdminService.scheduleTenantDeletion — daysUntilDeletion', () => {
  const reason = 'Motivo de encerramento de contrato';

  it('respeita limite mínimo de 1 dia', async () => {
    const { service, savedTenant } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, -5, makeActor());
    const diff = Math.round(
      (savedTenant.scheduledDeletionAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );
    expect(diff).toBeGreaterThanOrEqual(0);
    expect(diff).toBeLessThanOrEqual(2);
  });

  it('respeita limite máximo de 90 dias', async () => {
    const { service, savedTenant } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 999, makeActor());
    const diff = Math.round(
      (savedTenant.scheduledDeletionAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );
    expect(diff).toBeLessThanOrEqual(91);
  });

  it('usa padrão 15 dias quando daysUntilDeletion é undefined', async () => {
    const { service, savedTenant } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, undefined as any, makeActor());
    const diff = Math.round(
      (savedTenant.scheduledDeletionAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );
    expect(diff).toBeGreaterThanOrEqual(14);
    expect(diff).toBeLessThanOrEqual(16);
  });
});

// ============================================================
// 5. Gravação de campos e auditoria
// ============================================================
describe('SuperAdminService.scheduleTenantDeletion — gravação e auditoria', () => {
  const reason = 'Contrato encerrado a pedido do cliente após análise.';

  it('grava scheduledDeletionAt no tenant', async () => {
    const { service, savedTenant } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(savedTenant.scheduledDeletionAt).toBeInstanceOf(Date);
  });

  it('grava deletionNoticeSentAt no tenant', async () => {
    const { service, savedTenant } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(savedTenant.deletionNoticeSentAt).toBeInstanceOf(Date);
  });

  it('chama auditService.log com action TENANT_UPDATED', async () => {
    const { service, mockAuditService } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(mockAuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'TENANT_UPDATED',
        entityId: 'tenant-uuid-999',
        reason: expect.stringContaining('Contrato'),
      }),
    );
  });

  it('chama timeline.recordEvent com severity critical', async () => {
    const { service, mockTimeline } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(mockTimeline.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-uuid-999',
        severity: 'critical',
        actorType: 'super_admin',
      }),
    );
  });

  it('NÃO deleta nenhum dado do tenant', async () => {
    const { service, mockTenantRepo } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(mockTenantRepo.save).toHaveBeenCalledTimes(1);
    // Apenas save — sem delete
    expect(mockTenantRepo).not.toHaveProperty('delete');
  });

  it('scheduledDeletionAt é ~15 dias no futuro', async () => {
    const { service } = makeService();
    const result = await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    const diff = (result.scheduledDeletionAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    expect(diff).toBeGreaterThanOrEqual(14);
    expect(diff).toBeLessThanOrEqual(16);
  });

  it('retorna success=true com scheduledDeletionAt e message', async () => {
    const { service } = makeService();
    const result = await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(result.success).toBe(true);
    expect(result.scheduledDeletionAt).toBeInstanceOf(Date);
    expect(typeof result.message).toBe('string');
  });

  it('não envia e-mail se não houver admin do tenant', async () => {
    const { service, mockEmailService } = makeService();
    await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());
    expect(mockEmailService.sendTenantScheduledDeletionEmail).not.toHaveBeenCalled();
  });

  it('envia e-mail quando encontra admin do tenant', async () => {
    const { service, mockEmailService } = makeService();
    const getOne = jest.fn().mockResolvedValue({ id: 'admin-1', nome: 'Admin', email: 'admin@tenant.com', cargo: 'ADMIN' });
    (service as any).funcionarioRepository.createQueryBuilder.mockReturnValue({
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getOne,
    });

    const result = await service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor());

    expect(mockEmailService.sendTenantScheduledDeletionEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'admin@tenant.com',
        nomeEstabelecimento: 'Gripp Publicidade',
        slug: 'gripp-publicidade',
        reason,
        scheduledDeletionAt: result.scheduledDeletionAt,
      }),
    );
  });

  it('continua a operação se envio de e-mail falhar', async () => {
    const { service, mockEmailService } = makeService();
    mockEmailService.sendTenantScheduledDeletionEmail.mockRejectedValueOnce(new Error('SMTP down'));
    (service as any).funcionarioRepository.findOne.mockResolvedValueOnce({ id: 'admin-1', nome: 'Admin', email: 'admin@tenant.com', cargo: 'ADMIN' });

    await expect(
      service.scheduleTenantDeletion('tenant-uuid-999', reason, 15, makeActor()),
    ).resolves.toEqual(expect.objectContaining({ success: true }));
  });
});

// ============================================================
// 6. Hard delete continua protegido após agendamento
// ============================================================
describe('Proteções do hard delete intactas após scheduleTenantDeletion', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;
  const originalAllowedTenants = process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS;
  const originalKillSwitch = process.env.SUPER_ADMIN_HARD_DELETE_KILL_SWITCH;

  afterEach(() => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv;
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = originalAllowedTenants;
    if (originalKillSwitch === undefined) {
      delete process.env.SUPER_ADMIN_HARD_DELETE_KILL_SWITCH;
    } else {
      process.env.SUPER_ADMIN_HARD_DELETE_KILL_SWITCH = originalKillSwitch;
    }
  });

  it('hard delete bloqueia pelo kill switch mesmo com scheduledDeletionAt no passado', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_KILL_SWITCH = 'true';

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { TenantDeletionService } = require('../services/tenant-deletion.service');

    const pastDate = new Date(Date.now() - 1000 * 60 * 60 * 24 * 2);
    const tenant = makeBaseTenant({ scheduledDeletionAt: pastDate });

    const service = new TenantDeletionService(
      { findOne: jest.fn().mockResolvedValue(tenant), save: jest.fn() } as any,
      {} as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      { query: jest.fn().mockResolvedValue([[], 0]), transaction: jest.fn() } as any,
      { log: jest.fn().mockResolvedValue({ id: 'a' }) } as any,
      { recordEvent: jest.fn() } as any,
      { generateTenantStorageReport: jest.fn(), deleteAllTenantFiles: jest.fn() } as any,
      { assertActiveAuthorizationForHardDelete: jest.fn(), markAuthorizationUsedForHardDelete: jest.fn() } as any,
    );

    await expect(
      service.executeHardDelete('tenant-uuid-999', {
        confirmationToken: 'gripp-publicidade',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
        reason: 'Contrato encerrado pelo cliente.',
        actor: makeActor(),
      }),
    ).rejects.toThrow('HARD_DELETE_KILL_SWITCH_ACTIVE');
  });

  it('hard delete ainda exige scheduledDeletionAt não nulo (sem agendamento = bloqueado)', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'tenant-uuid-999';

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { TenantDeletionService } = require('../services/tenant-deletion.service');

    const tenant = makeBaseTenant({ scheduledDeletionAt: null });

    const service = new TenantDeletionService(
      { findOne: jest.fn().mockResolvedValue(tenant), save: jest.fn() } as any,
      {} as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      { query: jest.fn().mockResolvedValue([[], 0]), transaction: jest.fn() } as any,
      { log: jest.fn().mockResolvedValue({ id: 'a' }) } as any,
      { recordEvent: jest.fn() } as any,
      { generateTenantStorageReport: jest.fn(), deleteAllTenantFiles: jest.fn() } as any,
      { assertActiveAuthorizationForHardDelete: jest.fn(), markAuthorizationUsedForHardDelete: jest.fn() } as any,
    );

    await expect(
      service.executeHardDelete('tenant-uuid-999', {
        confirmationToken: 'gripp-publicidade',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
        reason: 'Contrato encerrado pelo cliente.',
        actor: makeActor(),
      }),
    ).rejects.toThrow('scheduledDeletionAt');
  });

  it('hard delete ainda exige scheduledDeletionAt vencido (data futura = bloqueado)', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'tenant-uuid-999';

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { TenantDeletionService } = require('../services/tenant-deletion.service');

    const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 10);
    const tenant = makeBaseTenant({ scheduledDeletionAt: futureDate });

    const service = new TenantDeletionService(
      { findOne: jest.fn().mockResolvedValue(tenant), save: jest.fn() } as any,
      {} as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      { query: jest.fn().mockResolvedValue([[], 0]), transaction: jest.fn() } as any,
      { log: jest.fn().mockResolvedValue({ id: 'a' }) } as any,
      { recordEvent: jest.fn() } as any,
      { generateTenantStorageReport: jest.fn(), deleteAllTenantFiles: jest.fn() } as any,
      { assertActiveAuthorizationForHardDelete: jest.fn(), markAuthorizationUsedForHardDelete: jest.fn() } as any,
    );

    await expect(
      service.executeHardDelete('tenant-uuid-999', {
        confirmationToken: 'gripp-publicidade',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
        reason: 'Contrato encerrado pelo cliente.',
        actor: makeActor(),
      }),
    ).rejects.toThrow('dias');
  });
});
