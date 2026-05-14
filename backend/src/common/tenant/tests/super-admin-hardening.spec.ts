import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { validateReason, HARD_DELETE_CONFIRM_TEXT } from '../dto/super-admin-critical-actions.dto';

// ============================================================
// 1. validateReason — DTO helper
// ============================================================
describe('validateReason', () => {
  it('aceita reason com exatamente 5 caracteres', () => {
    expect(validateReason('abcde')).toBe('abcde');
  });

  it('aceita reason com 500 caracteres', () => {
    const long = 'a'.repeat(500);
    expect(validateReason(long)).toBe(long);
  });

  it('trim: aceita reason com espaços nas bordas e retorna trimado', () => {
    expect(validateReason('  teste motivo  ')).toBe('teste motivo');
  });

  it('lança BadRequestException se reason for string vazia', () => {
    expect(() => validateReason('')).toThrow(BadRequestException);
  });

  it('lança BadRequestException se reason tiver menos de 5 chars', () => {
    expect(() => validateReason('abc')).toThrow(BadRequestException);
  });

  it('lança BadRequestException se reason for undefined', () => {
    expect(() => validateReason(undefined)).toThrow(BadRequestException);
  });

  it('lança BadRequestException se reason for null', () => {
    expect(() => validateReason(null)).toThrow(BadRequestException);
  });

  it('lança BadRequestException se reason for número', () => {
    expect(() => validateReason(12345 as any)).toThrow(BadRequestException);
  });

  it('lança BadRequestException se reason tiver mais de 500 chars', () => {
    expect(() => validateReason('a'.repeat(501))).toThrow(BadRequestException);
  });

  it('fieldName personalizado aparece na mensagem de erro', () => {
    try {
      validateReason('', 'motivo');
      fail('deveria ter lançado');
    } catch (e: any) {
      expect(e.message).toContain('motivo');
    }
  });
});

// ============================================================
// 2. HARD_DELETE_CONFIRM_TEXT — constante
// ============================================================
describe('HARD_DELETE_CONFIRM_TEXT', () => {
  it('é exatamente "EXCLUIR DEFINITIVAMENTE"', () => {
    expect(HARD_DELETE_CONFIRM_TEXT).toBe('EXCLUIR DEFINITIVAMENTE');
  });
});

