import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IncidentsService } from '../incidents.service';
import { Incident } from '../entities/incident.entity';
import { IncidentEvent } from '../entities/incident-event.entity';
import { IncidentAffectedTenant } from '../entities/incident-affected-tenant.entity';
import { AuditService } from '../../audit/audit.service';
import { TenantTimelineService } from '../../tenant-timeline/tenant-timeline.service';
import { DataSource } from 'typeorm';

const mockAudit = { log: jest.fn().mockResolvedValue(null) };
const mockTimeline = { recordEvent: jest.fn().mockResolvedValue(undefined) };
const mockDataSource = {
  query: jest.fn().mockResolvedValue([{ cnt: '0' }]),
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
    events: [],
    affectedTenants: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any);

const makeEvent = (overrides: Partial<IncidentEvent> = {}): IncidentEvent =>
  Object.assign(new IncidentEvent(), {
    id: 'ev-1',
    incidentId: 'inc-1',
    type: 'incident_opened',
    message: 'Incidente criado',
    actorType: 'super_admin',
    actorEmail: 'super@system.com',
    metadata: null,
    createdAt: new Date(),
    ...overrides,
  });

const makeAffected = (overrides: Partial<IncidentAffectedTenant> = {}): IncidentAffectedTenant =>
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

const makeService = async (
  incidentRepo: ReturnType<typeof makeRepo>,
  eventRepo: ReturnType<typeof makeEventRepo>,
  affectedRepo: ReturnType<typeof makeAffectedRepo>,
) => {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      IncidentsService,
      { provide: getRepositoryToken(Incident), useValue: incidentRepo },
      { provide: getRepositoryToken(IncidentEvent), useValue: eventRepo },
      { provide: getRepositoryToken(IncidentAffectedTenant), useValue: affectedRepo },
      { provide: DataSource, useValue: mockDataSource },
      { provide: AuditService, useValue: mockAudit },
      { provide: TenantTimelineService, useValue: mockTimeline },
    ],
  }).compile();
  return module.get<IncidentsService>(IncidentsService);
};

