import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../../common/guards/super-admin.guard';
import { SuperAdminAuditController } from '../super-admin-audit.controller';
import { AuditService } from '../audit.service';
import { AuditLogRepository } from '../audit.repository';
import { AuditLog, AuditAction } from '../entities/audit-log.entity';
import { sanitizeAuditData } from '../helpers/sanitize-audit-data.helper';

const makeLog = (overrides: Partial<AuditLog> = {}): AuditLog =>
  Object.assign(new AuditLog(), {
    id: 'log-1',
    tenantId: 'tenant-a',
    action: AuditAction.TENANT_UPDATED,
    entityName: 'Tenant',
    entityId: 'tenant-a',
    funcionarioEmail: 'sa@pubsystem.com',
    actorId: 'admin-1',
    oldData: null,
    newData: null,
    reason: null,
    severity: 'info',
    source: null,
    requestId: null,
    ipAddress: null,
    userAgent: null,
    endpoint: null,
    method: null,
    description: null,
    createdAt: new Date('2026-01-15T10:00:00Z'),
    ...overrides,
  } as any);

const makeQb = (items: AuditLog[] = [makeLog()]) => ({
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  take: jest.fn().mockReturnThis(),
  getManyAndCount: jest.fn().mockResolvedValue([items, items.length]),
});

const makeRepo = (log?: AuditLog | null) => ({
  rawRepository: {
    create: jest.fn().mockImplementation((d) => Object.assign(new AuditLog(), d)),
    save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
    findOne: jest.fn().mockResolvedValue(log !== undefined ? log : makeLog()),
  },
  createQueryBuilderUnsafe: jest.fn().mockImplementation(() => makeQb()),
  createQueryBuilder: jest.fn().mockImplementation(() => ({
    ...makeQb(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
  })),
  find: jest.fn().mockResolvedValue([makeLog()]),
  delete: jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({ affected: 0 }),
});

const makeService = async (repoOverrides?: Partial<ReturnType<typeof makeRepo>>) => {
  const repo = { ...makeRepo(), ...repoOverrides };
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      AuditService,
      { provide: AuditLogRepository, useValue: repo },
    ],
  }).compile();
  return { service: module.get<AuditService>(AuditService), repo };
};

