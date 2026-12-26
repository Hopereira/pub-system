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
  transactionalRepo: ReturnType<typeof makeRepo> = repo,
) => {
  const tenantRepo = { findOne: jest.fn().mockResolvedValue(lockedTenant) };
  const manager = {
    getRepository: jest.fn().mockImplementation((entity) => entity === Tenant ? tenantRepo : transactionalRepo),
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

const deferred = <T = void>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// ─────────────────────────────────────────────────────────────────────────────
describe('ClientErrorsService', () => {
  beforeEach(() => {
    mockTimeline.recordEvent.mockReset().mockResolvedValue(undefined);
    mockAudit.log.mockReset().mockResolvedValue(null);
    mockIncidents.autoCreateOrUpdate.mockReset().mockResolvedValue(undefined);
  });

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

    it('usa o mesmo repository transacional para persistência, spike e contagem 413', async () => {
      const globalRepo = makeRepo(null, 0);
      const transactionalRepo = makeRepo(null, 3);
      const service = await makeService(globalRepo, undefined, { id: 'tenant-a' }, transactionalRepo);

      await service.reportError(
        { message: 'Upload 413 transacional', apiStatusCode: 413, source: 'api', severity: 'warning' },
        tenantActor,
      );

      expect(lastManager.getRepository).toHaveBeenCalledWith(ClientErrorReport);
      expect(transactionalRepo.findOne).toHaveBeenCalledTimes(1);
      expect(transactionalRepo.save).toHaveBeenCalledTimes(1);
      expect(transactionalRepo.count).toHaveBeenCalledTimes(2);
      expect(globalRepo.findOne).not.toHaveBeenCalled();
      expect(globalRepo.save).not.toHaveBeenCalled();
      expect(globalRepo.count).not.toHaveBeenCalled();
    });

    it('excludes tenantless report PII from global server incidents', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo, undefined, null);
      const sentinels = [
        'sensitive-global-message-503',
        '/private/global-route-503',
        'https://api.example.test/private-503',
        'person-global-503@example.test',
        'Global Person 503',
        'global-stack-sentinel-503',
        'global-metadata-sentinel-503',
      ];

      await service.reportError(
        {
          message: sentinels[0],
          severity: 'error',
          apiStatusCode: 500,
          route: sentinels[1],
          apiUrl: sentinels[2],
          stack: sentinels[5],
          metadata: { email: sentinels[3], name: sentinels[4], arbitrary: sentinels[6] },
        } as any,
        { ...tenantActor, tenantId: null, email: sentinels[3], nome: sentinels[4] },
      );

      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledTimes(1);
      const incident = mockIncidents.autoCreateOrUpdate.mock.calls[0][0];
      expect(incident).toMatchObject({
        title: 'Erro HTTP 500 detectado',
        description: 'Erro HTTP 500 detectado pelo cliente.',
        metadata: { apiStatusCode: 500, severity: 'error', source: 'client_errors' },
      });
      const serialized = JSON.stringify(incident);
      for (const sentinel of sentinels) expect(serialized).not.toContain(sentinel);
    });

    it('excludes tenantless report PII from recurring 413 incidents and notifications', async () => {
      const repo = makeRepo(null, 3);
      const notifRepo = makeNotificationRepo();
      const service = await makeService(repo, notifRepo, null);
      const sentinels = [
        'sensitive-global-message-413',
        '/private/global-route-413',
        'https://api.example.test/private-413',
        'person-global-413@example.test',
        'Global Person 413',
        'global-stack-sentinel-413',
        'global-metadata-sentinel-413',
      ];

      await service.reportError(
        {
          message: sentinels[0],
          severity: 'warning',
          apiStatusCode: 413,
          route: sentinels[1],
          apiUrl: sentinels[2],
          stack: sentinels[5],
          metadata: { email: sentinels[3], name: sentinels[4], arbitrary: sentinels[6] },
        } as any,
        { ...tenantActor, tenantId: null, email: sentinels[3], nome: sentinels[4] },
      );

      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledTimes(1);
      expect(notifRepo.save).toHaveBeenCalledTimes(1);
      const incident = mockIncidents.autoCreateOrUpdate.mock.calls[0][0];
      const notification = notifRepo.create.mock.calls[0][0];
      expect(incident.metadata).toEqual({
        count413: 3,
        apiStatusCode: 413,
        safeReason: 'payload_too_large',
      });
      expect(incident).not.toHaveProperty('metadata.route');
      const serialized = JSON.stringify([incident, notification]);
      for (const sentinel of sentinels) expect(serialized).not.toContain(sentinel);
    });

    it('propaga o EntityManager do report para o incidente derivado', async () => {
      const service = await makeService(makeRepo(null));

      await service.reportError(
        { message: 'Erro crítico', severity: 'critical' },
        tenantActor,
      );

      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-a' }),
        lastManager,
      );
    });

    it('mantém this.repo para persistência, spike e 413 sem tenant', async () => {
      const globalRepo = makeRepo(null, 3);
      const transactionalRepo = makeRepo(null, 0);
      const service = await makeService(globalRepo, undefined, { id: 'tenant-a' }, transactionalRepo);

      await service.reportError(
        { message: 'Upload 413 global', apiStatusCode: 413, source: 'api', severity: 'warning' },
        { ...tenantActor, tenantId: null },
      );

      expect(lastDataSource.transaction).not.toHaveBeenCalled();
      expect(globalRepo.findOne).toHaveBeenCalledTimes(1);
      expect(globalRepo.save).toHaveBeenCalledTimes(1);
      expect(globalRepo.count).toHaveBeenCalledTimes(2);
      expect(transactionalRepo.findOne).not.toHaveBeenCalled();
      expect(transactionalRepo.save).not.toHaveBeenCalled();
      expect(transactionalRepo.count).not.toHaveBeenCalled();
      expect(mockTimeline.recordEvent).not.toHaveBeenCalled();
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

    it('mantém a transação aberta enquanto a timeline direta está pendente', async () => {
      const gate = deferred();
      mockTimeline.recordEvent.mockReturnValue(gate.promise);
      const service = await makeService(makeRepo(null));
      let resolved = false;
      const report = service.reportError({ message: 'erro' }, tenantActor).then(() => { resolved = true; });

      await Promise.resolve();
      expect(resolved).toBe(false);
      gate.resolve();
      await report;
    });

    it.each(['maybeCreateIncident', 'maybeSpikeAlert', 'maybeUpload413Alert'] as const)(
      'mantém a transação aberta enquanto %s está pendente',
      async (helper) => {
        const gate = deferred();
        const service = await makeService(makeRepo(null));
        jest.spyOn(service as any, helper).mockReturnValue(gate.promise);
        let resolved = false;
        const report = service.reportError({ message: 'erro' }, tenantActor).then(() => { resolved = true; });

        await Promise.resolve();
        expect(resolved).toBe(false);
        gate.resolve();
        await report;
      },
    );

    it('não rejeita o report quando um efeito derivado falha', async () => {
      const service = await makeService(makeRepo(null));
      jest.spyOn(service as any, 'maybeSpikeAlert').mockRejectedValue(new Error('derived failure'));
      await expect(service.reportError({ message: 'erro' }, tenantActor)).resolves.toBeDefined();
    });

    it('preserva o fluxo sem tenant sem timeline direta', async () => {
      const service = await makeService(makeRepo(null));
      await service.reportError({ message: 'erro' }, { ...tenantActor, tenantId: null });
      expect(lastDataSource.transaction).not.toHaveBeenCalled();
      expect(mockTimeline.recordEvent).not.toHaveBeenCalled();
    });

    it('executa cada efeito derivado exatamente uma vez, inclusive em report deduplicado', async () => {
      const service = await makeService(makeRepo(makeReport()));
      const incident = jest.spyOn(service as any, 'maybeCreateIncident');
      const spike = jest.spyOn(service as any, 'maybeSpikeAlert');
      const upload = jest.spyOn(service as any, 'maybeUpload413Alert');
      await service.reportError({ message: 'Cannot read property of undefined', route: '/dashboard', frontendTraceId: 'trace-abc123' }, tenantActor);
      expect(incident).toHaveBeenCalledTimes(1);
      expect(spike).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledTimes(1);
      expect(mockTimeline.recordEvent).toHaveBeenCalledTimes(1);
    });

    it('minimiza o payload do incidente tenant-scoped', async () => {
      const repo = makeRepo(null);
      repo.save.mockImplementation((report) => Promise.resolve(Object.assign(report, { id: 'err-1' })));
      const service = await makeService(repo);
      await service.reportError({
        message: 'segredo livre', stack: 'stack privada', apiUrl: 'https://api/tenant/42',
        route: '/clients/42', severity: 'critical', source: 'window.onerror', metadata: { email: 'employee@example.com', trace: 'correlacionavel' },
      } as any, tenantActor);
      const payload = mockIncidents.autoCreateOrUpdate.mock.calls[0][0];
      expect(JSON.stringify(payload)).not.toContain('segredo livre');
      expect(JSON.stringify(payload)).not.toContain('https://api/tenant/42');
      expect(JSON.stringify(payload)).not.toContain('stack privada');
      expect(JSON.stringify(payload)).not.toContain('employee@example.com');
      expect(JSON.stringify(payload)).not.toContain('correlacionavel');
      expect(payload).toEqual(expect.objectContaining({
        title: 'Client error crítico',
        description: 'Erro técnico crítico detectado pelo cliente.',
        metadata: expect.objectContaining({ errorId: 'err-1', severity: 'critical', source: 'window.onerror' }),
      }));
      expect(payload.metadata).not.toHaveProperty('route');
      expect(payload.metadata).not.toHaveProperty('apiUrl');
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
        {
          message: 'mensagem-livre-sensivel-413',
          stack: 'stack-sensivel-413',
          route: '/private/tenant-sensitive-413',
          url: 'https://example.test/private/tenant-sensitive-413',
          apiUrl: 'https://api.example.test/private/tenant-sensitive-413',
          metadata: { email: 'employee-sensitive-413@example.test', arbitrary: 'metadata-sensivel-413' },
          apiStatusCode: 413,
          source: 'api',
          severity: 'warning',
        },
        actor413,
      );
      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledTimes(1);
      const payload = (mockIncidents.autoCreateOrUpdate as jest.Mock).mock.calls[0][0];
      expect(payload).toMatchObject({
        title: 'Upload 413 recorrente: 3 tentativas em 30min',
        service: 'api',
        source: 'client_errors',
        severity: 'high',
        tenantId: tenantActor.tenantId,
        description: 'Foram detectadas 3 tentativas de upload acima do limite nos últimos 30 minutos.',
        metadata: { count413: 3, apiStatusCode: 413, safeReason: 'payload_too_large' },
      });
      expect(payload.metadata).not.toHaveProperty('route');
      for (const forbidden of [
        'mensagem-livre-sensivel-413',
        'stack-sensivel-413',
        '/private/tenant-sensitive-413',
        'https://example.test/private/tenant-sensitive-413',
        'https://api.example.test/private/tenant-sensitive-413',
        'employee-sensitive-413@example.test',
        'metadata-sensivel-413',
      ]) expect(JSON.stringify(payload)).not.toContain(forbidden);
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
      expect(notifRepo.save).not.toHaveBeenCalled();
    });

    it('preserva o payload histórico do alerta 413 sem tenant', async () => {
      const repo = makeRepo(null, 3);
      const notifRepo = makeNotificationRepo();
      mockIncidents.autoCreateOrUpdate.mockClear();
      const service = await makeService(repo, notifRepo);
      await service.reportError(
        { message: 'Upload global', route: '/global/historic-route', apiStatusCode: 413, source: 'api', severity: 'warning' },
        { ...actor413, tenantId: null },
      );
      expect(lastDataSource.transaction).not.toHaveBeenCalled();
      expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
        description: 'Foram detectadas 3 tentativas de upload acima do limite nos últimos 30 minutos.',
        metadata: { count413: 3, apiStatusCode: 413, safeReason: 'payload_too_large' },
      }));
      const payload = mockIncidents.autoCreateOrUpdate.mock.calls[0][0];
      expect(JSON.stringify(payload)).not.toContain('/global/historic-route');
    });

    it('mantém o incidente 413 best-effort quando sua criação falha', async () => {
      const repo = makeRepo(null, 3);
      const notifRepo = makeNotificationRepo();
      mockIncidents.autoCreateOrUpdate.mockRejectedValueOnce(new Error('incident unavailable'));
      const service = await makeService(repo, notifRepo);
      await expect(service.reportError(
        { message: 'Upload 413 best effort', apiStatusCode: 413, source: 'api', severity: 'warning' },
        actor413,
      )).resolves.toBeDefined();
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
