import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ClientErrorsService } from '../client-errors.service';
import { ClientErrorReport } from '../entities/client-error-report.entity';
import { SuperAdminNotification } from '../../support/entities/super-admin-notification.entity';
import { TenantTimelineService } from '../../tenant-timeline/tenant-timeline.service';
import { AuditService } from '../../audit/audit.service';
import { IncidentsService } from '../../incidents/incidents.service';
import { Tenant } from '../../../common/tenant/entities/tenant.entity';

const mockTimeline = { recordEvent: jest.fn().mockResolvedValue(undefined) };
const mockAudit = { log: jest.fn().mockResolvedValue(null) };
const mockIncidents = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
let lastDataSource: { transaction: jest.Mock };
let lastManager: { getRepository: jest.Mock };
let lastTenantRepo: { findOne: jest.Mock };

const makeReport = (overrides: Partial<ClientErrorReport> = {}): ClientErrorReport =>
  Object.assign(new ClientErrorReport(), {
    id: 'err-1',
    tenantId: 'tenant-a',
    funcionarioId: 'func-1',
    funcionarioEmail: 'admin@bar.com',
    message: 'Cannot read property of undefined',
    severity: 'error',
    source: 'window.onerror',
    route: '/dashboard',
    frontendTraceId: 'trace-abc123',
    occurrenceCount: 1,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any);

const makeRepo = (existing?: ClientErrorReport | null, count413 = 0) => ({
  create: jest.fn().mockImplementation((d) => Object.assign(new ClientErrorReport(), d)),
  save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
  findOne: jest.fn().mockResolvedValue(existing !== undefined ? existing : makeReport()),
  find: jest.fn().mockResolvedValue([makeReport()]),
  count: jest.fn().mockResolvedValue(count413),
  createQueryBuilder: jest.fn().mockReturnValue({
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[makeReport()], 1]),
  }),
});

const makeNotificationRepo = () => ({
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn().mockImplementation((d) => d),
  save: jest.fn().mockResolvedValue({}),
  count: jest.fn().mockResolvedValue(0),
});

const makeService = async (
  repo: ReturnType<typeof makeRepo>,
  notifRepo?: ReturnType<typeof makeNotificationRepo>,
  lockedTenant: { id: string } | null = { id: 'tenant-a' },
) => {
  const tenantRepo = { findOne: jest.fn().mockResolvedValue(lockedTenant) };
  const manager = {
    getRepository: jest.fn().mockImplementation((entity) => entity === Tenant ? tenantRepo : repo),
  };
  const dataSource = { transaction: jest.fn().mockImplementation(async (cb: any) => cb(manager)) };
  lastDataSource = dataSource;
  lastManager = manager;
  lastTenantRepo = tenantRepo;
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      ClientErrorsService,
      { provide: getRepositoryToken(ClientErrorReport), useValue: repo },
      { provide: getRepositoryToken(SuperAdminNotification), useValue: notifRepo ?? makeNotificationRepo() },
      { provide: TenantTimelineService, useValue: mockTimeline },
      { provide: AuditService, useValue: mockAudit },
      { provide: IncidentsService, useValue: mockIncidents },
      { provide: DataSource, useValue: dataSource },
    ],
  }).compile();
  return module.get<ClientErrorsService>(ClientErrorsService);
};

const tenantActor = {
  tenantId: 'tenant-a',
  funcionarioId: 'func-1',
  email: 'admin@bar.com',
  nome: 'Admin',
  cargo: 'ADMIN',
};

