import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TenantDeletionService, HARD_DELETE_CONFIRM_TEXT_FULL, HardDeleteParams } from '../services/tenant-deletion.service';
import { TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';

// ============================================================
// Helpers
// ============================================================

const PAST_DATE = new Date(Date.now() - 1000 * 60 * 60 * 24 * 2); // 2 dias atrás
const FUTURE_DATE = new Date(Date.now() + 1000 * 60 * 60 * 24 * 5); // 5 dias no futuro

const makeBaseTenant = (overrides: Partial<any> = {}) => ({
  id: 'tenant-uuid-123',
  slug: 'bar-teste',
  nome: 'Bar Teste',
  plano: 'FREE',
  status: TenantStatus.INATIVO,
  lifecycleType: LifecycleType.NORMAL,
  scheduledDeletionAt: PAST_DATE,
  suspendedAt: new Date(),
  createdAt: new Date('2024-01-01'),
  ...overrides,
});

const makeActor = () => ({
  id: 'super-admin-id',
  email: 'super@admin.com',
  ip: '1.2.3.4',
  userAgent: 'Jest/test',
});

const makeValidParams = (overrides: Partial<HardDeleteParams> = {}): HardDeleteParams => ({
  confirmationToken: 'bar-teste',
  confirmText: 'EXCLUIR DEFINITIVAMENTE',
  reason: 'Contrato encerrado pelo cliente após revisão.',
  actor: makeActor(),
  ...overrides,
});

const originalHardDeleteAllowedTenants = process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS;

beforeEach(() => {
  process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'tenant-uuid-123';
});

afterAll(() => {
  process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = originalHardDeleteAllowedTenants;
});

const makeService = (
  tenantOverride: Partial<any> = {},
  subOverride: any = null,
  authOverride: Partial<any> = {},
  dataSourceOverride: Partial<any> = {},
) => {
  const tenant = makeBaseTenant(tenantOverride);

  const mockTenantRepo = {
    findOne: jest.fn().mockResolvedValue(tenant),
    save: jest.fn().mockResolvedValue(tenant),
  };
  const mockSubRepo = {
    findOne: jest.fn().mockResolvedValue(subOverride),
  };
  const mockAuditService = {
    log: jest.fn().mockResolvedValue({ id: 'audit-1' }),
  };
  const mockTimeline = {
    recordEvent: jest.fn(),
  };
  const mockManager = {
    query: jest.fn().mockResolvedValue([[], 0]),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const mockDataSource = {
    query: jest.fn().mockResolvedValue([[], 0]),
    transaction: jest.fn().mockImplementation(async (cb: any) => {
      return cb(mockManager);
    }),
    ...dataSourceOverride,
  };
  const mockGcsStorage = {
    generateTenantStorageReport: jest.fn().mockResolvedValue({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 0,
      totalBytes: 0,
      examples: [],
      includedPrefixes: [],
    }),
    deleteAllTenantFiles: jest.fn().mockResolvedValue({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 0,
      totalBytes: 0,
      examples: [],
      includedPrefixes: [],
      deleted: 0,
      errors: 0,
    }),
  };
  const mockHardDeleteAuthorizationService = {
    assertActiveAuthorizationForHardDelete: jest.fn().mockResolvedValue({
      id: 'auth-1',
      tenantId: tenant.id,
      expiresAt: new Date(Date.now() + 1000 * 60 * 10),
      usedAt: null,
      revokedAt: null,
    }),
    markAuthorizationUsedForHardDelete: jest.fn().mockResolvedValue(undefined),
    ...authOverride,
  };

  const service = new TenantDeletionService(
    mockTenantRepo as any,
    {} as any,
    mockSubRepo as any,
    mockDataSource as any,
    mockAuditService as any,
    mockTimeline as any,
    mockGcsStorage as any,
    mockHardDeleteAuthorizationService as any,
  );

  return {
    service,
    tenant,
    mockTenantRepo,
    mockAuditService,
    mockTimeline,
    mockSubRepo,
    mockDataSource,
    mockManager,
    mockGcsStorage,
    mockHardDeleteAuthorizationService,
  };
};

// ============================================================
// 1. Feature flag
// ============================================================
describe('TenantDeletionService.executeHardDelete — feature flag', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  afterEach(() => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv;
  });

  it('bloqueia quando flag não está definida', async () => {
    delete process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;
    const { service, mockGcsStorage } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams())).rejects.toThrow(ForbiddenException);
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
  });

  it('bloqueia quando flag é "false"', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'false';
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia quando flag é "FALSE" (case sensitive)', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'FALSE';
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('permite quando flag é exatamente "true"', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
    const { service } = makeService();
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
  });
});

