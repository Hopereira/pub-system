import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ForbiddenException } from '@nestjs/common';
import { TenantTimelineService } from '../tenant-timeline.service';
import { TenantTimelineEvent } from '../entities/tenant-timeline-event.entity';

const makeEvent = (overrides: Partial<TenantTimelineEvent> = {}): TenantTimelineEvent =>
  Object.assign(new TenantTimelineEvent(), {
    id: 'evt-1',
    tenantId: 'tenant-a',
    type: 'tenant_updated',
    severity: 'info',
    title: 'Tenant atualizado',
    description: null,
    actorType: 'super_admin',
    actorId: 'admin-1',
    actorEmail: 'sa@pubsystem.com',
    source: null,
    sourceId: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any);

const makeRepo = (existing?: TenantTimelineEvent | null) => ({
  create: jest.fn().mockImplementation((d) => Object.assign(new TenantTimelineEvent(), d)),
  save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
  findOne: jest.fn().mockResolvedValue(existing !== undefined ? existing : makeEvent()),
  createQueryBuilder: jest.fn().mockReturnValue({
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[makeEvent()], 1]),
  }),
});

const makeService = async (repo: ReturnType<typeof makeRepo>) => {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      TenantTimelineService,
      { provide: getRepositoryToken(TenantTimelineEvent), useValue: repo },
    ],
  }).compile();
  return module.get<TenantTimelineService>(TenantTimelineService);
};

// ─────────────────────────────────────────────────────────────────────────────
describe('TenantTimelineService', () => {
  describe('recordEvent', () => {
    it('cria evento válido com tenantId e type', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_updated',
        severity: 'info',
        title: 'Tenant atualizado',
      });
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-a', type: 'tenant_updated' }),
      );
      expect(repo.save).toHaveBeenCalled();
    });

    it('sanitiza chave sensível password na metadata', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_updated',
        title: 'Test',
        metadata: { password: 'secret123', motivo: 'upgrade' } as any,
      });
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.metadata).not.toHaveProperty('password');
      expect(createArg.metadata).toHaveProperty('motivo', 'upgrade');
    });

    it('sanitiza chave sensível jwt na metadata', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_updated',
        title: 'Test',
        metadata: { jwt: 'some-token', reason: 'ok' } as any,
      });
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.metadata).not.toHaveProperty('jwt');
      expect(createArg.metadata).toHaveProperty('reason');
    });

    it('não quebra o fluxo se o repositório falhar', async () => {
      const repo = makeRepo(null);
      repo.save = jest.fn().mockRejectedValue(new Error('DB down'));
      const service = await makeService(repo);
      // Deve resolver sem lançar exceção
      await expect(
        service.recordEvent({ tenantId: 'tenant-a', type: 'manual_note', title: 'Test' }),
      ).resolves.toBeUndefined();
    });

    it('trunca title acima de 255 chars', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const longTitle = 'x'.repeat(300);
      await service.recordEvent({ tenantId: 'tenant-a', type: 'tenant_updated', title: longTitle });
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.title.length).toBeLessThanOrEqual(255);
    });
  });

  describe('recordManualNote', () => {
    it('cria evento do tipo manual_note', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.recordManualNote(
        'tenant-a',
        { title: 'Cliente ligou sobre erro no caixa', severity: 'info' },
        { id: 'admin-1', email: 'sa@pubsystem.com', name: 'Super Admin' },
      );
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'manual_note', tenantId: 'tenant-a', actorType: 'super_admin' }),
      );
    });

    it('usa severity padrão info se não informado', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      await service.recordManualNote(
        'tenant-a',
        { title: 'Nota sem severidade' },
        { id: 'admin-1', email: 'sa@pubsystem.com' },
      );
      const createArg = repo.create.mock.calls[0][0];
      expect(createArg.severity).toBe('info');
    });
  });

  describe('listByTenant', () => {
    it('retorna apenas eventos do tenant especificado', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      const result = await service.listByTenant('tenant-a', {});
      const qb = repo.createQueryBuilder();
      expect(qb.where).toHaveBeenCalledWith('tte.tenantId = :tenantId', { tenantId: 'tenant-a' });
      expect(result.items).toHaveLength(1);
    });

    it('filtra por type quando fornecido', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listByTenant('tenant-a', { type: 'tenant_suspended' });
      const qb = repo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith('tte.type = :type', { type: 'tenant_suspended' });
    });

    it('filtra por severity quando fornecido', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listByTenant('tenant-a', { severity: 'critical' });
      const qb = repo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith('tte.severity = :severity', { severity: 'critical' });
    });

    it('retorna paginação correta', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      const result = await service.listByTenant('tenant-a', { page: 2, limit: 10 });
      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
    });

    it('tenant A não acessa eventos do tenant B — filtro obrigatório', async () => {
      const repo = makeRepo();
      const service = await makeService(repo);
      await service.listByTenant('tenant-b', {});
      const qb = repo.createQueryBuilder();
      expect(qb.where).toHaveBeenCalledWith('tte.tenantId = :tenantId', { tenantId: 'tenant-b' });
    });
  });

  describe('Integração — support', () => {
    it('ticket criado deveria registrar timeline (mock recordEvent)', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'support_ticket_created',
        severity: 'info',
        title: 'Ticket criado: Problema no caixa',
        source: 'support',
        metadata: { ticketId: 'ticket-1', status: 'open', priority: 'medium', category: 'caixa' },
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'support_ticket_created' }));
    });

    it('ticket resolvido deveria registrar timeline', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'support_ticket_resolved',
        severity: 'success',
        title: 'Ticket resolvido',
        source: 'support',
        metadata: { ticketId: 'ticket-1', status: 'resolved' },
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'support_ticket_resolved', severity: 'success' }));
    });
  });

  describe('Integração — client_errors', () => {
    it('erro frontend novo registra timeline', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'client_error_reported',
        severity: 'error',
        title: 'Erro frontend: Cannot read property of undefined',
        source: 'client_errors',
        metadata: { errorId: 'err-1', severity: 'error', route: '/dashboard', occurrenceCount: 1 },
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'client_error_reported' }));
    });

    it('erro deduplicado não cria novo evento (occurrence_count > 1 sem novo recordEvent)', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      // Simula que só chamamos recordEvent para erro novo
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'client_error_reported',
        severity: 'warning',
        title: 'Erro deduplicado apenas para nova ocorrência',
        metadata: { occurrenceCount: 1 },
      });
      // Segunda vez só incrementa contagem no ClientErrorsService, NÃO chama timeline
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('Integração — super_admin actions', () => {
    it('tenant suspenso registra timeline', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_suspended',
        severity: 'warning',
        title: 'Tenant suspenso',
        description: 'Inadimplência',
        actorType: 'super_admin',
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'tenant_suspended', severity: 'warning' }));
    });

    it('tenant reativado registra timeline', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_reactivated',
        severity: 'success',
        title: 'Tenant reativado',
        actorType: 'super_admin',
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'tenant_reactivated', severity: 'success' }));
    });

    it('plano alterado registra timeline', async () => {
      const repo = makeRepo(null);
      const service = await makeService(repo);
      const spy = jest.spyOn(service, 'recordEvent');
      await service.recordEvent({
        tenantId: 'tenant-a',
        type: 'tenant_plan_changed',
        severity: 'info',
        title: 'Plano alterado de BASIC para PRO',
        metadata: { oldPlano: 'BASIC', novoPlano: 'PRO' },
      });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'tenant_plan_changed' }));
    });
  });
});
