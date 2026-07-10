import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TenantHardDeleteAuthorizationService } from '../services/tenant-hard-delete-authorization.service';
import { LifecycleType, TenantStatus } from '../entities/tenant.entity';
import { SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT } from '../dto/hard-delete-authorization.dto';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';

const PAST_DATE = new Date(Date.now() - 1000 * 60 * 60 * 24);
const FUTURE_DATE = new Date(Date.now() + 1000 * 60 * 60 * 24);

const makeTenant = (overrides: Partial<any> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'bar-teste',
  nome: 'Bar Teste',
  status: TenantStatus.INATIVO,
  lifecycleType: LifecycleType.NORMAL,
  scheduledDeletionAt: PAST_DATE,
  ...overrides,
});

const makeReport = (overrides: Partial<any> = {}) => ({
  tenantId: '11111111-1111-4111-8111-111111111111',
  tenantSlug: 'bar-teste',
  tenantNome: 'Bar Teste',
  scheduledDeletionAt: PAST_DATE,
  suspendedAt: new Date(),
  dryRun: true,
  blocked: false,
  items: [],
  totalRows: 0,
  storage: {
    prefix: 'tenants/11111111-1111-4111-8111-111111111111/',
    objectCount: 0,
    totalBytes: 0,
    examples: [],
    includedPrefixes: [],
    blockedUnsafeObjects: [],
  },
  generatedAt: new Date(),
  ...overrides,
});

const actor = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'super@example.com',
  ip: '127.0.0.1',
  userAgent: 'jest',
};

const originalHardDeleteEnabled = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;
const originalHardDeleteAllowedTenants = process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS;

beforeEach(() => {
  process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
  process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = '11111111-1111-4111-8111-111111111111';
});

afterAll(() => {
  if (originalHardDeleteEnabled === undefined) {
    delete process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;
  } else {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalHardDeleteEnabled;
  }

  if (originalHardDeleteAllowedTenants === undefined) {
    delete process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS;
  } else {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = originalHardDeleteAllowedTenants;
  }
});