// ============================================================
// 2. Allowlist obrigatória por tenant
// ============================================================
describe('TenantDeletionService.executeHardDelete — allowlist de tenant', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('bloqueia quando SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS está ausente', async () => {
    delete process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS;
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia quando SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS está vazia', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = '   ';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia quando allowlist não contém tenant.id nem tenant.slug', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'outro-tenant,outro-slug';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('permite avançar quando allowlist contém tenant.id', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'tenant-uuid-123';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('permite avançar quando allowlist contém tenant.slug', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'bar-teste';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('aceita allowlist separada por vírgula com espaços', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = ' outro-tenant , tenant-uuid-123 , outro-slug ';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('ignora entradas vazias da allowlist', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = ' , , tenant-uuid-123, , ';
    const { service, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('bloqueio por allowlist não executa deletes e registra audit/timeline de bloqueio', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'tenant-nao-autorizado';
    const { service, mockAuditService, mockTimeline, mockDataSource, mockGcsStorage } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('HARD_DELETE_TENANT_NOT_ALLOWLISTED');
    await new Promise(r => setTimeout(r, 10));

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_BLOCKED,
      description: expect.stringContaining('HARD_DELETE_TENANT_NOT_ALLOWLISTED'),
    }));
    expect(mockTimeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'error',
      metadata: { blockReason: 'HARD_DELETE_TENANT_NOT_ALLOWLISTED' },
    }));
  });
});

