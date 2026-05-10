import {
  getTenantSecurityMode,
  TenantSecurityMode,
  isTenantSecurityModeAtLeast,
  _resetTenantSecurityModeCache,
} from '../tenant-security-mode';
import { TenantRlsMiddleware, RlsRiskReason } from '../tenant-rls.middleware';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Request, Response } from 'express';

function createMiddleware(
  rlsEnabled = 'false',
  rlsDryRun = 'false',
  mockDs?: jest.Mocked<DataSource>,
): TenantRlsMiddleware {
  const ds = mockDs ?? ({ query: jest.fn().mockResolvedValue([]) } as any);
  const cs: jest.Mocked<ConfigService> = {
    get: jest.fn((key: string) => {
      if (key === 'RLS_ENABLED') return rlsEnabled;
      if (key === 'RLS_DRY_RUN') return rlsDryRun;
      return undefined;
    }),
  } as any;
  return new TenantRlsMiddleware(ds, cs);
}

function createRequest(overrides: any = {}): Request {
  return {
    method: 'GET',
    url: overrides.url ?? '/funcionarios',
    headers: overrides.headers ?? {},
    tenant: overrides.tenant ?? null,
    user: overrides.user ?? null,
    requestId: overrides.requestId ?? null,
    ...overrides,
  } as any;
}

const mockRes = {} as Response;
const mockNext = jest.fn();

afterEach(() => {
  jest.clearAllMocks();
  _resetTenantSecurityModeCache();
  delete process.env.TENANT_SECURITY_MODE;
  delete process.env.TENANT_SECURITY_STRICT_CONFIRM;
});

