import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IncidentsService } from '../incidents.service';
import { Incident } from '../entities/incident.entity';
import { IncidentEvent } from '../entities/incident-event.entity';
import { IncidentAffectedTenant } from '../entities/incident-affected-tenant.entity';
import { AuditService } from '../../audit/audit.service';
import { TenantTimelineService } from '../../tenant-timeline/tenant-timeline.service';
import { RunbooksService } from '../../runbooks/runbooks.service';
import { ClientErrorReport } from '../../client-errors/entities/client-error-report.entity';
import { DataSource } from 'typeorm';
import { Tenant } from '../../../common/tenant/entities/tenant.entity';

const mockAudit = { log: jest.fn().mockResolvedValue(null) };
const mockTimeline = { recordEvent: jest.fn().mockResolvedValue(undefined) };
const mockDataSource = {
  query: jest.fn().mockResolvedValue([{ cnt: '0' }]),
  transaction: jest.fn(),
};

const makeIncident = (overrides: Partial<Incident> = {}): Incident =>
  Object.assign(new Incident(), {
    id: 'inc-1',
    title: 'API degradada',
    description: null,
    severity: 'high',
    status: 'open',
    service: 'api',
    source: null,
    sourceId: null,
    startedAt: null,
    detectedAt: new Date(),
    resolvedAt: null,
    closedAt: null,
    createdById: 'sa-1',
    createdByEmail: 'super@system.com',
    metadata: null,
    isPublic: false,
    publicTitle: null,
    publicMessage: null,
    publicStatus: null,
    publicStartedAt: null,
    publicResolvedAt: null,
    publishedAt: null,
    publishedByEmail: null,
    events: [],
    affectedTenants: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any);

const makeAffected = (
  overrides: Partial<IncidentAffectedTenant> = {},
): IncidentAffectedTenant =>
  Object.assign(new IncidentAffectedTenant(), {
    id: 'aff-1',
    incidentId: 'inc-1',
    tenantId: 'tenant-a',
    tenantName: 'Tenant A',
    tenantSlug: 'tenant-a',
    impact: null,
    createdAt: new Date(),
    ...overrides,
  });

const makeTenant = (overrides: Partial<Tenant> = {}): Tenant =>
  Object.assign(new Tenant(), {
    id: 'tenant-a',
    nome: 'Tenant A canônico',
    slug: 'tenant-a-canonico',
    ...overrides,
  });

const makeRepo = () => ({
  createQueryBuilder: jest.fn().mockReturnValue({
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    getOne: jest.fn().mockResolvedValue(null),
  }),
  findOne: jest.fn(),
  find: jest.fn().mockResolvedValue([]),
  create: jest.fn((d) => Object.assign(new Incident(), d)),
  save: jest.fn((d) => Promise.resolve(d)),
  count: jest.fn().mockResolvedValue(0),
  remove: jest.fn().mockResolvedValue(undefined),
});

const makeEventRepo = () => ({
  create: jest.fn((d) => Object.assign(new IncidentEvent(), d)),
  save: jest.fn((d) => Promise.resolve({ ...d, id: 'ev-new' })),
});

const makeAffectedRepo = () => ({
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn((d) => Object.assign(new IncidentAffectedTenant(), d)),
  save: jest.fn((d) => Promise.resolve({ ...d, id: 'aff-new' })),
  remove: jest.fn().mockResolvedValue(undefined),
});

const mockRunbooks = {
  resolveSlugForAutoIncident: jest
    .fn()
    .mockReturnValue({ runbookSlug: null, recommendedAction: null }),
};

const makeClientErrorReport = (
  overrides: Partial<ClientErrorReport> = {},
): ClientErrorReport =>
  Object.assign(new ClientErrorReport(), {
    id: 'cerr-1',
    tenantId: 'tenant-a',
    message: 'Cannot read property of undefined',
    severity: 'error',
    source: 'window.onerror',
    route: '/dashboard',
    errorType: 'TypeError',
    stack: null,
    browser: 'Chrome',
    os: 'macOS',
    occurrenceCount: 5,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any);

const makeClientErrorRepo = () => ({
  findOne: jest.fn(),
});

const makeService = async (
  incidentRepo: ReturnType<typeof makeRepo>,
  eventRepo: ReturnType<typeof makeEventRepo>,
  affectedRepo: ReturnType<typeof makeAffectedRepo>,
  clientErrorRepo?: ReturnType<typeof makeClientErrorRepo>,
  lockedTenant: Tenant | null = makeTenant(),
) => {
  const tenantRepo = { findOne: jest.fn().mockResolvedValue(lockedTenant) };
  const manager = {
    getRepository: jest.fn((entity) => {
      if (entity === Tenant) return tenantRepo;
      if (entity === Incident) return incidentRepo;
      if (entity === IncidentAffectedTenant) return affectedRepo;
      return undefined;
    }),
  };
  mockDataSource.transaction.mockImplementation(async (callback: any) =>
    callback(manager),
  );
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      IncidentsService,
      { provide: getRepositoryToken(Incident), useValue: incidentRepo },
      { provide: getRepositoryToken(IncidentEvent), useValue: eventRepo },
      {
        provide: getRepositoryToken(IncidentAffectedTenant),
        useValue: affectedRepo,
      },
      {
        provide: getRepositoryToken(ClientErrorReport),
        useValue: clientErrorRepo ?? makeClientErrorRepo(),
      },
      { provide: DataSource, useValue: mockDataSource },
      { provide: AuditService, useValue: mockAudit },
      { provide: TenantTimelineService, useValue: mockTimeline },
      { provide: RunbooksService, useValue: mockRunbooks },
    ],
  }).compile();
  return module.get<IncidentsService>(IncidentsService);
};