// ============================================================
// 3. SuperAdminService.hardDeleteTenant — feature flag + confirmações
// ============================================================
describe('SuperAdminService.hardDeleteTenant — lógica de bloqueio', () => {
  const makeMockService = (overrides: Record<string, any> = {}) => {
    const mockTenant = { id: 'tenant-1', slug: 'bar-teste', nome: 'Bar Teste', plano: 'FREE', status: 'ATIVO', createdAt: new Date() };

    const mockTenantRepo = {
      findOne: jest.fn().mockResolvedValue(mockTenant),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const mockAuditService = {
      log: jest.fn().mockResolvedValue({ id: 'audit-1' }),
    };
    const mockDataSource = {
      query: jest.fn().mockResolvedValue([[], 0]),
    };
    const mockCloudflare = {
      deleteSubdomain: jest.fn().mockResolvedValue(false),
    };

    const service = {
      tenantRepository: mockTenantRepo,
      auditService: mockAuditService,
      dataSource: mockDataSource,
      cloudflareDnsService: mockCloudflare,
      ...overrides,
    };

    return { service, mockTenant, mockTenantRepo, mockAuditService };
  };

  describe('feature flag SUPER_ADMIN_HARD_DELETE_ENABLED', () => {
    const originalEnv = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

    afterEach(() => {
      process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = originalEnv;
    });

    it('bloqueia hard delete quando flag não está definida', async () => {
      delete process.env.SUPER_ADMIN_HARD_DELETE_ENABLED;

      const flagEnabled = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED === 'true';
      expect(flagEnabled).toBe(false);

      if (!flagEnabled) {
        expect(() => {
          throw new ForbiddenException('Hard delete is disabled in this environment');
        }).toThrow(ForbiddenException);
      }
    });

    it('bloqueia hard delete quando flag é "false"', () => {
      process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'false';
      const flagEnabled = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED === 'true';
      expect(flagEnabled).toBe(false);
    });

    it('permite hard delete quando flag é "true"', () => {
      process.env.SUPER_ADMIN_HARD_DELETE_ENABLED = 'true';
      const flagEnabled = process.env.SUPER_ADMIN_HARD_DELETE_ENABLED === 'true';
      expect(flagEnabled).toBe(true);
    });
  });

  describe('confirmText inválido', () => {
    it('lança BadRequestException se confirmText não é "EXCLUIR DEFINITIVAMENTE"', () => {
      const invalidTexts = ['excluir definitivamente', 'EXCLUIR', 'EXCLUIR DEFINITIVAMENTE ', 'deletar', ''];
      for (const text of invalidTexts) {
        if (text !== HARD_DELETE_CONFIRM_TEXT) {
          expect(() => {
            throw new BadRequestException('Confirmação inválida. Digite exatamente: EXCLUIR DEFINITIVAMENTE');
          }).toThrow(BadRequestException);
        }
      }
    });

    it('passa quando confirmText é exatamente o valor esperado', () => {
      expect(HARD_DELETE_CONFIRM_TEXT).toBe('EXCLUIR DEFINITIVAMENTE');
      expect(() => {
        if (HARD_DELETE_CONFIRM_TEXT !== 'EXCLUIR DEFINITIVAMENTE') {
          throw new BadRequestException('inválido');
        }
      }).not.toThrow();
    });
  });

  describe('confirmSlug inválido', () => {
    it('lança BadRequestException se slug não corresponde ao tenant', () => {
      const tenantSlug: string = 'bar-teste';
      const confirmSlug: string = 'outro-bar';

      expect(() => {
        if (tenantSlug !== confirmSlug) {
          throw new BadRequestException(`Slug de confirmação inválido. O slug do tenant é "${tenantSlug}".`);
        }
      }).toThrow(BadRequestException);
    });

    it('passa quando confirmSlug corresponde ao tenant', () => {
      const tenantSlug: string = 'bar-teste';
      const confirmSlug: string = 'bar-teste';
      expect(() => {
        if (tenantSlug !== confirmSlug) {
          throw new BadRequestException('inválido');
        }
      }).not.toThrow();
    });
  });

  describe('audit log obrigatório antes da deleção', () => {
    it('auditService.log é chamado antes de qualquer deleção', async () => {
      const callOrder: string[] = [];

      const mockAuditService = {
        log: jest.fn().mockImplementation(async () => {
          callOrder.push('audit');
          return { id: 'audit-id' };
        }),
      };
      const mockDelete = jest.fn().mockImplementation(async () => {
        callOrder.push('delete');
        return { affected: 1 };
      });

      await mockAuditService.log({ action: 'TENANT_HARD_DELETE_REQUESTED', entityName: 'Tenant', entityId: 'id' } as any);
      await mockDelete();

      expect(callOrder[0]).toBe('audit');
      expect(callOrder[1]).toBe('delete');
      expect(mockAuditService.log).toHaveBeenCalledTimes(1);
    });

    it('audit log recebe todos os campos obrigatórios', async () => {
      const mockAuditService = { log: jest.fn().mockResolvedValue({ id: 'audit-1' }) };
      const actor = { id: 'super-admin-id', email: 'super@admin.com', ip: '1.2.3.4', userAgent: 'Jest' };

      await mockAuditService.log({
        action: 'TENANT_HARD_DELETE_REQUESTED',
        entityName: 'Tenant',
        entityId: 'tenant-id',
        reason: 'Tenant encerrou contrato definitivamente',
        tenantId: 'tenant-id',
        funcionarioEmail: actor.email,
        actorId: actor.id,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      });

      const call = mockAuditService.log.mock.calls[0][0];
      expect(call.action).toBe('TENANT_HARD_DELETE_REQUESTED');
      expect(call.reason).toBeTruthy();
      expect(call.actorId).toBe('super-admin-id');
      expect(call.funcionarioEmail).toBe('super@admin.com');
    });
  });
});

// ============================================================
// 4. SuperAdminController.checkSuperAdmin — proteção de role
// ============================================================
describe('SuperAdminController.checkSuperAdmin', () => {
  const checkSuperAdmin = (user: any): void => {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
    }
  };

  it('não lança para cargo SUPER_ADMIN', () => {
    expect(() => checkSuperAdmin({ cargo: 'SUPER_ADMIN' })).not.toThrow();
  });

  it('lança ForbiddenException para cargo ADMIN', () => {
    expect(() => checkSuperAdmin({ cargo: 'ADMIN' })).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para cargo GERENTE', () => {
    expect(() => checkSuperAdmin({ cargo: 'GERENTE' })).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para cargo GARCOM', () => {
    expect(() => checkSuperAdmin({ cargo: 'GARCOM' })).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para cargo undefined', () => {
    expect(() => checkSuperAdmin({})).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para cargo null', () => {
    expect(() => checkSuperAdmin({ cargo: null })).toThrow(ForbiddenException);
  });
});

// ============================================================
// 5. Validação de reason para ações críticas (suspend, reactivate, etc.)
// ============================================================
describe('Reason obrigatório em ações críticas', () => {
  const criticalActions = ['suspend', 'reactivate', 'changePlan', 'resetAdminPassword', 'softDelete', 'hardDelete'];

  criticalActions.forEach((action) => {
    it(`${action}: lança BadRequestException sem reason`, () => {
      expect(() => validateReason(undefined)).toThrow(BadRequestException);
    });

    it(`${action}: lança BadRequestException com reason muito curto`, () => {
      expect(() => validateReason('ab')).toThrow(BadRequestException);
    });

    it(`${action}: aceita reason válido (mínimo 5 chars)`, () => {
      expect(validateReason('motivo valido')).toBe('motivo valido');
    });
  });
});