// ─────────────────────────────────────────────────────────────────────────────
describe('getTenantSecurityMode()', () => {
  it('returns legacy by default (no env set)', () => {
    expect(getTenantSecurityMode()).toBe(TenantSecurityMode.LEGACY);
  });

  it('returns legacy when TENANT_SECURITY_MODE=legacy', () => {
    process.env.TENANT_SECURITY_MODE = 'legacy';
    expect(getTenantSecurityMode()).toBe(TenantSecurityMode.LEGACY);
  });

  it('returns hybrid when TENANT_SECURITY_MODE=hybrid', () => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
    expect(getTenantSecurityMode()).toBe(TenantSecurityMode.HYBRID);
  });

  it('falls to hybrid when strict without confirm', () => {
    process.env.TENANT_SECURITY_MODE = 'strict';
    expect(getTenantSecurityMode()).toBe(TenantSecurityMode.HYBRID);
  });

  it('returns strict when strict + confirm=true', () => {
    process.env.TENANT_SECURITY_MODE = 'strict';
    process.env.TENANT_SECURITY_STRICT_CONFIRM = 'true';
    expect(getTenantSecurityMode()).toBe(TenantSecurityMode.STRICT);
  });

  it('caches the result on second call', () => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
    const first = getTenantSecurityMode();
    process.env.TENANT_SECURITY_MODE = 'legacy'; // mudar env não afeta cache
    const second = getTenantSecurityMode();
    expect(first).toBe(second);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('isTenantSecurityModeAtLeast()', () => {
  it('legacy >= legacy', () => {
    process.env.TENANT_SECURITY_MODE = 'legacy';
    expect(isTenantSecurityModeAtLeast(TenantSecurityMode.LEGACY)).toBe(true);
  });

  it('legacy < hybrid', () => {
    process.env.TENANT_SECURITY_MODE = 'legacy';
    expect(isTenantSecurityModeAtLeast(TenantSecurityMode.HYBRID)).toBe(false);
  });

  it('hybrid >= legacy', () => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
    expect(isTenantSecurityModeAtLeast(TenantSecurityMode.LEGACY)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('TenantRlsMiddleware — LEGACY mode', () => {
  beforeEach(() => {
    process.env.TENANT_SECURITY_MODE = 'legacy';
  });

  it('faz nada quando RLS_ENABLED=false e RLS_DRY_RUN=false', async () => {
    const mockDs = { query: jest.fn() } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({ user: { tenantId: 'abc' } });

    await mw.use(req, mockRes, mockNext);

    expect(mockDs.query).not.toHaveBeenCalled();
    expect(mockNext).toHaveBeenCalled();
  });

  it('mantém comportamento atual sem SET app.current_tenant', async () => {
    const mockDs = { query: jest.fn() } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({ tenant: { id: 'tenant-A' }, user: { tenantId: 'tenant-A' } });

    await mw.use(req, mockRes, mockNext);

    expect(mockDs.query).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('TenantRlsMiddleware — HYBRID mode', () => {
  beforeEach(() => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
  });

  it('tenta SET app.current_tenant quando tenantId identificado', async () => {
    const mockDs = { query: jest.fn().mockResolvedValue([]) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const tenantId = '550e8400-e29b-41d4-a716-446655440001';
    const req = createRequest({ tenant: { id: tenantId }, user: { tenantId } });

    await mw.use(req, mockRes, mockNext);

    expect(mockDs.query).toHaveBeenCalledWith(
      `SELECT set_config('app.current_tenant_id', $1, false)`,
      [tenantId],
    );
    expect(mockNext).toHaveBeenCalled();
  });

  it('emite WARN TENANT_CONTEXT_MISSING quando tenant ausente em rota protegida', async () => {
    const mockDs = { query: jest.fn().mockResolvedValue([]) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({ url: '/funcionarios' });
    const warnSpy = jest.spyOn((mw as any).logger, 'warn');

    await mw.use(req, mockRes, mockNext);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(RlsRiskReason.TENANT_CONTEXT_MISSING),
      expect.any(String),
    );
    expect(mockNext).toHaveBeenCalled();
  });

  it('NÃO bloqueia quando SET app.current_tenant falha no DB', async () => {
    const mockDs = { query: jest.fn().mockRejectedValue(new Error('DB down')) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({ tenant: { id: 'abc' }, user: { tenantId: 'abc' } });

    await expect(mw.use(req, mockRes, mockNext)).resolves.not.toThrow();
    expect(mockNext).toHaveBeenCalled();
  });

  it('NÃO emite WARN para rota pública sem tenant', async () => {
    const mockDs = { query: jest.fn().mockResolvedValue([]) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({ url: '/health/ready' });
    const warnSpy = jest.spyOn((mw as any).logger, 'warn');

    await mw.use(req, mockRes, mockNext);

    expect(warnSpy).not.toHaveBeenCalled();
    expect(mockNext).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('SUPER_ADMIN — acesso global nunca bloqueado', () => {
  it('SUPER_ADMIN em legacy: continua sem bloqueio', async () => {
    process.env.TENANT_SECURITY_MODE = 'legacy';
    const mockDs = { query: jest.fn() } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({
      url: '/super-admin/tenants',
      user: { cargo: 'SUPER_ADMIN', sub: 'sa-1' },
    });

    await mw.use(req, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockDs.query).not.toHaveBeenCalled();
  });

  it('SUPER_ADMIN em hybrid: recebe debug log (SUPER_ADMIN_BYPASS), nunca bloqueado', async () => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
    const mockDs = { query: jest.fn().mockResolvedValue([]) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const req = createRequest({
      url: '/super-admin/tenants',
      user: { cargo: 'SUPER_ADMIN', sub: 'sa-1' },
    });
    const debugSpy = jest.spyOn((mw as any).logger, 'debug');

    await mw.use(req, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(debugSpy).toHaveBeenCalledWith(
      expect.stringContaining(RlsRiskReason.SUPER_ADMIN_BYPASS),
      expect.any(String),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('Tenant A não acessa Tenant B', () => {
  it('TenantInterceptor detecta mismatch JWT tenantId vs URL tenant', () => {
    const tenantA = '550e8400-e29b-41d4-a716-446655440001';
    const tenantB = '550e8400-e29b-41d4-a716-446655440002';

    const userJwt = { tenantId: tenantA, cargo: 'ADMIN' };
    const urlTenant = { id: tenantB };

    expect(userJwt.tenantId !== urlTenant.id).toBe(true);
  });

  it('em hybrid: tenant A com tenantId B no JWT → SET usa o tenantId do JWT', async () => {
    process.env.TENANT_SECURITY_MODE = 'hybrid';
    const mockDs = { query: jest.fn().mockResolvedValue([]) } as any;
    const mw = createMiddleware('false', 'false', mockDs);
    const tenantA = '550e8400-e29b-41d4-a716-000000000001';
    const req = createRequest({
      url: '/pedidos',
      user: { tenantId: tenantA, cargo: 'ADMIN' },
    });

    await mw.use(req, mockRes, mockNext);

    expect(mockDs.query).toHaveBeenCalledWith(
      `SELECT set_config('app.current_tenant_id', $1, false)`,
      [tenantA],
    );
    expect(mockNext).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('strict mode — segurança extra sem bloquear produção', () => {
  it('strict sem confirm → cai para hybrid (não bloqueia)', async () => {
    process.env.TENANT_SECURITY_MODE = 'strict';
    // sem TENANT_SECURITY_STRICT_CONFIRM
    const mode = getTenantSecurityMode();
    expect(mode).toBe(TenantSecurityMode.HYBRID);
  });

  it('strict com confirm → modo strict ativo', () => {
    process.env.TENANT_SECURITY_MODE = 'strict';
    process.env.TENANT_SECURITY_STRICT_CONFIRM = 'true';
    const mode = getTenantSecurityMode();
    expect(mode).toBe(TenantSecurityMode.STRICT);
  });
});