// ============================================================
// 3. Autorização temporária obrigatória
// ============================================================
describe('TenantDeletionService.executeHardDelete — autorização temporária', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it.each([
    ['sem autorização ativa', 'HARD_DELETE_AUTHORIZATION_REQUIRED'],
    ['autorização expirada', 'HARD_DELETE_AUTHORIZATION_EXPIRED'],
    ['autorização revogada', 'HARD_DELETE_AUTHORIZATION_REVOKED'],
    ['autorização já usada', 'HARD_DELETE_AUTHORIZATION_ALREADY_USED'],
  ])('bloqueia %s antes de storage cleanup e transação', async (_case, code) => {
    const { service, mockGcsStorage, mockDataSource, mockHardDeleteAuthorizationService, mockAuditService } = makeService(
      {},
      null,
      {
        assertActiveAuthorizationForHardDelete: jest.fn().mockRejectedValue(new ForbiddenException(code)),
      },
    );

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(code);

    expect(mockHardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete).toHaveBeenCalledWith('tenant-uuid-123');
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: AuditAction.TENANT_HARD_DELETE_BLOCKED,
      description: expect.stringContaining(code),
    }));
  });

  it('mantém feature flag como bloqueio mesmo com autorização válida', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'false';
    const { service, mockHardDeleteAuthorizationService, mockGcsStorage, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);

    expect(mockHardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete).not.toHaveBeenCalled();
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
  });

  it('mantém allowlist como bloqueio mesmo com autorização válida', async () => {
    process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS = 'outro-tenant';
    const { service, mockHardDeleteAuthorizationService, mockGcsStorage, mockDataSource } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('HARD_DELETE_TENANT_NOT_ALLOWLISTED');

    expect(mockHardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete).not.toHaveBeenCalled();
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('mantém confirmText como bloqueio mesmo com autorização válida', async () => {
    const { service, mockHardDeleteAuthorizationService, mockGcsStorage, mockDataSource } = makeService();

    await expect(
      service.executeHardDelete('tenant-uuid-123', makeValidParams({ confirmText: 'AUTORIZAR HARD DELETE' })),
    ).rejects.toThrow(BadRequestException);

    expect(mockHardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete).not.toHaveBeenCalled();
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('mantém scheduledDeletionAt futuro como bloqueio mesmo com autorização válida', async () => {
    const { service, mockHardDeleteAuthorizationService, mockGcsStorage, mockDataSource } = makeService({
      scheduledDeletionAt: FUTURE_DATE,
    });

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow('dias');

    expect(mockHardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete).not.toHaveBeenCalled();
    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('com autorização válida executa storage, transação e marca usedAt/usedByUserId', async () => {
    const { service, mockGcsStorage, mockDataSource, mockManager, mockHardDeleteAuthorizationService } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();

    expect(mockGcsStorage.deleteAllTenantFiles).toHaveBeenCalledWith('tenant-uuid-123');
    expect(mockDataSource.transaction).toHaveBeenCalled();
    expect(mockHardDeleteAuthorizationService.markAuthorizationUsedForHardDelete).toHaveBeenCalledWith(
      'tenant-uuid-123',
      expect.objectContaining({ id: 'super-admin-id' }),
      mockManager,
    );
  });

  it('se storage cleanup falhar, não marca usedAt e não chama transaction', async () => {
    const { service, mockDataSource, mockHardDeleteAuthorizationService, mockGcsStorage } = makeService();
    mockGcsStorage.deleteAllTenantFiles.mockRejectedValueOnce(new Error('GCS down'));

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(
      'Falha durante a limpeza de storage',
    );

    expect(mockHardDeleteAuthorizationService.markAuthorizationUsedForHardDelete).not.toHaveBeenCalled();
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('se a transação falhar antes do final, não marca usedAt', async () => {
    const manager = {
      query: jest.fn().mockResolvedValue([[], 0]),
      delete: jest.fn().mockRejectedValueOnce(new Error('DB down')),
      update: jest.fn(),
    };
    const { service, mockHardDeleteAuthorizationService } = makeService(
      {},
      null,
      {},
      { transaction: jest.fn().mockImplementation(async (cb: any) => cb(manager)) },
    );

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(
      'Falha durante a exclusão do tenant',
    );

    expect(mockHardDeleteAuthorizationService.markAuthorizationUsedForHardDelete).not.toHaveBeenCalled();
  });

  it('affected rows 0 ao consumir autorização aborta a transação', async () => {
    const { service, mockHardDeleteAuthorizationService } = makeService(
      {},
      null,
      {
        markAuthorizationUsedForHardDelete: jest.fn().mockRejectedValue(new ForbiddenException('HARD_DELETE_AUTHORIZATION_CONSUME_FAILED')),
      },
    );

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(
      'Falha durante a exclusão do tenant',
    );

    expect(mockHardDeleteAuthorizationService.markAuthorizationUsedForHardDelete).toHaveBeenCalled();
  });

  it('não inclui tenant_hard_delete_authorizations na lista de tabelas removidas', async () => {
    const { service, mockManager } = makeService();

    await service.executeHardDelete('tenant-uuid-123', makeValidParams());

    const executedSql = mockManager.query.mock.calls.map((call) => call[0]).join('\n');
    expect(executedSql).not.toContain('tenant_hard_delete_authorizations');
  });
});

// ============================================================
// 4. Deletion report — storage
// ============================================================
describe('TenantDeletionService.generateDeletionReport — storage', () => {
  it('inclui objectCount, totalBytes, examples e prefixo seguro do tenant', async () => {
    const { service, mockGcsStorage } = makeService();
    mockGcsStorage.generateTenantStorageReport.mockResolvedValueOnce({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 2,
      totalBytes: 1536,
      examples: [
        'tenants/tenant-uuid-123/produtos/a.png',
        'tenants/tenant-uuid-123/support/ticket/b.pdf',
      ],
      includedPrefixes: [
        'tenants/tenant-uuid-123/produtos/',
        'tenants/tenant-uuid-123/support/',
      ],
    });

    const report = await service.generateDeletionReport('tenant-uuid-123');

    expect(mockGcsStorage.generateTenantStorageReport).toHaveBeenCalledWith('tenant-uuid-123', 10);
    expect(report.storage).toEqual(expect.objectContaining({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 2,
      totalBytes: 1536,
      examples: [
        'tenants/tenant-uuid-123/produtos/a.png',
        'tenants/tenant-uuid-123/support/ticket/b.pdf',
      ],
      blockedUnsafeObjects: [],
    }));
  });

  it('registra referências fora do prefixo seguro em blockedUnsafeObjects', async () => {
    const { service, mockDataSource } = makeService();
    mockDataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT(*)')) {
        return [{ count: 0 }];
      }
      if (sql.includes('FROM "produtos"')) {
        return [{ value: 'https://storage.googleapis.com/bucket/global/produtos/legacy.png' }];
      }
      if (sql.includes('FROM "support_attachments"')) {
        return [{ value: 'tenants/tenant-uuid-123/support/ticket/file.png' }];
      }
      return [];
    });

    const report = await service.generateDeletionReport('tenant-uuid-123');

    expect(report.storage.blockedUnsafeObjects).toContain(
      'produtos.urlImagem: https://storage.googleapis.com/bucket/global/produtos/legacy.png',
    );
    expect(report.storage.blockedUnsafeObjects.join(' ')).not.toContain('tenants/tenant-uuid-123/support');
  });

  it('inclui tabelas de suporte no report de banco', async () => {
    const { service } = makeService();

    const report = await service.generateDeletionReport('tenant-uuid-123');
    const tables = report.items.map((item) => item.table);

    expect(tables).toContain('support_attachments');
    expect(tables).toContain('support_ticket_comments');
    expect(tables).toContain('support_ticket_events');
    expect(tables).toContain('support_tickets');
  });
});

// ============================================================
// 4. Storage cleanup
// ============================================================
describe('TenantDeletionService.executeHardDelete — storage cleanup', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('quando storage cleanup passa, chama transação DB', async () => {
    const { service, mockDataSource, mockGcsStorage } = makeService();

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();

    expect(mockGcsStorage.deleteAllTenantFiles).toHaveBeenCalledWith('tenant-uuid-123');
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('quando storage cleanup falha, aborta antes da transação DB', async () => {
    const { service, mockDataSource, mockGcsStorage } = makeService();
    mockGcsStorage.deleteAllTenantFiles.mockResolvedValueOnce({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 2,
      totalBytes: 100,
      examples: [],
      includedPrefixes: [],
      deleted: 1,
      errors: 1,
    });

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(
      'Falha durante a limpeza de storage do tenant',
    );

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('tenant ATIVO bloqueia antes do storage cleanup', async () => {
    const { service, mockGcsStorage } = makeService({ status: TenantStatus.ATIVO });

    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);

    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
  });

  it('confirmationToken errado bloqueia antes do storage cleanup', async () => {
    const { service, mockGcsStorage } = makeService();

    await expect(
      service.executeHardDelete('tenant-uuid-123', makeValidParams({ confirmationToken: 'slug-errado' })),
    ).rejects.toThrow(ForbiddenException);

    expect(mockGcsStorage.deleteAllTenantFiles).not.toHaveBeenCalled();
  });

  it('registra timeline de storage cleanup quando remove objetos', async () => {
    const { service, mockTimeline, mockGcsStorage } = makeService();
    mockGcsStorage.deleteAllTenantFiles.mockResolvedValueOnce({
      prefix: 'tenants/tenant-uuid-123/',
      objectCount: 1,
      totalBytes: 512,
      examples: ['tenants/tenant-uuid-123/produtos/a.png'],
      includedPrefixes: ['tenants/tenant-uuid-123/produtos/'],
      deleted: 1,
      errors: 0,
    });

    await service.executeHardDelete('tenant-uuid-123', makeValidParams());

    expect(mockTimeline.recordEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'tenant_hard_delete_requested',
      metadata: expect.objectContaining({
        phase: 'storage_cleanup',
        prefix: 'tenants/tenant-uuid-123/',
        objectCount: 1,
        totalBytes: 512,
        deleted: 1,
      }),
    }));
  });
});

// ============================================================
// 5. Validação de reason
// ============================================================
describe('TenantDeletionService.executeHardDelete — validação de reason', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('bloqueia reason undefined', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ reason: undefined as any }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia reason vazio', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ reason: '' }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia reason com menos de 10 chars', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ reason: 'curto' }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia reason com exatamente 9 chars', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ reason: '123456789' }))).rejects.toThrow(BadRequestException);
  });

  it('aceita reason com exatamente 10 chars', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams({ reason: '1234567890' }))).resolves.toBeDefined();
  });

  it('bloqueia reason com mais de 500 chars', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ reason: 'a'.repeat(501) }))).rejects.toThrow(BadRequestException);
  });

  it('aceita reason com exatamente 500 chars', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams({ reason: 'a'.repeat(500) }))).resolves.toBeDefined();
  });
});

