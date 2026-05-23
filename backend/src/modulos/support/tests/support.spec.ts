import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { SupportService } from '../support.service';
import { SupportTicket } from '../entities/support-ticket.entity';
import { SupportTicketComment } from '../entities/support-ticket-comment.entity';
import { SupportTicketEvent } from '../entities/support-ticket-event.entity';
import { TenantTimelineService } from '../../tenant-timeline/tenant-timeline.service';
import { AuditService } from '../../audit/audit.service';
import { IncidentsService } from '../../incidents/incidents.service';
import { EmailService } from '../../../common/email/email.service';
import { SuperAdminNotificationService } from '../super-admin-notification.service';
import { SuperAdminNotification } from '../entities/super-admin-notification.entity';
import { TenantNotificationService } from '../tenant-notification.service';
import { TenantSupportNotification } from '../entities/tenant-support-notification.entity';

const mockTimeline = { recordEvent: jest.fn().mockResolvedValue(undefined) };
const mockAudit = { log: jest.fn().mockResolvedValue(null) };
const mockIncidents = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
const mockEmail = { send: jest.fn().mockResolvedValue({ status: 'SKIPPED' }), sendSupportReplyEmail: jest.fn().mockResolvedValue({ status: 'SKIPPED' }) };
const mockNotifications = { create: jest.fn().mockResolvedValue(null) };
const mockTenantNotification = { create: jest.fn().mockResolvedValue(null) };

const makeTicket = (overrides: Partial<SupportTicket> = {}): SupportTicket =>
  Object.assign(new SupportTicket(), {
    id: 'ticket-1',
    tenantId: 'tenant-a',
    createdByFuncionarioId: 'func-1',
    createdByEmail: 'admin@bar.com',
    createdByName: 'Admin Bar',
    category: 'login',
    priority: 'medium',
    status: 'open',
    title: 'Não consigo entrar no sistema',
    description: null,
    source: 'tenant',
    planCode: 'FREE',
    resolvedAt: null,
    closedAt: null,
    slaPolicy: 'Suporte Padrão (72h)',
    slaTier: 'standard',
    firstResponseDueAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
    resolutionDueAt: new Date(Date.now() + 120 * 60 * 60 * 1000),
    firstRespondedAt: null,
    slaStatus: 'waiting_first_response',
    slaBreachedAt: null,
    slaWarningSentAt: null,
    slaBreachSentAt: null,
    lastCustomerReplyAt: null,
    lastStaffReplyAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  } as any);

const makeComment = (overrides: Partial<SupportTicketComment> = {}): SupportTicketComment =>
  Object.assign(new SupportTicketComment(), {
    id: 'comment-1',
    ticketId: 'ticket-1',
    authorType: 'tenant',
    authorId: 'func-1',
    authorEmail: 'admin@bar.com',
    message: 'Aguardando retorno',
    internal: false,
    createdAt: new Date(),
    ...overrides,
  } as any);

const makeRepos = (ticketData?: Partial<SupportTicket>) => {
  const ticket = makeTicket(ticketData);
  const ticketRepo = {
    create: jest.fn().mockImplementation((d) => Object.assign(new SupportTicket(), d)),
    save: jest.fn().mockResolvedValue(ticket),
    findOne: jest.fn().mockResolvedValue(ticket),
    find: jest.fn().mockResolvedValue([ticket]),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: jest.fn().mockReturnValue({
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[ticket], 1]),
    }),
  };
  const commentRepo = {
    create: jest.fn().mockImplementation((d) => Object.assign(new SupportTicketComment(), d)),
    save: jest.fn().mockResolvedValue(makeComment()),
    find: jest.fn().mockResolvedValue([makeComment()]),
  };
  const eventRepo = {
    create: jest.fn().mockImplementation((d) => Object.assign(new SupportTicketEvent(), d)),
    save: jest.fn().mockResolvedValue({}),
    find: jest.fn().mockResolvedValue([]),
  };
  return { ticketRepo, commentRepo, eventRepo };
};