const actor = { id: 'sa-1', email: 'super@system.com' };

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
describe('IncidentsService', () => {
  let incidentRepo: ReturnType<typeof makeRepo>;
  let eventRepo: ReturnType<typeof makeEventRepo>;
  let affectedRepo: ReturnType<typeof makeAffectedRepo>;
  let service: IncidentsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    incidentRepo = makeRepo();
    eventRepo = makeEventRepo();
    affectedRepo = makeAffectedRepo();
    service = await makeService(incidentRepo, eventRepo, affectedRepo);
  });

  // ── List ───────────────────────────────────────────────────────────────────
  describe('findAll', () => {
    it('returns paginated results', async () => {
      const incidents = [makeIncident()];
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([incidents, 1]);
      const result = await service.findAll({ page: 1, limit: 10 });
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
    });

    it('caps limit at 100', async () => {
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([[], 0]);
      const result = await service.findAll({ page: 1, limit: 999 });
      expect(result.limit).toBe(100);
    });

    it('uses offset/limit (not skip/take) for pagination', async () => {
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ page: 2, limit: 20 });
      expect(incidentRepo.createQueryBuilder().offset).toHaveBeenCalledWith(20);
      expect(incidentRepo.createQueryBuilder().limit).toHaveBeenCalledWith(20);
    });

    it('filters by status', async () => {
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ status: 'open' });
      expect(incidentRepo.createQueryBuilder().andWhere).toHaveBeenCalledWith(
        'i.status = :status',
        { status: 'open' },
      );
    });

    it('filters by severity', async () => {
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ severity: 'critical' });
      expect(incidentRepo.createQueryBuilder().andWhere).toHaveBeenCalledWith(
        'i.severity = :severity',
        { severity: 'critical' },
      );
    });

    it('filters by service', async () => {
      incidentRepo
        .createQueryBuilder()
        .getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ service: 'database' });
      expect(incidentRepo.createQueryBuilder().andWhere).toHaveBeenCalledWith(
        'i.service = :service',
        { service: 'database' },
      );
    });
  });

  // ── Find by ID ─────────────────────────────────────────────────────────────
  describe('findById', () => {
    it('returns incident when found', async () => {
      const incident = makeIncident();
      incidentRepo.findOne.mockResolvedValue(incident);
      const result = await service.findById('inc-1');
      expect(result.id).toBe('inc-1');
    });

    it('throws NotFoundException when not found', async () => {
      incidentRepo.findOne.mockResolvedValue(null);
      await expect(service.findById('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── Create ─────────────────────────────────────────────────────────────────
  describe('create', () => {
    it('creates incident and opening event', async () => {
      const saved = makeIncident();
      incidentRepo.save.mockResolvedValue(saved);
      const result = await service.create(
        { title: 'API degradada', service: 'api', severity: 'high' },
        actor,
      );
      expect(incidentRepo.save).toHaveBeenCalled();
      expect(eventRepo.save).toHaveBeenCalled();
      expect(result.title).toBe('API degradada');
    });

    it('sanitizes metadata', async () => {
      const saved = makeIncident();
      incidentRepo.save.mockResolvedValue(saved);
      await service.create(
        {
          title: 'Test',
          metadata: { password: 'secret123', info: 'ok' } as any,
        },
        actor,
      );
      const createCall = incidentRepo.create.mock.calls[0][0];
      expect(createCall.metadata?.password).toBe('[REDACTED]');
      expect(createCall.metadata?.info).toBe('ok');
    });
  });

  // ── Resolve ────────────────────────────────────────────────────────────────
  describe('resolve', () => {
    it('sets resolvedAt and status resolved', async () => {
      const incident = makeIncident({ status: 'open' });
      incidentRepo.findOne.mockResolvedValue(incident);
      incidentRepo.save.mockImplementation((i: any) => Promise.resolve(i));
      const result = await service.resolve('inc-1', 'Fixed', actor);
      expect(result.status).toBe('resolved');
      expect(result.resolvedAt).toBeDefined();
    });
  });

  // ── Close ──────────────────────────────────────────────────────────────────
  describe('close', () => {
    it('sets closedAt and status closed when resolved', async () => {
      const incident = makeIncident({
        status: 'resolved',
        resolvedAt: new Date(),
      });
      incidentRepo.findOne.mockResolvedValue(incident);
      incidentRepo.save.mockImplementation((i: any) => Promise.resolve(i));
      const result = await service.close('inc-1', 'Confirmed', actor);
      expect(result.status).toBe('closed');
      expect(result.closedAt).toBeDefined();
    });

    it('throws if incident is still open', async () => {
      const incident = makeIncident({ status: 'open' });
      incidentRepo.findOne.mockResolvedValue(incident);
      await expect(service.close('inc-1', '', actor)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('allows close of cancelled incident', async () => {
      const incident = makeIncident({ status: 'cancelled' });
      incidentRepo.findOne.mockResolvedValue(incident);
      incidentRepo.save.mockImplementation((i: any) => Promise.resolve(i));
      const result = await service.close('inc-1', '', actor);
      expect(result.status).toBe('closed');
    });
  });

  describe('bulk actions', () => {
    it('acknowledges only incidents without previous acknowledgement and writes aggregate audit', async () => {
      const open = makeIncident({
        id: '11111111-1111-4111-8111-111111111111',
        acknowledgedAt: null,
        acknowledgedBy: null,
      });
      const alreadyAcked = makeIncident({
        id: '22222222-2222-4222-8222-222222222222',
        acknowledgedAt: new Date(),
        acknowledgedBy: 'other@system.com',
      });
      incidentRepo.find.mockResolvedValue([open, alreadyAcked]);
      incidentRepo.save.mockImplementation((items: any) =>
        Promise.resolve(items),
      );

      const result = await service.bulkAcknowledge(
        [open.id, alreadyAcked.id],
        'Triagem operacional',
        actor,
      );

      expect(result.affected).toBe(1);
      expect(result.skipped).toBe(1);
      expect(incidentRepo.save).toHaveBeenCalledWith([
        expect.objectContaining({ id: open.id }),
      ]);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_ACKNOWLEDGED',
          entityName: 'IncidentBulk',
          newData: expect.objectContaining({
            quantity: 1,
            ids: [open.id, alreadyAcked.id],
          }),
        }),
      );
    });

    it('bulkResolve requires acknowledged active incidents', async () => {
      const incident = makeIncident({
        id: '11111111-1111-4111-8111-111111111111',
        status: 'open',
        acknowledgedAt: null,
      });
      incidentRepo.find.mockResolvedValue([incident]);

      await expect(
        service.bulkResolve([incident.id], 'Corrigido', actor),
      ).rejects.toThrow(BadRequestException);
      expect(incidentRepo.save).not.toHaveBeenCalled();
    });

    it('bulkResolve resolves acknowledged active incidents', async () => {
      const incident = makeIncident({
        id: '11111111-1111-4111-8111-111111111111',
        status: 'investigating',
        acknowledgedAt: new Date(),
        acknowledgedBy: actor.email,
      });
      incidentRepo.find.mockResolvedValue([incident]);
      incidentRepo.save.mockImplementation((items: any) =>
        Promise.resolve(items),
      );

      const result = await service.bulkResolve(
        [incident.id],
        'Corrigido',
        actor,
      );

      expect(result.affected).toBe(1);
      expect(incident.status).toBe('resolved');
      expect(incident.resolvedAt).toBeDefined();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_RESOLVED',
          entityName: 'IncidentBulk',
        }),
      );
    });

    it('bulkClose only closes resolved incidents', async () => {
      const incident = makeIncident({
        id: '11111111-1111-4111-8111-111111111111',
        status: 'open',
      });
      incidentRepo.find.mockResolvedValue([incident]);

      await expect(
        service.bulkClose([incident.id], 'Encerrado', actor),
      ).rejects.toThrow(BadRequestException);
      expect(incidentRepo.save).not.toHaveBeenCalled();
    });

    it('bulkClose closes resolved incidents', async () => {
      const incident = makeIncident({
        id: '11111111-1111-4111-8111-111111111111',
        status: 'resolved',
        resolvedAt: new Date(),
      });
      incidentRepo.find.mockResolvedValue([incident]);
      incidentRepo.save.mockImplementation((items: any) =>
        Promise.resolve(items),
      );

      const result = await service.bulkClose([incident.id], 'Encerrado', actor);

      expect(result.affected).toBe(1);
      expect(incident.status).toBe('closed');
      expect(incident.closedAt).toBeDefined();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_CLOSED',
          entityName: 'IncidentBulk',
        }),
      );
    });
  });

  // ── Add Event ──────────────────────────────────────────────────────────────
  describe('addEvent', () => {
    it('adds event to incident', async () => {
      const incident = makeIncident();
      incidentRepo.findOne.mockResolvedValue(incident);
      const event = await service.addEvent(
        'inc-1',
        { type: 'update', message: 'Update provided' },
        actor,
      );
      expect(eventRepo.save).toHaveBeenCalled();
      expect(event.type).toBe('update');
    });
  });

  // ── Affected Tenants ───────────────────────────────────────────────────────
  describe('addAffectedTenant', () => {
    it('adds tenant to incident', async () => {
      const incident = makeIncident();
      incidentRepo.findOne.mockResolvedValue(incident);
      affectedRepo.findOne.mockResolvedValue(null);
      const affected = await service.addAffectedTenant(
        'inc-1',
        'tenant-a',
        'degraded',
        'Tenant A',
        'tenant-a',
        actor,
      );
      expect(affectedRepo.save).toHaveBeenCalled();
      expect(affected.tenantId).toBe('tenant-a');
      expect(affected.tenantName).toBe('Tenant A canônico');
      expect(affected.tenantSlug).toBe('tenant-a-canonico');
    });

    it('returns existing if tenant already affected', async () => {
      const incident = makeIncident();
      const existing = makeAffected();
      incidentRepo.findOne.mockResolvedValue(incident);
      affectedRepo.findOne.mockResolvedValue(existing);
      const result = await service.addAffectedTenant(
        'inc-1',
        'tenant-a',
        undefined,
        undefined,
        undefined,
        actor,
      );
      expect(affectedRepo.save).not.toHaveBeenCalled();
      expect(result.id).toBe('aff-1');
    });

    it('rejects a deleted tenant before creating an association or timeline', async () => {
      const serviceWithMissingTenant = await makeService(
        incidentRepo,
        eventRepo,
        affectedRepo,
        undefined,
        null,
      );

      await expect(
        serviceWithMissingTenant.addAffectedTenant(
          'inc-1',
          'tenant-deleted',
          'degraded',
          'untrusted name',
          'untrusted-slug',
          actor,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(affectedRepo.save).not.toHaveBeenCalled();
      expect(mockTimeline.recordEvent).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
    });
  });

  describe('removeAffectedTenant', () => {
    it('removes affected tenant', async () => {
      const existing = makeAffected();
      affectedRepo.findOne.mockResolvedValue(existing);
      await service.removeAffectedTenant('inc-1', 'tenant-a', actor);
      expect(affectedRepo.remove).toHaveBeenCalledWith(existing);
    });

    it('throws if tenant not in incident', async () => {
      affectedRepo.findOne.mockResolvedValue(null);
      await expect(
        service.removeAffectedTenant('inc-1', 'tenant-x', actor),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── Platform Health ────────────────────────────────────────────────────────
  describe('getPlatformHealth', () => {
    it('returns ok status when all good', async () => {
      incidentRepo.count.mockResolvedValue(0);
      mockDataSource.query.mockResolvedValue([{ cnt: '0' }]);
      const health = await service.getPlatformHealth({
        status: 'ok',
        message: 'Backup ok',
      });
      expect(health.overallStatus).toBe('ok');
      expect(health.openIncidents).toBe(0);
      expect(health.services.find((s) => s.service === 'backup')?.status).toBe(
        'ok',
      );
    });

    it('returns unknown backup status when not provided', async () => {
      incidentRepo.count.mockResolvedValue(0);
      mockDataSource.query.mockResolvedValue([{ cnt: '0' }]);
      const health = await service.getPlatformHealth(undefined);
      expect(health.services.find((s) => s.service === 'backup')?.status).toBe(
        'unknown',
      );
    });

    it('returns degraded when DB query fails', async () => {
      mockDataSource.query
        .mockRejectedValueOnce(new Error('DB down'))
        .mockResolvedValue([{ cnt: '0' }]);
      incidentRepo.count.mockResolvedValue(0);
      const health = await service.getPlatformHealth(undefined);
      expect(
        health.services.find((s) => s.service === 'database')?.status,
      ).toBe('down');
    });
  });

  // ── Auto-create / Dedup ────────────────────────────────────────────────────
  describe('autoCreateOrUpdate', () => {
    it('creates new incident when none exists', async () => {
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());
      await service.autoCreateOrUpdate({
        title: 'Critical error',
        service: 'frontend',
        source: 'client_errors',
        sourceId: 'err-1',
        severity: 'critical',
      });
      expect(incidentRepo.save).toHaveBeenCalled();
    });

    it('só resolve após addAffectedTenant assentar a timeline indireta', async () => {
      const incidentRepo = makeRepo();
      const eventRepo = makeEventRepo();
      const affectedRepo = makeAffectedRepo();
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());
      incidentRepo.findOne.mockResolvedValue(makeIncident());
      const timelineStarted = deferred();
      const timelineGate = deferred();
      mockTimeline.recordEvent.mockImplementation(() => {
        timelineStarted.resolve();
        return timelineGate.promise;
      });
      const service = await makeService(incidentRepo, eventRepo, affectedRepo);
      let resolved = false;
      const derived = service.autoCreateOrUpdate({
        title: 'Critical error', service: 'frontend', source: 'client_errors',
        sourceId: 'err-1', severity: 'critical', tenantId: 'tenant-a',
      }).then(() => { resolved = true; });

      await timelineStarted.promise;
      expect(resolved).toBe(false);
      timelineGate.resolve();
      await derived;
      expect(resolved).toBe(true);
    });

    it('updates existing incident instead of creating duplicate', async () => {
      const existingIncident = makeIncident({ id: 'inc-existing' });
      incidentRepo
        .createQueryBuilder()
        .getOne.mockResolvedValue(existingIncident);
      await service.autoCreateOrUpdate({
        title: 'Critical error again',
        service: 'frontend',
        source: 'client_errors',
        sourceId: 'err-1',
        severity: 'critical',
      });
      expect(incidentRepo.save).not.toHaveBeenCalled();
      expect(eventRepo.save).toHaveBeenCalled();
    });

    it('does not throw if auto-create fails', async () => {
      incidentRepo
        .createQueryBuilder()
        .getOne.mockRejectedValue(new Error('DB error'));
      await expect(
        service.autoCreateOrUpdate({
          title: 'X',
          service: 'api',
          source: 'test',
          severity: 'high',
        }),
      ).resolves.toBeUndefined();
    });

    it('atribui runbookSlug quando RunbooksService retorna slug', async () => {
      mockRunbooks.resolveSlugForAutoIncident.mockReturnValueOnce({
        runbookSlug: 'p1-deploy-failed',
        recommendedAction: 'Verificar deploy e executar rollback se necessário',
      });
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());

      await service.autoCreateOrUpdate({
        title: 'Deploy falhou',
        service: 'api',
        source: 'deploy_failed',
        severity: 'high',
      });

      expect(incidentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          runbookSlug: 'p1-deploy-failed',
          recommendedAction:
            'Verificar deploy e executar rollback se necessário',
        }),
      );
    });

    it('runbookSlug null quando sem mapeamento', async () => {
      mockRunbooks.resolveSlugForAutoIncident.mockReturnValueOnce({
        runbookSlug: null,
        recommendedAction: null,
      });
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());

      await service.autoCreateOrUpdate({
        title: 'Evento desconhecido',
        service: 'unknown',
        source: 'xyz',
        severity: 'low',
      });

      expect(incidentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ runbookSlug: null }),
      );
    });
  });

  // ── publishIncident ────────────────────────────────────────────────────────
  describe('publishIncident', () => {
    it('publishes an incident with required public fields', async () => {
      const incident = makeIncident({ isPublic: false });
      incidentRepo.findOne.mockResolvedValue(incident);
      const saved = makeIncident({
        isPublic: true,
        publicTitle: 'Instabilidade na API',
        publicMessage: 'Estamos investigando.',
      });
      incidentRepo.save.mockResolvedValue(saved);

      const result = await service.publishIncident(
        'inc-1',
        {
          isPublic: true,
          publicTitle: 'Instabilidade na API',
          publicMessage: 'Estamos investigando.',
          publicStatus: 'investigating',
        },
        actor,
      );

      expect(incidentRepo.save).toHaveBeenCalled();
      expect(result.isPublic).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_PUBLISHED' }),
      );
    });

    it('unpublishes an incident', async () => {
      const incident = makeIncident({
        isPublic: true,
        publicTitle: 'Instabilidade na API',
        publicMessage: 'Estamos investigando.',
      });
      incidentRepo.findOne.mockResolvedValue(incident);
      const saved = makeIncident({ isPublic: false });
      incidentRepo.save.mockResolvedValue(saved);

      const result = await service.publishIncident(
        'inc-1',
        { isPublic: false },
        actor,
      );

      expect(result.isPublic).toBe(false);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_UNPUBLISHED' }),
      );
    });

    it('updates public message when already published', async () => {
      const incident = makeIncident({
        isPublic: true,
        publicTitle: 'Título',
        publicMessage: 'Mensagem antiga',
      });
      incidentRepo.findOne.mockResolvedValue(incident);
      const saved = makeIncident({
        isPublic: true,
        publicTitle: 'Título',
        publicMessage: 'Mensagem nova',
      });
      incidentRepo.save.mockResolvedValue(saved);

      await service.publishIncident(
        'inc-1',
        {
          isPublic: true,
          publicTitle: 'Título',
          publicMessage: 'Mensagem nova',
        },
        actor,
      );

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_PUBLIC_UPDATED' }),
      );
    });

    it('throws BadRequestException when publishing without publicTitle', async () => {
      incidentRepo.findOne.mockResolvedValue(makeIncident());
      await expect(
        service.publishIncident(
          'inc-1',
          { isPublic: true, publicMessage: 'Mensagem' },
          actor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when publishing without publicMessage', async () => {
      incidentRepo.findOne.mockResolvedValue(makeIncident());
      await expect(
        service.publishIncident(
          'inc-1',
          { isPublic: true, publicTitle: 'Título' },
          actor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException if incident does not exist', async () => {
      incidentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.publishIncident(
          'missing-id',
          { isPublic: true, publicTitle: 'T', publicMessage: 'M' },
          actor,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── getPublicStatus ────────────────────────────────────────────────────────
  describe('getPublicStatus', () => {
    it('returns operational when no active public incidents', async () => {
      incidentRepo.find.mockResolvedValue([]);
      const result = await service.getPublicStatus();
      expect(result.overallStatus).toBe('operational');
      expect(result.activeIncidents).toHaveLength(0);
      expect(result.message).toContain('operando normalmente');
    });

    it('returns major_outage when critical public incident active', async () => {
      const criticalIncident = makeIncident({
        isPublic: true,
        severity: 'critical',
        status: 'open',
      });
      incidentRepo.find
        .mockResolvedValueOnce([criticalIncident])
        .mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      expect(result.overallStatus).toBe('major_outage');
    });

    it('returns partial_outage when high public incident active', async () => {
      const highIncident = makeIncident({
        isPublic: true,
        severity: 'high',
        status: 'open',
      });
      incidentRepo.find
        .mockResolvedValueOnce([highIncident])
        .mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      expect(result.overallStatus).toBe('partial_outage');
    });

    it('returns degraded when medium public incident active', async () => {
      const mediumIncident = makeIncident({
        isPublic: true,
        severity: 'medium',
        status: 'open',
      });
      incidentRepo.find
        .mockResolvedValueOnce([mediumIncident])
        .mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      expect(result.overallStatus).toBe('degraded');
    });

    it('does not expose tenantId, metadata, createdByEmail or affectedTenants', async () => {
      const incident = makeIncident({
        isPublic: true,
        severity: 'medium',
        status: 'open',
        createdByEmail: 'secret@internal.com',
        metadata: { secret: 'internal data' } as any,
      });
      incidentRepo.find
        .mockResolvedValueOnce([incident])
        .mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      const raw = JSON.stringify(result);
      expect(raw).not.toContain('secret@internal.com');
      expect(raw).not.toContain('internal data');
      expect(raw).not.toContain('affectedTenants');
      expect(raw).not.toContain('createdByEmail');
      expect(raw).not.toContain('tenantId');
    });

    it('shows private incident only when isPublic=true', async () => {
      const privateIncident = makeIncident({
        isPublic: false,
        severity: 'critical',
        status: 'open',
      });
      incidentRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      expect(result.overallStatus).toBe('operational');
      expect(result.activeIncidents).toHaveLength(0);
      expect(privateIncident.isPublic).toBe(false);
    });

    it('includes resolved incident in recentIncidents', async () => {
      const resolved = makeIncident({
        isPublic: true,
        status: 'resolved',
        resolvedAt: new Date(),
        publicTitle: 'Resolvido',
        publicMessage: 'Problema corrigido.',
      });
      incidentRepo.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([resolved]);
      const result = await service.getPublicStatus();
      expect(result.recentIncidents).toHaveLength(1);
      expect(result.recentIncidents[0].publicTitle).toBe('Resolvido');
    });

    it('returns all 7 components', async () => {
      incidentRepo.find.mockResolvedValue([]);
      const result = await service.getPublicStatus();
      expect(result.components).toHaveLength(7);
      const keys = result.components.map((c) => c.key);
      expect(keys).toContain('web');
      expect(keys).toContain('api');
      expect(keys).toContain('database');
      expect(keys).toContain('auth');
      expect(keys).toContain('orders');
      expect(keys).toContain('support');
      expect(keys).toContain('backup');
    });

    it('marks affected component as degraded when service has active incident', async () => {
      const apiIncident = makeIncident({
        isPublic: true,
        severity: 'medium',
        status: 'open',
        service: 'api',
      });
      incidentRepo.find
        .mockResolvedValueOnce([apiIncident])
        .mockResolvedValueOnce([]);
      const result = await service.getPublicStatus();
      const apiComp = result.components.find((c) => c.key === 'api');
      expect(apiComp?.status).toBe('degraded');
      const dbComp = result.components.find((c) => c.key === 'database');
      expect(dbComp?.status).toBe('operational');
    });

    it('endpoint works without authentication (no auth dependencies called)', async () => {
      incidentRepo.find.mockResolvedValue([]);
      await expect(service.getPublicStatus()).resolves.toBeDefined();
    });
  });

  // ── resolveImpactScope (ZD4.5) ──────────────────────────────────────────────
  describe('resolveImpactScope', () => {
    it('returns GLOBAL for /health source', async () => {
      expect(service.resolveImpactScope({ source: '/health' })).toBe('GLOBAL');
    });

    it('returns GLOBAL for login source', async () => {
      expect(service.resolveImpactScope({ source: '/auth/login' })).toBe(
        'GLOBAL',
      );
    });

    it('returns DEPLOY_RELATED for rollback_executed', async () => {
      expect(service.resolveImpactScope({ source: 'rollback_executed' })).toBe(
        'DEPLOY_RELATED',
      );
    });

    it('returns DEPLOY_RELATED for deploy_failed', async () => {
      expect(service.resolveImpactScope({ source: 'deploy_failed' })).toBe(
        'DEPLOY_RELATED',
      );
    });

    it('returns INFRASTRUCTURE for /health/ready', async () => {
      expect(service.resolveImpactScope({ source: '/health/ready' })).toBe(
        'INFRASTRUCTURE',
      );
    });

    it('returns INFRASTRUCTURE for redis', async () => {
      expect(service.resolveImpactScope({ source: 'redis_down' })).toBe(
        'INFRASTRUCTURE',
      );
    });

    it('returns BACKUP_ONLY for service=backup', async () => {
      expect(service.resolveImpactScope({ service: 'backup' })).toBe(
        'BACKUP_ONLY',
      );
    });

    it('returns PAYMENT_ONLY for service=payment', async () => {
      expect(service.resolveImpactScope({ service: 'payment' })).toBe(
        'PAYMENT_ONLY',
      );
    });

    it('returns WEBSOCKET_ONLY for service=websocket', async () => {
      expect(service.resolveImpactScope({ service: 'websocket' })).toBe(
        'WEBSOCKET_ONLY',
      );
    });

    it('returns FRONTEND_ONLY for service=frontend', async () => {
      expect(service.resolveImpactScope({ service: 'frontend' })).toBe(
        'FRONTEND_ONLY',
      );
    });

    it('returns SINGLE_ROUTE for /pedidos route', async () => {
      expect(service.resolveImpactScope({ source: '/pedidos/123' })).toBe(
        'SINGLE_ROUTE',
      );
    });

    it('returns SINGLE_TENANT for service=tenant', async () => {
      expect(service.resolveImpactScope({ service: 'tenant' })).toBe(
        'SINGLE_TENANT',
      );
    });

    it('returns UNKNOWN for unrecognized input', async () => {
      expect(
        service.resolveImpactScope({
          source: 'xyz_unknown',
          service: 'unknown',
        }),
      ).toBe('UNKNOWN');
    });
  });

  // ── acknowledgeIncident (ZD4.5) ─────────────────────────────────────────────
  describe('acknowledgeIncident', () => {
    it('sets acknowledgedAt and acknowledgedBy and creates event + audit', async () => {
      const incident = makeIncident({
        acknowledgedAt: null,
        acknowledgedBy: null,
      });
      incidentRepo.findOne.mockResolvedValue({
        ...incident,
        events: [],
        affectedTenants: [],
      });
      const saved = makeIncident({
        acknowledgedAt: new Date(),
        acknowledgedBy: actor.email,
      });
      incidentRepo.save.mockResolvedValue(saved);

      const result = await service.acknowledgeIncident('inc-1', actor);

      expect(result.alreadyAcknowledged).toBe(false);
      expect(incidentRepo.save).toHaveBeenCalled();
      expect(eventRepo.save).toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_ACKNOWLEDGED' }),
      );
    });

    it('returns alreadyAcknowledged=true if already acked', async () => {
      const incident = makeIncident({
        acknowledgedAt: new Date(),
        acknowledgedBy: 'other@system.com',
      });
      incidentRepo.findOne.mockResolvedValue({
        ...incident,
        events: [],
        affectedTenants: [],
      });

      const result = await service.acknowledgeIncident('inc-1', actor);

      expect(result.alreadyAcknowledged).toBe(true);
      expect(incidentRepo.save).not.toHaveBeenCalled();
    });

    it('throws NotFoundException if incident does not exist', async () => {
      incidentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.acknowledgeIncident('missing', actor),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── createFromClientError (ZD4.5) ────────────────────────────────────────────
  describe('createFromClientError', () => {
    let clientErrorRepo: ReturnType<typeof makeClientErrorRepo>;

    beforeEach(async () => {
      clientErrorRepo = makeClientErrorRepo();
      service = await makeService(
        incidentRepo,
        eventRepo,
        affectedRepo,
        clientErrorRepo,
      );
    });

    it('creates new incident from critical error and returns created=true', async () => {
      const err = makeClientErrorReport({
        severity: 'critical',
        route: '/dashboard',
        tenantId: null,
      });
      clientErrorRepo.findOne.mockResolvedValue(err);
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      const saved = makeIncident({
        service: 'frontend',
        source: 'client_errors',
        sourceId: err.id,
        impactScope: 'FRONTEND_ONLY',
      } as any);
      incidentRepo.save.mockResolvedValue(saved);

      const result = await service.createFromClientError('cerr-1', actor);

      expect(result.created).toBe(true);
      expect(incidentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          service: 'frontend',
          source: 'client_errors',
          sourceId: err.id,
        }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CLIENT_ERROR_CONVERTED_TO_INCIDENT',
        }),
      );
    });

    it('returns created=false if open incident already exists for this error', async () => {
      const err = makeClientErrorReport({ tenantId: null });
      clientErrorRepo.findOne.mockResolvedValue(err);
      const existing = makeIncident({
        source: 'client_errors',
        sourceId: err.id,
      });
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(existing);

      const result = await service.createFromClientError('cerr-1', actor);

      expect(result.created).toBe(false);
      expect(result.incident.id).toBe(existing.id);
    });

    it('throws NotFoundException if clientError does not exist', async () => {
      clientErrorRepo.findOne.mockResolvedValue(null);
      await expect(
        service.createFromClientError('missing', actor),
      ).rejects.toThrow(NotFoundException);
    });

    it('assigns impactScope=FRONTEND_ONLY for frontend errors', async () => {
      const err = makeClientErrorReport({
        severity: 'error',
        route: '/some-route',
        source: 'window.onerror',
        tenantId: null,
      });
      clientErrorRepo.findOne.mockResolvedValue(err);
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());

      await service.createFromClientError('cerr-1', actor);

      expect(incidentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ impactScope: 'FRONTEND_ONLY' }),
      );
    });

    it('runbook continues to be assigned during conversion', async () => {
      mockRunbooks.resolveSlugForAutoIncident.mockReturnValueOnce({
        runbookSlug: 'p1-frontend-react-errors',
        recommendedAction: 'Verificar erros no Sentry',
      });
      const err = makeClientErrorReport({
        severity: 'critical',
        tenantId: null,
      });
      clientErrorRepo.findOne.mockResolvedValue(err);
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(null);
      incidentRepo.save.mockResolvedValue(makeIncident());

      await service.createFromClientError('cerr-1', actor);

      expect(incidentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ runbookSlug: 'p1-frontend-react-errors' }),
      );
    });
  });
});