// ============================================================
// 6. Validação de confirmText
// ============================================================
describe('TenantDeletionService.executeHardDelete — confirmText', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('constante HARD_DELETE_CONFIRM_TEXT_FULL é exatamente "EXCLUIR DEFINITIVAMENTE"', () => {
    expect(HARD_DELETE_CONFIRM_TEXT_FULL).toBe('EXCLUIR DEFINITIVAMENTE');
  });

  it('bloqueia confirmText vazio', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmText: '' }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia confirmText em minúsculo', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmText: 'excluir definitivamente' }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia confirmText com espaço extra', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmText: 'EXCLUIR DEFINITIVAMENTE ' }))).rejects.toThrow(BadRequestException);
  });

  it('bloqueia confirmText parcial', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmText: 'EXCLUIR' }))).rejects.toThrow(BadRequestException);
  });

  it('aceita confirmText exato', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
  });
});

// ============================================================
// 7. Slug de confirmação
// ============================================================
describe('TenantDeletionService.executeHardDelete — slug de confirmação', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('bloqueia slug incorreto', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmationToken: 'slug-errado' }))).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia slug vazio', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('id', makeValidParams({ confirmationToken: '' }))).rejects.toThrow(ForbiddenException);
  });

  it('aceita slug exato do tenant', async () => {
    const { service } = makeService();
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams({ confirmationToken: 'bar-teste' }))).resolves.toBeDefined();
  });
});