const actor = { id: 'sa-1', email: 'super@system.com' };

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
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([incidents, 1]);
      const result = await service.findAll({ page: 1, limit: 10 });
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
    });

    it('caps limit at 100', async () => {
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([[], 0]);
      const result = await service.findAll({ page: 1, limit: 999 });
      expect(result.limit).toBe(100);
    });

    it('uses offset/limit (not skip/take) for pagination', async () => {
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ page: 2, limit: 20 });
      expect(incidentRepo.createQueryBuilder().offset).toHaveBeenCalledWith(20);
      expect(incidentRepo.createQueryBuilder().limit).toHaveBeenCalledWith(20);
    });

    it('filters by status', async () => {
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ status: 'open' });
      expect(incidentRepo.createQueryBuilder().andWhere).toHaveBeenCalledWith(
        'i.status = :status',
        { status: 'open' },
      );
    });

    it('filters by severity', async () => {
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({ severity: 'critical' });
      expect(incidentRepo.createQueryBuilder().andWhere).toHaveBeenCalledWith(
        'i.severity = :severity',
        { severity: 'critical' },
      );
    });

    it('filters by service', async () => {
      incidentRepo.createQueryBuilder().getManyAndCount.mockResolvedValue([[], 0]);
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
      await expect(service.findById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  // ── Create ─────────────────────────────────────────────────────────────────
  describe('create', () => {
    it('creates incident and opening event', async () => {
      const saved = makeIncident();
      incidentRepo.save.mockResolvedValue(saved);
      const result = await service.create({ title: 'API degradada', service: 'api', severity: 'high' }, actor);
      expect(incidentRepo.save).toHaveBeenCalled();
      expect(eventRepo.save).toHaveBeenCalled();
      expect(result.title).toBe('API degradada');
    });

    it('sanitizes metadata', async () => {
      const saved = makeIncident();
      incidentRepo.save.mockResolvedValue(saved);
      await service.create(
        { title: 'Test', metadata: { password: 'secret123', info: 'ok' } as any },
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
      const incident = makeIncident({ status: 'resolved', resolvedAt: new Date() });
      incidentRepo.findOne.mockResolvedValue(incident);
      incidentRepo.save.mockImplementation((i: any) => Promise.resolve(i));
      const result = await service.close('inc-1', 'Confirmed', actor);
      expect(result.status).toBe('closed');
      expect(result.closedAt).toBeDefined();
    });

    it('throws if incident is still open', async () => {
      const incident = makeIncident({ status: 'open' });
      incidentRepo.findOne.mockResolvedValue(incident);
      await expect(service.close('inc-1', '', actor)).rejects.toThrow(BadRequestException);
    });

    it('allows close of cancelled incident', async () => {
      const incident = makeIncident({ status: 'cancelled' });
      incidentRepo.findOne.mockResolvedValue(incident);
      incidentRepo.save.mockImplementation((i: any) => Promise.resolve(i));
      const result = await service.close('inc-1', '', actor);
      expect(result.status).toBe('closed');
    });
  });

  // ── Add Event ──────────────────────────────────────────────────────────────
  describe('addEvent', () => {
    it('adds event to incident', async () => {
      const incident = makeIncident();
      incidentRepo.findOne.mockResolvedValue(incident);
      const event = await service.addEvent('inc-1', { type: 'update', message: 'Update provided' }, actor);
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
      const affected = await service.addAffectedTenant('inc-1', 'tenant-a', 'degraded', 'Tenant A', 'tenant-a', actor);
      expect(affectedRepo.save).toHaveBeenCalled();
      expect(affected.tenantId).toBe('tenant-a');
    });

    it('returns existing if tenant already affected', async () => {
      const incident = makeIncident();
      const existing = makeAffected();
      incidentRepo.findOne.mockResolvedValue(incident);
      affectedRepo.findOne.mockResolvedValue(existing);
      const result = await service.addAffectedTenant('inc-1', 'tenant-a', undefined, undefined, undefined, actor);
      expect(affectedRepo.save).not.toHaveBeenCalled();
      expect(result.id).toBe('aff-1');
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
      await expect(service.removeAffectedTenant('inc-1', 'tenant-x', actor)).rejects.toThrow(NotFoundException);
    });
  });

  // ── Platform Health ────────────────────────────────────────────────────────
  describe('getPlatformHealth', () => {
    it('returns ok status when all good', async () => {
      incidentRepo.count.mockResolvedValue(0);
      mockDataSource.query.mockResolvedValue([{ cnt: '0' }]);
      const health = await service.getPlatformHealth({ status: 'ok', message: 'Backup ok' });
      expect(health.overallStatus).toBe('ok');
      expect(health.openIncidents).toBe(0);
      expect(health.services.find((s) => s.service === 'backup')?.status).toBe('ok');
    });

    it('returns unknown backup status when not provided', async () => {
      incidentRepo.count.mockResolvedValue(0);
      mockDataSource.query.mockResolvedValue([{ cnt: '0' }]);
      const health = await service.getPlatformHealth(undefined);
      expect(health.services.find((s) => s.service === 'backup')?.status).toBe('unknown');
    });

    it('returns degraded when DB query fails', async () => {
      mockDataSource.query
        .mockRejectedValueOnce(new Error('DB down'))
        .mockResolvedValue([{ cnt: '0' }]);
      incidentRepo.count.mockResolvedValue(0);
      const health = await service.getPlatformHealth(undefined);
      expect(health.services.find((s) => s.service === 'database')?.status).toBe('down');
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

    it('updates existing incident instead of creating duplicate', async () => {
      const existingIncident = makeIncident({ id: 'inc-existing' });
      incidentRepo.createQueryBuilder().getOne.mockResolvedValue(existingIncident);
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
      incidentRepo.createQueryBuilder().getOne.mockRejectedValue(new Error('DB error'));
      await expect(
        service.autoCreateOrUpdate({ title: 'X', service: 'api', source: 'test', severity: 'high' }),
      ).resolves.toBeUndefined();
    });
  });
});