// ─────────────────────────────────────────────────────────────────────────────
describe('ClientErrorsService', () => {
  describe('reportError', () => {
    it('usa tenantId do actor, não do DTO', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.reportError({ message: 'Something broke', stack: 'at fn:10' }, tenantActor);
      expect(lastDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(lastManager.getRepository).toHaveBeenCalledWith(Tenant);
      expect(lastTenantRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'tenant-a' },
        select: { id: true },
        lock: { mode: 'pessimistic_read' },
      });
      expect(lastManager.getRepository).toHaveBeenCalledWith(ClientErrorReport);
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-a', funcionarioId: 'func-1' }),
      );
    });

    it('rejeita tenant ausente antes de persistir um report tenant-scoped', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo, undefined, null);

      await expect(service.reportError({ message: 'Tenant removido' }, tenantActor)).rejects.toThrow(NotFoundException);

      expect(lastTenantRepo.findOne).toHaveBeenCalledTimes(1);
      expect(repo.findOne).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('ignora tenantId vindo do body (body não tem tenantId — service toma do actor)', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const actorCopy = { ...tenantActor, tenantId: 'tenant-a' };
      await service.reportError({ message: 'err' } as any, actorCopy);
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.tenantId).toBe('tenant-a');
    });

    it('sanitiza URL com token nos query params', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.reportError(
        {
          message: 'API error',
          url: 'https://app.pubsystem.com.br/dashboard?token=supersecret123456789012345678901234',
        },
        tenantActor,
      );
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.url).not.toContain('supersecret');
      expect(createArg.url).toContain('REDACTED');
    });

    it('sanitiza apiUrl com access_token nos query params', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.reportError(
        {
          message: 'API error',
          apiUrl: 'https://api.pubsystem.com.br/pedidos?access_token=eyJhbGci.sometoken.123456789',
        },
        tenantActor,
      );
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.apiUrl).toContain('REDACTED');
    });

    it('deduplica erro semelhante nos últimos 10 minutos', async () => {
      const existing = makeReport({ occurrenceCount: 2 });
      const repo = makeRepo(existing);
      const service = await makeService(repo);
      const result = await service.reportError(
        { message: 'Cannot read property of undefined', route: '/dashboard', frontendTraceId: 'trace-abc123' },
        tenantActor,
      );
      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ occurrenceCount: 3 }));
    });

    it('trunca message acima de 2000 chars ao sanitizar', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const longMessage = 'x'.repeat(3000);
      await service.reportError({ message: longMessage } as any, tenantActor);
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.message.length).toBeLessThanOrEqual(2000);
    });
  });

  describe('listAll — Super Admin', () => {
    it('lista todos os erros sem filtro de tenant', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      const result = await service.listAll({});
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    it('filtra por severity', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listAll({ severity: 'critical' });
      const qb = repo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('severity'),
        expect.objectContaining({ severity: 'critical' }),
      );
    });

    it('filtra por frontendTraceId', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listAll({ frontendTraceId: 'trace-xyz' });
      const qb = repo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('frontendTraceId'),
        expect.objectContaining({ frontendTraceId: 'trace-xyz' }),
      );
    });

    it('filtra por tenantId para listagem por tenant', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listByTenant('tenant-a', {});
      const qb = repo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('tenantId'),
        expect.objectContaining({ tenantId: 'tenant-a' }),
      );
    });
  });

  describe('linkToTicket', () => {
    it('vincula erro a ticket do mesmo tenant', async () => {
      const repo = makeRepo(makeReport({ tenantId: 'tenant-a' }));
      const service = await makeService(repo);
      const result = await service.linkToTicket('err-1', 'ticket-1', 'tenant-a');
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ supportTicketId: 'ticket-1' }),
      );
    });

    it('não vincula erro a ticket de outro tenant', async () => {
      const repo = makeRepo(makeReport({ tenantId: 'tenant-b' }));
      const service = await makeService(repo);
      await expect(service.linkToTicket('err-1', 'ticket-1', 'tenant-a')).rejects.toThrow(ForbiddenException);
    });

    it('lança NotFoundException se erro não existe', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await expect(service.linkToTicket('err-x', 'ticket-1', 'tenant-a')).rejects.toThrow(NotFoundException);
    });
  });

  describe('maybeUpload413Alert', () => {
    const actor413 = { ...tenantActor };

    it('cria notificação warning para 1 erro 413 isolado (sem incidente)', async () => {
      const repo = makeRepo(null, 1); // count413 = 1
      const notifRepo = makeNotificationRepo();
      mockIncidents.autoCreateOrUpdate.mockClear();
      const service = await makeService(repo, notifRepo);
      await service.reportError(
        { message: 'Upload rejeitado por tamanho acima do permitido', apiStatusCode: 413, source: 'api', severity: 'warning' },
        actor413,
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(notifRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'upload_413', severity: 'warning' }),
      );
      expect(mockIncidents.autoCreateOrUpdate).not.toHaveBeenCalled();
    });

    it('cria notificação + incidente para 3+ erros 413 no mesmo tenant em 30min', async () => {
      const repo = makeRepo(null, 3); // count413 = 3
      const notifRepo = makeNotificationRepo();
      mockIncidents.autoCreateOrUpdate.mockClear();
      const service = await makeService(repo, notifRepo);
      await service.reportError(
        { message: 'Upload rejeitado por tamanho acima do permitido', apiStatusCode: 413, source: 'api', severity: 'warning' },
        actor413,
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ service: 'api', severity: 'high' }),
      );
      expect(notifRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'upload_413', severity: 'warning' }),
      );
    });

    it('não cria duplicata de notificação 413 se já existe não-lida na janela', async () => {
      const repo = makeRepo(null, 1);
      const notifRepo = makeNotificationRepo();
      notifRepo.findOne.mockResolvedValue({ id: 'existing-notif', type: 'upload_413' });
      const service = await makeService(repo, notifRepo);
      await service.reportError(
        { message: 'Upload rejeitado por tamanho acima do permitido', apiStatusCode: 413, source: 'api', severity: 'warning' },
        actor413,
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(notifRepo.save).not.toHaveBeenCalled();
    });

    it('não dispara maybeUpload413Alert para erros que não são 413', async () => {
      const repo = makeRepo(null, 0);
      const notifRepo = makeNotificationRepo();
      mockIncidents.autoCreateOrUpdate.mockClear();
      const service = await makeService(repo, notifRepo);
      await service.reportError(
        { message: 'Internal Server Error', apiStatusCode: 500, source: 'api', severity: 'error' },
        actor413,
      );
      await new Promise((r) => setTimeout(r, 50));
      // notifRepo.save pode ser chamado por maybeSpikeAlert, mas nunca com type upload_413
      const calls = (notifRepo.save as jest.Mock).mock.calls;
      const has413 = calls.some((args: any[]) => args[0]?.type === 'upload_413');
      expect(has413).toBe(false);
    });
  });

  describe('Segurança', () => {
    it('tenant não pode listar erros de outro tenant — filtro de tenantId', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listByTenant('tenant-a', {});
      const qb = repo.createQueryBuilder();
      const calls = (qb.andWhere as jest.Mock).mock.calls;
      const hasFilter = calls.some(([str]: [string]) => str.includes('tenantId'));
      expect(hasFilter).toBe(true);
    });

    it('getOne retorna NotFoundException para id inválido', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await expect(service.getOne('not-found')).rejects.toThrow(NotFoundException);
    });
  });
});