// ============================================================
// 8. Bloqueadores de negócio
// ============================================================
describe('TenantDeletionService.executeHardDelete — bloqueadores de negócio', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('bloqueia tenant DEMO_INTERNAL', async () => {
    const { service } = makeService({ lifecycleType: LifecycleType.DEMO_INTERNAL });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia tenant ATIVO', async () => {
    const { service } = makeService({ status: TenantStatus.ATIVO });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia tenant TRIAL', async () => {
    const { service } = makeService({ status: TenantStatus.TRIAL });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia tenant com assinatura ativa', async () => {
    const { service } = makeService(
      {},
      { id: 'sub-1', tenantId: 'tenant-uuid-123', status: SubscriptionStatus.ACTIVE },
    );
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia tenant sem scheduledDeletionAt', async () => {
    const { service } = makeService({ scheduledDeletionAt: null });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia tenant com scheduledDeletionAt no futuro', async () => {
    const { service } = makeService({ scheduledDeletionAt: FUTURE_DATE });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow(ForbiddenException);
  });

  it('permite tenant INATIVO com scheduledDeletionAt no passado e sem assinatura ativa', async () => {
    const { service } = makeService({ status: TenantStatus.INATIVO, scheduledDeletionAt: PAST_DATE });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).resolves.toBeDefined();
  });
});