const makeActiveAuthorization = (overrides: Partial<any> = {}) => ({
  id: 'auth-1',
  tenantId: '11111111-1111-4111-8111-111111111111',
  tenantSlugSnapshot: 'bar-teste',
  tenantNameSnapshot: 'Bar Teste',
  requestedByUserId: actor.id,
  requestedByEmail: actor.email,
  reason: 'Motivo válido para autorização.',
  expiresAt: new Date(Date.now() + 1000 * 60 * 10),
  usedAt: null,
  usedByUserId: null,
  revokedAt: null,
  revokedByUserId: null,
  revokeReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

function buildService(options: {
  tenant?: any;
  activeAuthorization?: any;
  subscription?: any;
  deletionReport?: any;
  reportError?: Error;
} = {}) {
  const tenant = Object.prototype.hasOwnProperty.call(options, 'tenant') ? options.tenant : makeTenant();
  const activeAuthorization = options.activeAuthorization ?? null;
  const deletionReport = options.deletionReport ?? makeReport();

  const authorizationRepo = {
    findOne: jest.fn().mockResolvedValue(activeAuthorization),
    create: jest.fn((data) => ({
      id: 'auth-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    })),
    save: jest.fn(async (entity) => ({
      createdAt: entity.createdAt ?? new Date(),
      updatedAt: new Date(),
      ...entity,
    })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const tenantRepo = {
    findOne: jest.fn().mockResolvedValue(tenant),
  };
  const subscriptionRepo = {
    findOne: jest.fn().mockResolvedValue(options.subscription ?? null),
  };
  const tenantDeletionService = {
    generateDeletionReport: options.reportError
      ? jest.fn().mockRejectedValue(options.reportError)
      : jest.fn().mockResolvedValue(deletionReport),
    executeHardDelete: jest.fn(),
    checkHardDeleteAllowlist: jest.fn((tenantToCheck: any) => {
      const entries = (process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);

      if (!entries.includes(tenantToCheck.id) && !entries.includes(tenantToCheck.slug)) {
        return { blocked: true, reason: 'HARD_DELETE_TENANT_NOT_ALLOWLISTED' };
      }

      return { blocked: false };
    }),
  };
  const auditService = {
    log: jest.fn().mockResolvedValue({ id: 'audit-1' }),
  };
  const timeline = {
    recordEvent: jest.fn(),
  };

  const service = new TenantHardDeleteAuthorizationService(
    authorizationRepo as any,
    tenantRepo as any,
    subscriptionRepo as any,
    tenantDeletionService as any,
    auditService as any,
    timeline as any,
  );

  return { service, authorizationRepo, tenantRepo, subscriptionRepo, tenantDeletionService, auditService, timeline, tenant };
}

const validAuthorizeDto = {
  reason: 'Contrato encerrado e prazo legal concluído.',
  confirmationToken: 'bar-teste',
  confirmText: HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT,
  expiresInMinutes: 15,
};

describe('TenantHardDeleteAuthorizationService — eligibility', () => {
  it('retorna eligibility positiva para tenant elegível', async () => {
    const { service } = buildService();
    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(true);
    expect(result.canExecuteHardDelete).toBe(false);
    expect(result.reasons).toEqual([]);
    expect(result.deletionReport?.tenantSlug).toBe('bar-teste');
    expect(result.storageReport?.blockedUnsafeObjects).toEqual([]);
    expect(result.backupStatus.status).toBe('unknown');
  });

  it.each([
    ['ATIVO', makeTenant({ status: TenantStatus.ATIVO }), 'Tenant está ATIVO'],
    ['TRIAL', makeTenant({ status: TenantStatus.TRIAL }), 'Tenant está em TRIAL'],
    ['DEMO_INTERNAL', makeTenant({ lifecycleType: LifecycleType.DEMO_INTERNAL }), 'DEMO_INTERNAL'],
    ['sem scheduledDeletionAt', makeTenant({ scheduledDeletionAt: null }), 'scheduledDeletionAt'],
    ['scheduledDeletionAt futuro', makeTenant({ scheduledDeletionAt: FUTURE_DATE }), 'ainda não venceu'],
  ])('bloqueia autorização para tenant %s', async (_case, tenant, expectedReason) => {
    const { service } = buildService({ tenant });
    const result = await service.getEligibility(tenant.id, actor);

    expect(result.canRequestAuthorization).toBe(false);
    expect(result.reasons.join(' ')).toContain(expectedReason);
  });

  it('bloqueia quando há assinatura ativa', async () => {
    const { service } = buildService({
      subscription: { id: 'sub-1', status: SubscriptionStatus.ACTIVE },
    });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(false);
    expect(result.reasons).toContain('Tenant possui assinatura ativa.');
  });

  it('bloqueia quando deletion report falha', async () => {
    const { service } = buildService({ reportError: new Error('storage indisponível') });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(false);
    expect(result.deletionReport).toBeNull();
    expect(result.reasons.join(' ')).toContain('Deletion report falhou');
  });

  it('bloqueia quando storage report contém blockedUnsafeObjects', async () => {
    const { service } = buildService({
      deletionReport: makeReport({
        storage: {
          ...makeReport().storage,
          blockedUnsafeObjects: ['produtos.urlImagem: https://cdn.example.com/outro-tenant/img.png'],
        },
      }),
    });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(false);
    expect(result.reasons).toContain('Storage report contém blockedUnsafeObjects.');
  });

  it('inclui autorização ativa no retorno', async () => {
    const activeAuthorization = makeActiveAuthorization();
    const { service } = buildService({ activeAuthorization });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.activeAuthorization?.id).toBe('auth-1');
    expect(result.canRequestAuthorization).toBe(false);
    expect(result.canExecuteHardDelete).toBe(true);
  });

  it('bloqueia execução quando há autorização ativa mas SUPER_ADMIN_HARD_DELETE_ENABLED=false', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'false';
    const { service } = buildService({ activeAuthorization: makeActiveAuthorization() });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(false);
    expect(result.canExecuteHardDelete).toBe(false);
    expect(result.reasons).toContain('HARD_DELETE_DISABLED');
  });

  it('permite solicitar autorização com env false, mas bloqueia execução final', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'false';
    const { service } = buildService();

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canRequestAuthorization).toBe(true);
    expect(result.canExecuteHardDelete).toBe(false);
    expect(result.reasons).toContain('HARD_DELETE_DISABLED');
  });

  it('bloqueia execução quando há autorização ativa mas tenant está fora da allowlist operacional', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'outro-tenant';
    const { service } = buildService({ activeAuthorization: makeActiveAuthorization() });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canExecuteHardDelete).toBe(false);
    expect(result.reasons).toContain('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
  });

  it('permite execução quando há autorização ativa, env true e tenant está na allowlist por id', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = '11111111-1111-4111-8111-111111111111';
    const { service } = buildService({ activeAuthorization: makeActiveAuthorization() });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canExecuteHardDelete).toBe(true);
    expect(result.reasons).not.toContain('HARD_DELETE_DISABLED');
    expect(result.reasons).not.toContain('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
  });

  it('permite execução quando há autorização ativa, env true e tenant está na allowlist por slug', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'bar-teste';
    const { service } = buildService({ activeAuthorization: makeActiveAuthorization() });

    const result = await service.getEligibility('11111111-1111-4111-8111-111111111111', actor);

    expect(result.canExecuteHardDelete).toBe(true);
    expect(result.reasons).not.toContain('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
  });

  it('retorna erro para tenant inexistente', async () => {
    const { service } = buildService({ tenant: null });
    await expect(service.getEligibility('missing', actor)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('TenantHardDeleteAuthorizationService — authorize', () => {
  it('cria autorização para tenant elegível com default de 15 minutos', async () => {
    const { service, authorizationRepo, auditService, timeline, tenantDeletionService } = buildService();

    const result = await service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      { ...validAuthorizeDto, expiresInMinutes: undefined },
      actor,
    );

    expect(result.id).toBe('auth-1');
    expect(authorizationRepo.save).toHaveBeenCalled();
    expect(authorizationRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      tenantSlugSnapshot: 'bar-teste',
      deletionReportSnapshot: expect.any(Object),
      storageReportSnapshot: expect.any(Object),
    }));
    expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_CREATED,
    }));
    expect(timeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Autorização de hard delete criada',
    }));
    expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
  });

  it('exige confirmationToken igual ao slug', async () => {
    const { service, auditService } = buildService();

    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      { ...validAuthorizeDto, confirmationToken: 'errado' },
      actor,
    )).rejects.toBeInstanceOf(ForbiddenException);

    expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_DENIED,
    }));
  });

  it('exige confirmText AUTORIZAR HARD DELETE', async () => {
    const { service } = buildService();

    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      { ...validAuthorizeDto, confirmText: 'EXCLUIR DEFINITIVAMENTE' },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exige reason válido', async () => {
    const { service } = buildService();
    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      { ...validAuthorizeDto, reason: 'curto' },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloqueia expiresInMinutes acima de 60', async () => {
    const { service } = buildService();
    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      { ...validAuthorizeDto, expiresInMinutes: 61 },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloqueia tenant não elegível', async () => {
    const { service } = buildService({ tenant: makeTenant({ status: TenantStatus.ATIVO }) });
    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      validAuthorizeDto,
      actor,
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia quando já existe autorização ativa', async () => {
    const { service } = buildService({
      activeAuthorization: {
        id: 'auth-active',
        tenantId: '11111111-1111-4111-8111-111111111111',
        tenantSlugSnapshot: 'bar-teste',
        tenantNameSnapshot: 'Bar Teste',
        requestedByUserId: actor.id,
        requestedByEmail: actor.email,
        reason: 'Autorização anterior.',
        expiresAt: new Date(Date.now() + 1000 * 60 * 10),
        usedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await expect(service.authorizeHardDelete(
      '11111111-1111-4111-8111-111111111111',
      validAuthorizeDto,
      actor,
    )).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('TenantHardDeleteAuthorizationService — revoke', () => {
  it('revoga autorização ativa', async () => {
    const activeAuthorization = {
      id: 'auth-1',
      tenantId: '11111111-1111-4111-8111-111111111111',
      tenantSlugSnapshot: 'bar-teste',
      tenantNameSnapshot: 'Bar Teste',
      requestedByUserId: actor.id,
      requestedByEmail: actor.email,
      reason: 'Autorização anterior.',
      expiresAt: new Date(Date.now() + 1000 * 60 * 10),
      usedAt: null,
      usedByUserId: null,
      revokedAt: null,
      revokedByUserId: null,
      revokeReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { service, authorizationRepo, auditService, timeline } = buildService({ activeAuthorization });

    const result = await service.revokeAuthorization(
      '11111111-1111-4111-8111-111111111111',
      { reason: 'Cancelamento operacional' },
      actor,
    );

    expect(result.revokedAt).toBeInstanceOf(Date);
    expect(authorizationRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      revokedByUserId: actor.id,
      revokeReason: 'Cancelamento operacional',
    }));
    expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_REVOKED,
    }));
    expect(timeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Autorização de hard delete revogada',
    }));
  });

  it('bloqueia revogação sem autorização ativa', async () => {
    const { service } = buildService();
    await expect(service.revokeAuthorization(
      '11111111-1111-4111-8111-111111111111',
      { reason: 'Cancelamento operacional' },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('TenantHardDeleteAuthorizationService — hard delete execution helpers', () => {
  it('assertActiveAuthorizationForHardDelete retorna autorização válida', async () => {
    const authorization = makeActiveAuthorization({ reason: 'Autorização para hard delete.' });
    const { service, authorizationRepo } = buildService();
    authorizationRepo.findOne.mockResolvedValueOnce(authorization);

    await expect(
      service.assertActiveAuthorizationForHardDelete('11111111-1111-4111-8111-111111111111'),
    ).resolves.toBe(authorization);
  });

  it.each([
    ['inexistente', null, 'HARD_DELETE_AUTHORIZATION_REQUIRED'],
    ['expirada', makeActiveAuthorization({ expiresAt: new Date(Date.now() - 1000) }), 'HARD_DELETE_AUTHORIZATION_EXPIRED'],
    ['revogada', makeActiveAuthorization({ revokedAt: new Date() }), 'HARD_DELETE_AUTHORIZATION_REVOKED'],
    ['usada', makeActiveAuthorization({ usedAt: new Date() }), 'HARD_DELETE_AUTHORIZATION_ALREADY_USED'],
  ])('assertActiveAuthorizationForHardDelete bloqueia autorização %s', async (_case, authorization, code) => {
    const { service, authorizationRepo } = buildService();
    authorizationRepo.findOne.mockResolvedValueOnce(authorization);

    await expect(
      service.assertActiveAuthorizationForHardDelete('11111111-1111-4111-8111-111111111111'),
    ).rejects.toThrow(code);
  });

  it('markAuthorizationUsedForHardDelete atualiza usedAt/usedByUserId via manager e registra audit', async () => {
    const { service, auditService } = buildService();
    const manager = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    await service.markAuthorizationUsedForHardDelete(
      '11111111-1111-4111-8111-111111111111',
      actor,
      manager as any,
    );

    expect(manager.update).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        tenantId: '11111111-1111-4111-8111-111111111111',
      }),
      expect.objectContaining({
        usedAt: expect.any(Date),
        usedByUserId: actor.id,
      }),
    );
    expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_REQUESTED,
      entityName: 'TenantHardDeleteAuthorization',
    }));
  });

  it('markAuthorizationUsedForHardDelete bloqueia quando affected rows é 0', async () => {
    const { service } = buildService();
    const manager = {
      update: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    await expect(
      service.markAuthorizationUsedForHardDelete(
        '11111111-1111-4111-8111-111111111111',
        actor,
        manager as any,
      ),
    ).rejects.toThrow('HARD_DELETE_AUTHORIZATION_CONSUME_FAILED');
  });
});