const makeNotifRepo = () => ({
  create: jest.fn().mockImplementation((d) => Object.assign(new SuperAdminNotification(), d)),
  save: jest.fn().mockResolvedValue({}),
  find: jest.fn().mockResolvedValue([]),
  findAndCount: jest.fn().mockResolvedValue([[], 0]),
  count: jest.fn().mockResolvedValue(0),
  update: jest.fn().mockResolvedValue({ affected: 1 }),
  createQueryBuilder: jest.fn().mockReturnValue({
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({}),
  }),
});

const makeService = async (repos: ReturnType<typeof makeRepos>) => {
  const notifRepo = makeNotifRepo();
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      SupportService,
      { provide: getRepositoryToken(SupportTicket), useValue: repos.ticketRepo },
      { provide: getRepositoryToken(SupportTicketComment), useValue: repos.commentRepo },
      { provide: getRepositoryToken(SupportTicketEvent), useValue: repos.eventRepo },
      { provide: getRepositoryToken(SuperAdminNotification), useValue: notifRepo },
      { provide: getRepositoryToken(TenantSupportNotification), useValue: { create: jest.fn(), save: jest.fn(), findAndCount: jest.fn(), count: jest.fn(), update: jest.fn(), createQueryBuilder: jest.fn() } },
      { provide: TenantTimelineService, useValue: mockTimeline },
      { provide: AuditService, useValue: mockAudit },
      { provide: IncidentsService, useValue: mockIncidents },
      { provide: EmailService, useValue: mockEmail },
      SuperAdminNotificationService,
      { provide: TenantNotificationService, useValue: mockTenantNotification },
    ],
  }).compile();
  return module.get<SupportService>(SupportService);
};

const actor = { tenantId: 'tenant-a', funcionarioId: 'func-1', email: 'admin@bar.com', name: 'Admin Bar', planCode: 'FREE' };
const superAdmin = { adminId: 'sa-1', email: 'super@system.com', name: 'Super Admin' };