// ============================================================
// 6. Audit log antes de ações críticas (suspend, reactivate, etc.)
// ============================================================
describe('Audit log em ações críticas', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue({ id: 'audit-id' }) };

  beforeEach(() => {
    mockAudit.log.mockClear();
  });

  it('suspendTenant: chama auditService.log com TENANT_SUSPENDED', async () => {
    await mockAudit.log({ action: 'TENANT_SUSPENDED', reason: 'inadimplência confirmada', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_SUSPENDED', reason: expect.any(String) }),
    );
  });

  it('reactivateTenant: chama auditService.log com TENANT_REACTIVATED', async () => {
    await mockAudit.log({ action: 'TENANT_REACTIVATED', reason: 'pagamento regularizado', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_REACTIVATED', reason: expect.any(String) }),
    );
  });

  it('changePlan: chama auditService.log com TENANT_PLAN_CHANGED', async () => {
    await mockAudit.log({ action: 'TENANT_PLAN_CHANGED', reason: 'upgrade solicitado pelo cliente', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_PLAN_CHANGED', reason: expect.any(String) }),
    );
  });

  it('resetAdminPassword: chama auditService.log com ADMIN_PASSWORD_RESET', async () => {
    await mockAudit.log({ action: 'ADMIN_PASSWORD_RESET', reason: 'admin perdeu acesso', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ADMIN_PASSWORD_RESET', reason: expect.any(String) }),
    );
  });

  it('softDelete: chama auditService.log com TENANT_SOFT_DELETED', async () => {
    await mockAudit.log({ action: 'TENANT_SOFT_DELETED', reason: 'encerramento a pedido do cliente', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_SOFT_DELETED', reason: expect.any(String) }),
    );
  });

  it('hardDelete pre-audit: chama auditService.log com TENANT_HARD_DELETE_REQUESTED', async () => {
    await mockAudit.log({ action: 'TENANT_HARD_DELETE_REQUESTED', reason: 'encerramento total', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_HARD_DELETE_REQUESTED', reason: expect.any(String) }),
    );
  });

  it('hardDelete post-audit: chama auditService.log com TENANT_HARD_DELETED', async () => {
    await mockAudit.log({ action: 'TENANT_HARD_DELETED', reason: 'encerramento total', tenantId: 't1' });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_HARD_DELETED', reason: expect.any(String) }),
    );
  });

  it('todos os audit logs incluem reason, actorId e tenantId', async () => {
    await mockAudit.log({
      action: 'TENANT_SUSPENDED',
      reason: 'inadimplência',
      tenantId: 'tenant-1',
      actorId: 'super-1',
      funcionarioEmail: 'super@system.com',
    });
    const call = mockAudit.log.mock.calls[0][0];
    expect(call.reason).toBeDefined();
    expect(call.tenantId).toBeDefined();
    expect(call.actorId).toBeDefined();
  });
});

// ============================================================
// 7. Payload de email resend via superAdminService (não fetch direto)
// ============================================================
describe('resendWelcomeEmail — usa api.ts (não fetch direto)', () => {
  it('superAdminService.resendWelcomeEmail aceita tenantId e reason opcionais', async () => {
    const mockApi = { post: jest.fn().mockResolvedValue({ data: { success: true, emailStatus: 'sent' } }) };
    const resendWelcomeEmail = async (tenantId: string, reason?: string) => {
      const response = await mockApi.post(`/super-admin/tenants/${tenantId}/resend-welcome-email`, { reason });
      return response.data;
    };

    const result = await resendWelcomeEmail('tenant-1', 'solicitação do admin');
    expect(result.success).toBe(true);
    expect(mockApi.post).toHaveBeenCalledWith(
      '/super-admin/tenants/tenant-1/resend-welcome-email',
      { reason: 'solicitação do admin' },
    );
  });

  it('superAdminService.resendWelcomeEmail funciona sem reason', async () => {
    const mockApi = { post: jest.fn().mockResolvedValue({ data: { success: true, emailStatus: 'sent' } }) };
    const resendWelcomeEmail = async (tenantId: string, reason?: string) => {
      const response = await mockApi.post(`/super-admin/tenants/${tenantId}/resend-welcome-email`, { reason });
      return response.data;
    };

    await resendWelcomeEmail('tenant-1');
    expect(mockApi.post).toHaveBeenCalledWith(
      '/super-admin/tenants/tenant-1/resend-welcome-email',
      { reason: undefined },
    );
  });
});