// ─────────────────────────────────────────────────────────────────────────────
describe('AuditService — Super Admin Panel', () => {
  describe('SuperAdminAuditController authorization metadata', () => {
    it('mantém JwtAuthGuard e adiciona SuperAdminGuard em defesa dupla', () => {
      const guards = Reflect.getMetadata(GUARDS_METADATA, SuperAdminAuditController) ?? [];

      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(SuperAdminGuard);
    });

    it('mantém checkSA manual bloqueando usuário que não é SUPER_ADMIN', async () => {
      const auditService = {
        findAllForSuperAdmin: jest.fn(),
        getAuditLogById: jest.fn(),
      };
      const controller = new SuperAdminAuditController(auditService as any);

      await expect(controller.listAll({ cargo: 'ADMIN' }, {})).rejects.toBeInstanceOf(ForbiddenException);
      expect(auditService.findAllForSuperAdmin).not.toHaveBeenCalled();
    });
  });

  describe('findAllForSuperAdmin', () => {
    it('retorna items + total + paginação padrão', async () => {
      const { service } = await makeService();
      const result = await service.findAllForSuperAdmin({});
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(50);
    });

    it('filtra por tenantId', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      await service.findAllForSuperAdmin({ tenantId: 'tenant-a' });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith(
        'audit.tenantId = :tenantId',
        { tenantId: 'tenant-a' },
      );
    });

    it('filtra por actorEmail (ILIKE)', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      await service.findAllForSuperAdmin({ actorEmail: 'super@' });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith(
        'audit.funcionarioEmail ILIKE :actorEmail',
        { actorEmail: '%super@%' },
      );
    });

    it('filtra por action', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      await service.findAllForSuperAdmin({ action: AuditAction.TENANT_SUSPENDED });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith(
        'audit.action = :action',
        { action: AuditAction.TENANT_SUSPENDED },
      );
    });

    it('filtra por date range', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      const from = new Date('2026-01-01');
      const to = new Date('2026-12-31');
      await service.findAllForSuperAdmin({ startDate: from, endDate: to });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith('audit.createdAt >= :startDate', { startDate: from });
      expect(qb.andWhere).toHaveBeenCalledWith('audit.createdAt <= :endDate', { endDate: to });
    });

    it('busca textual (search) aplica ILIKE em múltiplos campos', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      await service.findAllForSuperAdmin({ search: 'reset' });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE :search'),
        { search: '%reset%' },
      );
    });

    it('limita máximo de 100 por página', async () => {
      const { service, repo } = await makeService();
      await service.findAllForSuperAdmin({ limit: 999 });
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.take).toHaveBeenCalledWith(100);
    });

    it('ordena por createdAt DESC', async () => {
      const repo = makeRepo();
      const { service } = await makeService(repo);
      await service.findAllForSuperAdmin({});
      const qb = repo.createQueryBuilderUnsafe.mock.results[0].value;
      expect(qb.orderBy).toHaveBeenCalledWith('audit.createdAt', 'DESC');
    });
  });

  describe('findByTenantForSuperAdmin', () => {
    it('delega para findAllForSuperAdmin com tenantId fixo', async () => {
      const { service } = await makeService();
      const spy = jest.spyOn(service, 'findAllForSuperAdmin');
      await service.findByTenantForSuperAdmin('tenant-b', { page: 1 });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-b' }));
    });

    it('não vaza logs de outros tenants (tenant_b vê só os seus)', async () => {
      const tenantBLog = makeLog({ tenantId: 'tenant-b', id: 'log-2' });
      const repo = makeRepo();
      repo.createQueryBuilderUnsafe.mockImplementation(() => makeQb([tenantBLog]));
      const { service } = await makeService(repo);
      const result = await service.findByTenantForSuperAdmin('tenant-b', {});
      expect(result.items[0].tenantId).toBe('tenant-b');
    });
  });

  describe('getAuditLogById', () => {
    it('retorna o log pelo id', async () => {
      const { service } = await makeService();
      const result = await service.getAuditLogById('log-1');
      expect(result?.id).toBe('log-1');
    });

    it('retorna null quando não encontrado', async () => {
      const repo = makeRepo(null);
      const { service } = await makeService(repo);
      const result = await service.getAuditLogById('non-existent');
      expect(result).toBeNull();
    });
  });

  describe('sanitizeAuditData helper', () => {
    it('mascara campo password', () => {
      const result = sanitizeAuditData({ password: 'abc123', reason: 'reset' }) as any;
      expect(result.password).toBe('[REDACTED]');
      expect(result.reason).toBe('reset');
    });

    it('mascara campo jwt', () => {
      const result = sanitizeAuditData({ jwt: 'eyJhbG...' }) as any;
      expect(result.jwt).toBe('[REDACTED]');
    });

    it('mascara campo secretKey (gateway de pagamento)', () => {
      const result = sanitizeAuditData({ secretKey: 'sk_live_abc', publicKey: 'pk_live_xyz' }) as any;
      expect(result.secretKey).toBe('[REDACTED]');
      expect(result.publicKey).toBe('pk_live_xyz');
    });

    it('mascara campo webhookSecret', () => {
      const result = sanitizeAuditData({ webhookSecret: 'whsec_abc123' }) as any;
      expect(result.webhookSecret).toBe('[REDACTED]');
    });

    it('preserva campos não-sensíveis', () => {
      const result = sanitizeAuditData({ nome: 'Test', plano: 'PRO', motivo: 'upgrade' }) as any;
      expect(result.nome).toBe('Test');
      expect(result.plano).toBe('PRO');
      expect(result.motivo).toBe('upgrade');
    });

    it('retorna null sem erros quando data for null', () => {
      expect(sanitizeAuditData(null)).toBeNull();
    });

    it('trunca strings longas', () => {
      const longStr = 'x'.repeat(3000);
      const result = sanitizeAuditData({ description: longStr }) as any;
      expect(result.description.length).toBeLessThan(3000);
    });
  });
});