// ─────────────────────────────────────────────────────────────────────────────
describe('SupportService — Tenant', () => {
  describe('createTicket', () => {
    it('cria ticket com tenantId do actor (não do body)', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      const result = await service.createTicket(
        { title: 'Problema no login', category: 'login' },
        actor,
      );
      expect(repos.ticketRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-a', createdByFuncionarioId: 'func-1' }),
      );
      expect(result).toBeDefined();
    });

    it('não permite tenantId arbitrário — usa tenantId do actor', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      const actorCopy = { ...actor, tenantId: 'tenant-a' };
      await service.createTicket({ title: 'Outro erro qualquer', category: 'pedidos' }, actorCopy);
      const call = repos.ticketRepo.create.mock.calls[0][0];
      expect(call.tenantId).toBe('tenant-a');
    });

    it('registra evento ticket_created após criação', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.createTicket({ title: 'Teste evento', category: 'outro' }, actor);
      expect(repos.eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ticket_created' }),
      );
    });
  });

  describe('listMyTickets', () => {
    it('lista apenas tickets do próprio tenant', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.listMyTickets('tenant-a');
      expect(repos.ticketRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 'tenant-a' } }),
      );
    });
  });

  describe('getTicketForTenant', () => {
    it('retorna ticket quando pertence ao tenant', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      const result = await service.getTicketForTenant('ticket-1', 'tenant-a');
      expect(result.id).toBe('ticket-1');
    });

    it('lança ForbiddenException se ticket pertence a outro tenant', async () => {
      const repos = makeRepos({ tenantId: 'tenant-b' });
      const service = await makeService(repos);
      await expect(service.getTicketForTenant('ticket-1', 'tenant-a')).rejects.toThrow(ForbiddenException);
    });

    it('lança NotFoundException se ticket não existe', async () => {
      const repos = makeRepos();
      repos.ticketRepo.findOne.mockResolvedValue(null);
      const service = await makeService(repos);
      await expect(service.getTicketForTenant('inexistente', 'tenant-a')).rejects.toThrow(NotFoundException);
    });

    it('exclui comentários internos da visão do tenant', async () => {
      const repos = makeRepos();
      repos.commentRepo.find.mockResolvedValue([makeComment({ internal: false })]);
      const service = await makeService(repos);
      await service.getTicketForTenant('ticket-1', 'tenant-a');
      expect(repos.commentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ internal: false }) }),
      );
    });
  });

  describe('addCommentByTenant', () => {
    it('não permite comentar em ticket fechado', async () => {
      const repos = makeRepos({ status: 'closed' });
      const service = await makeService(repos);
      await expect(
        service.addCommentByTenant('ticket-1', 'tenant-a', { message: 'Olá' }, { funcionarioId: 'f1', email: 'e@e.com', name: 'N' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('não permite comentar em ticket de outro tenant', async () => {
      const repos = makeRepos({ tenantId: 'tenant-b' });
      const service = await makeService(repos);
      await expect(
        service.addCommentByTenant('ticket-1', 'tenant-a', { message: 'Olá tenho dúvida' }, { funcionarioId: 'f1', email: 'e@e.com', name: 'N' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('SupportService — Super Admin', () => {
  describe('listAllTickets', () => {
    it('super admin lista todos os tickets (sem filtro de tenantId)', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      const result = await service.listAllTickets({});
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    it('super admin filtra por status', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.listAllTickets({ status: 'open' });
      const qb = repos.ticketRepo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('status'),
        expect.objectContaining({ status: 'open' }),
      );
    });

    it('super admin filtra por priority', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.listAllTickets({ priority: 'high' });
      const qb = repos.ticketRepo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('priority'),
        expect.objectContaining({ priority: 'high' }),
      );
    });

    it('super admin filtra por category', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.listAllTickets({ category: 'login' });
      const qb = repos.ticketRepo.createQueryBuilder();
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('category'),
        expect.objectContaining({ category: 'login' }),
      );
    });
  });

  describe('updateTicketBySuperAdmin', () => {
    it('altera status e registra evento status_changed', async () => {
      const repos = makeRepos({ status: 'open' });
      const service = await makeService(repos);
      await service.updateTicketBySuperAdmin('ticket-1', { status: 'in_progress' }, superAdmin);
      expect(repos.ticketRepo.update).toHaveBeenCalledWith('ticket-1', expect.objectContaining({ status: 'in_progress' }));
      expect(repos.eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'status_changed' }),
      );
    });
  });

  describe('addCommentBySuperAdmin', () => {
    it('super admin pode adicionar comentário interno', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.addCommentBySuperAdmin('ticket-1', { message: 'Nota interna para equipe', internal: true }, superAdmin);
      expect(repos.commentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ internal: true, authorType: 'super_admin' }),
      );
    });

    it('comentário interno não usa authorType tenant', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.addCommentBySuperAdmin('ticket-1', { message: 'Nota confidencial da equipe', internal: true }, superAdmin);
      const call = repos.commentRepo.create.mock.calls[0][0];
      expect(call.authorType).toBe('super_admin');
      expect(call.internal).toBe(true);
    });
  });

  describe('resolveTicket', () => {
    it('preenche resolvedAt ao resolver', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.resolveTicket('ticket-1', 'Problema solucionado', superAdmin);
      expect(repos.ticketRepo.update).toHaveBeenCalledWith('ticket-1', expect.objectContaining({ resolvedAt: expect.any(Date) }));
    });
  });

  describe('closeTicket', () => {
    it('preenche closedAt ao fechar', async () => {
      const repos = makeRepos();
      const service = await makeService(repos);
      await service.closeTicket('ticket-1', 'Encerrado sem resposta', superAdmin);
      expect(repos.ticketRepo.update).toHaveBeenCalledWith('ticket-1', expect.objectContaining({ closedAt: expect.any(Date) }));
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('SupportService — SLA integração', () => {
  it('createTicket FREE atribui slaTier standard', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    await service.createTicket({ title: 'Problema no sistema', category: 'outro' }, { ...actor, planCode: 'FREE' });
    const created = repos.ticketRepo.create.mock.calls[0][0];
    expect(created.slaTier).toBe('standard');
    expect(created.slaStatus).toBe('waiting_first_response');
    expect(created.firstResponseDueAt).toBeInstanceOf(Date);
  });

  it('createTicket BASIC atribui slaTier standard com 24h', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    const before = Date.now();
    await service.createTicket({ title: 'Problema pedidos', category: 'pedidos' }, { ...actor, planCode: 'BASIC' });
    const created = repos.ticketRepo.create.mock.calls[0][0];
    expect(created.slaTier).toBe('standard');
    const expectedDue = new Date(before + 24 * 60 * 60 * 1000);
    expect(Math.abs(created.firstResponseDueAt.getTime() - expectedDue.getTime())).toBeLessThan(5000);
  });

  it('createTicket PRO atribui slaTier priority', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    await service.createTicket({ title: 'Erro no caixa', category: 'caixa' }, { ...actor, planCode: 'PRO' });
    const created = repos.ticketRepo.create.mock.calls[0][0];
    expect(created.slaTier).toBe('priority');
  });

  it('createTicket ENTERPRISE atribui slaTier enterprise', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    await service.createTicket({ title: 'Sistema down', category: 'websocket' }, { ...actor, planCode: 'ENTERPRISE' });
    const created = repos.ticketRepo.create.mock.calls[0][0];
    expect(created.slaTier).toBe('enterprise');
    const expectedFirst = new Date(Date.now() + 2 * 60 * 60 * 1000);
    expect(Math.abs(created.firstResponseDueAt.getTime() - expectedFirst.getTime())).toBeLessThan(5000);
  });

  it('comentário interno NÃO preenche firstRespondedAt', async () => {
    const ticket = makeTicket({ firstRespondedAt: null, firstResponseDueAt: new Date(Date.now() + 10 * 60 * 60 * 1000) });
    const repos = makeRepos();
    repos.ticketRepo.findOne.mockResolvedValue(ticket);
    const service = await makeService(repos);
    await service.addCommentBySuperAdmin('ticket-1', { message: 'Nota interna', internal: true }, superAdmin);
    const updateCall = repos.ticketRepo.update.mock.calls.find(c =>
      c[1] && c[1].firstRespondedAt !== undefined
    );
    expect(updateCall).toBeUndefined();
  });

  it('comentário público preenche firstRespondedAt (SLA met)', async () => {
    const dueAt = new Date(Date.now() + 10 * 60 * 60 * 1000);
    const ticket = makeTicket({ firstRespondedAt: null, firstResponseDueAt: dueAt });
    const repos = makeRepos();
    repos.ticketRepo.findOne.mockResolvedValue(ticket);
    const service = await makeService(repos);
    await service.addCommentBySuperAdmin('ticket-1', { message: 'Olá! Estamos verificando.', internal: false }, superAdmin);
    expect(repos.ticketRepo.update).toHaveBeenCalledWith(
      'ticket-1',
      expect.objectContaining({ firstRespondedAt: expect.any(Date), slaStatus: 'first_response_met' }),
    );
  });

  it('comentário público após prazo marca first_response_breached', async () => {
    const dueAt = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const ticket = makeTicket({ firstRespondedAt: null, firstResponseDueAt: dueAt });
    const repos = makeRepos();
    repos.ticketRepo.findOne.mockResolvedValue(ticket);
    const service = await makeService(repos);
    await service.addCommentBySuperAdmin('ticket-1', { message: 'Resposta tardia', internal: false }, superAdmin);
    expect(repos.ticketRepo.update).toHaveBeenCalledWith(
      'ticket-1',
      expect.objectContaining({ slaStatus: 'first_response_breached' }),
    );
  });

  it('resolveTicket dentro do prazo → resolution_met', async () => {
    const ticket = makeTicket({ resolutionDueAt: new Date(Date.now() + 10 * 60 * 60 * 1000) });
    const repos = makeRepos();
    repos.ticketRepo.findOne
      .mockResolvedValueOnce(ticket)
      .mockResolvedValueOnce({ ...ticket, status: 'resolved', slaStatus: 'resolution_met' });
    const service = await makeService(repos);
    await service.resolveTicket('ticket-1', 'OK', superAdmin);
    expect(repos.ticketRepo.update).toHaveBeenCalledWith(
      'ticket-1',
      expect.objectContaining({ slaStatus: 'resolution_met' }),
    );
  });

  it('resolveTicket fora do prazo → resolution_breached', async () => {
    const ticket = makeTicket({ resolutionDueAt: new Date(Date.now() - 5 * 60 * 60 * 1000) });
    const repos = makeRepos();
    repos.ticketRepo.findOne
      .mockResolvedValueOnce(ticket)
      .mockResolvedValueOnce({ ...ticket, status: 'resolved', slaStatus: 'resolution_breached' });
    const service = await makeService(repos);
    await service.resolveTicket('ticket-1', 'Late', superAdmin);
    expect(repos.ticketRepo.update).toHaveBeenCalledWith(
      'ticket-1',
      expect.objectContaining({ slaStatus: 'resolution_breached' }),
    );
  });

  it('email é tentado quando Super Admin responde publicamente', async () => {
    const ticket = makeTicket({ firstRespondedAt: new Date(), firstResponseDueAt: new Date(Date.now() + 10 * 60 * 60 * 1000) });
    const repos = makeRepos();
    repos.ticketRepo.findOne.mockResolvedValue(ticket);
    const service = await makeService(repos);
    await service.addCommentBySuperAdmin('ticket-1', { message: 'Resposta ao tenant', internal: false }, superAdmin);
    expect(mockEmail.sendSupportReplyEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'admin@bar.com', eventType: 'reply' }),
    );
  });

  it('email NÃO é enviado para comentário interno', async () => {
    mockEmail.sendSupportReplyEmail.mockClear();
    const ticket = makeTicket();
    const repos = makeRepos();
    repos.ticketRepo.findOne.mockResolvedValue(ticket);
    const service = await makeService(repos);
    await service.addCommentBySuperAdmin('ticket-1', { message: 'Nota interna', internal: true }, superAdmin);
    expect(mockEmail.sendSupportReplyEmail).not.toHaveBeenCalled();
  });

  it('tenant vê apenas seus próprios tickets (listMyTickets)', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    await service.listMyTickets('tenant-a');
    expect(repos.ticketRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 'tenant-a' } }),
    );
  });

  it('super admin filtra tickets por slaStatus (via query builder)', async () => {
    const repos = makeRepos();
    const service = await makeService(repos);
    await service.listAllTickets({ slaStatus: 'first_response_breached' } as any);
    const qb = repos.ticketRepo.createQueryBuilder();
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('sla_status'),
      expect.objectContaining({ slaStatus: 'first_response_breached' }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('DTO validation logic', () => {
  it('TICKET_STATUSES inclui todos os status esperados', () => {
    const { TICKET_STATUSES } = require('../entities/support-ticket.entity');
    expect(TICKET_STATUSES).toContain('open');
    expect(TICKET_STATUSES).toContain('resolved');
    expect(TICKET_STATUSES).toContain('closed');
    expect(TICKET_STATUSES).toContain('in_progress');
  });

  it('TICKET_PRIORITIES inclui critical', () => {
    const { TICKET_PRIORITIES } = require('../entities/support-ticket.entity');
    expect(TICKET_PRIORITIES).toContain('critical');
    expect(TICKET_PRIORITIES).toContain('low');
  });

  it('TICKET_CATEGORIES inclui todas as categorias', () => {
    const { TICKET_CATEGORIES } = require('../entities/support-ticket.entity');
    expect(TICKET_CATEGORIES).toContain('login');
    expect(TICKET_CATEGORIES).toContain('outro');
    expect(TICKET_CATEGORIES).toContain('erro_tela');
  });
});