// ============================================================
// 9. Audit logs
// ============================================================
describe('TenantDeletionService.executeHardDelete — audit logs', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('registra TENANT_HARD_DELETE_BLOCKED quando bloqueio ativo', async () => {
    const { service, mockAuditService } = makeService({ status: TenantStatus.ATIVO });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow();
    await new Promise(r => setTimeout(r, 10));
    const calls = mockAuditService.log.mock.calls.map((c: any) => c[0].action);
    expect(calls).toContain(AuditAction.TENANT_HARD_DELETE_BLOCKED);
  });

  it('registra TENANT_HARD_DELETE_REQUESTED ANTES de deletar', async () => {
    const callOrder: string[] = [];
    const { service, mockAuditService } = makeService();
    mockAuditService.log.mockImplementation(async (args: any) => {
      callOrder.push(args.action);
      return { id: 'audit-1' };
    });
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    const reqIdx = callOrder.indexOf(AuditAction.TENANT_HARD_DELETE_REQUESTED);
    expect(reqIdx).toBeGreaterThanOrEqual(0);
    expect(reqIdx).toBe(0);
  });

  it('registra TENANT_HARD_DELETED após deleção bem-sucedida', async () => {
    const { service, mockAuditService } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    await new Promise(r => setTimeout(r, 10));
    const actions = mockAuditService.log.mock.calls.map((c: any) => c[0].action);
    expect(actions).toContain(AuditAction.TENANT_HARD_DELETED);
  });

  it('audit log pré-deleção inclui snapshot com totalRows e itemCounts', async () => {
    const { service, mockAuditService } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    const preAudit = mockAuditService.log.mock.calls.find((c: any) => c[0].action === AuditAction.TENANT_HARD_DELETE_REQUESTED);
    expect(preAudit).toBeDefined();
    const snapshot = preAudit[0].oldData;
    expect(snapshot).toHaveProperty('totalRows');
    expect(snapshot).toHaveProperty('itemCounts');
    expect(snapshot).not.toHaveProperty('email');
    expect(snapshot).not.toHaveProperty('cnpj');
  });

  it('audit log inclui reason, actorId e funcionarioEmail', async () => {
    const { service, mockAuditService } = makeService();
    const params = makeValidParams({ reason: 'Motivo detalhado da exclusão do tenant.' });
    await service.executeHardDelete('tenant-uuid-123', params);
    const preAudit = mockAuditService.log.mock.calls.find((c: any) => c[0].action === AuditAction.TENANT_HARD_DELETE_REQUESTED);
    expect(preAudit[0].reason).toBe('Motivo detalhado da exclusão do tenant.');
    expect(preAudit[0].actorId).toBe('super-admin-id');
    expect(preAudit[0].funcionarioEmail).toBe('super@admin.com');
  });
});

// ============================================================
// 10. Timeline events
// ============================================================
describe('TenantDeletionService.executeHardDelete — timeline events', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('registra tenant_hard_delete_requested na timeline pré-delete', async () => {
    const { service, mockTimeline } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    const types = mockTimeline.recordEvent.mock.calls.map((c: any) => c[0].type);
    expect(types).toContain('tenant_hard_delete_requested');
  });

  it('registra tenant_hard_delete_completed na timeline pós-delete', async () => {
    const { service, mockTimeline } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    await new Promise(r => setTimeout(r, 10));
    const types = mockTimeline.recordEvent.mock.calls.map((c: any) => c[0].type);
    expect(types).toContain('tenant_hard_delete_completed');
  });

  it('registra bloqueio na timeline com severity error', async () => {
    const { service, mockTimeline } = makeService({ status: TenantStatus.ATIVO });
    await expect(service.executeHardDelete('tenant-uuid-123', makeValidParams())).rejects.toThrow();
    const blockEvent = mockTimeline.recordEvent.mock.calls.find((c: any) => c[0].type === 'tenant_hard_delete_requested' && c[0].severity === 'error');
    expect(blockEvent).toBeDefined();
  });
});

// ============================================================
// 11. Segurança — snapshot sem dados pessoais
// ============================================================
describe('TenantDeletionService.executeHardDelete — segurança do snapshot', () => {
  const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

  beforeAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true'; });
  afterAll(() => { process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv; });

  it('snapshot não contém dados pessoais (email, cpf, cnpj, telefone, senha)', async () => {
    const { service, mockAuditService } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    const preAudit = mockAuditService.log.mock.calls.find((c: any) => c[0].action === AuditAction.TENANT_HARD_DELETE_REQUESTED);
    const snapshot = preAudit[0].oldData;
    const sensitiveKeys = ['email', 'cpf', 'cnpj', 'telefone', 'senha', 'password'];
    for (const key of sensitiveKeys) {
      expect(snapshot).not.toHaveProperty(key);
    }
  });

  it('snapshot contém campos de metadados esperados', async () => {
    const { service, mockAuditService } = makeService();
    await service.executeHardDelete('tenant-uuid-123', makeValidParams());
    const preAudit = mockAuditService.log.mock.calls.find((c: any) => c[0].action === AuditAction.TENANT_HARD_DELETE_REQUESTED);
    const snapshot = preAudit[0].oldData;
    expect(snapshot).toHaveProperty('id');
    expect(snapshot).toHaveProperty('nome');
    expect(snapshot).toHaveProperty('slug');
    expect(snapshot).toHaveProperty('plano');
    expect(snapshot).toHaveProperty('status');
    expect(snapshot).toHaveProperty('lifecycleType');
    expect(snapshot).toHaveProperty('createdAt');
    expect(snapshot).toHaveProperty('scheduledDeletionAt');
  });
});
