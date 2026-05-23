import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Inject,
  Logger,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere, IsNull, Not, LessThan, And } from 'typeorm';
import { SupportTicket, TICKET_STATUSES, TICKET_PRIORITIES, TICKET_CATEGORIES } from './entities/support-ticket.entity';
import { SupportTicketComment } from './entities/support-ticket-comment.entity';
import { SupportTicketEvent } from './entities/support-ticket-event.entity';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { CreateSupportCommentDto } from './dto/create-support-comment.dto';
import { ListSupportTicketsQueryDto } from './dto/list-support-tickets-query.dto';
import { TenantTimelineService } from '../tenant-timeline/tenant-timeline.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import { EmailService } from '../../common/email/email.service';
import { SuperAdminNotificationService } from './super-admin-notification.service';
import { TenantNotificationService } from './tenant-notification.service';
import {
  calculateSla,
  evaluateFirstResponse,
  evaluateResolution,
  isSlaBreached,
  isSlaWarning,
} from './support-sla.policy';

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @InjectRepository(SupportTicket)
    private readonly ticketRepo: Repository<SupportTicket>,
    @InjectRepository(SupportTicketComment)
    private readonly commentRepo: Repository<SupportTicketComment>,
    @InjectRepository(SupportTicketEvent)
    private readonly eventRepo: Repository<SupportTicketEvent>,
    private readonly timeline: TenantTimelineService,
    private readonly auditService: AuditService,
    @Inject(forwardRef(() => IncidentsService))
    private readonly incidentsService: IncidentsService,
    private readonly emailService: EmailService,
    private readonly notificationService: SuperAdminNotificationService,
    private readonly tenantNotification: TenantNotificationService,
  ) {}

  async createTicket(
    dto: CreateSupportTicketDto,
    actor: { tenantId: string; funcionarioId: string; email: string; name: string; planCode?: string },
  ): Promise<SupportTicket> {
    const requestedPriority = dto.priority ?? 'medium';
    const sla = calculateSla(actor.planCode, dto.category, requestedPriority);

    const finalPriority =
      sla.priorityBoost && requestedPriority !== 'critical' && requestedPriority === 'medium'
        ? 'high'
        : requestedPriority;

    const ticket = this.ticketRepo.create({
      tenantId: actor.tenantId,
      createdByFuncionarioId: actor.funcionarioId,
      createdByEmail: actor.email,
      createdByName: actor.name,
      category: dto.category,
      priority: finalPriority,
      status: 'open',
      title: dto.title,
      description: dto.description ?? null,
      source: 'tenant',
      route: dto.route ?? null,
      url: dto.url ?? null,
      userAgent: dto.userAgent ?? null,
      browser: dto.browser ?? null,
      os: dto.os ?? null,
      frontendTraceId: dto.frontendTraceId ?? null,
      planCode: actor.planCode ?? null,
      slaPolicy: sla.slaPolicy,
      slaTier: sla.slaTier,
      firstResponseDueAt: sla.firstResponseDueAt,
      resolutionDueAt: sla.resolutionDueAt,
      slaStatus: 'waiting_first_response',
      slaBreachedAt: null,
      slaWarningSentAt: null,
      slaBreachSentAt: null,
    });
    const saved = await this.ticketRepo.save(ticket);

    if (finalPriority !== requestedPriority) {
      this.auditService.log({
        action: AuditAction.SUPPORT_TICKET_PRIORITY_BOOSTED,
        entityName: 'SupportTicket',
        entityId: saved.id,
        tenantId: actor.tenantId,
        funcionarioEmail: actor.email,
        oldData: { priority: requestedPriority },
        newData: { priority: finalPriority, reason: 'sla_priority_boost' },
        severity: 'info',
        source: 'support',
      });
    }

    this.auditService.log({
      action: AuditAction.SUPPORT_SLA_ASSIGNED,
      entityName: 'SupportTicket',
      entityId: saved.id,
      tenantId: actor.tenantId,
      funcionarioEmail: actor.email,
      newData: { slaTier: sla.slaTier, slaPolicy: sla.slaPolicy, firstResponseDueAt: sla.firstResponseDueAt, resolutionDueAt: sla.resolutionDueAt },
      severity: 'info',
      source: 'support',
    });

    if (saved.priority === 'critical') {
      this.incidentsService.autoCreateOrUpdate({
        title: `Ticket crítico: ${saved.title.substring(0, 120)}`,
        service: 'support',
        source: 'support_ticket',
        sourceId: saved.id,
        severity: 'high',
        tenantId: actor.tenantId,
        description: saved.description?.substring(0, 500) ?? undefined,
        metadata: { ticketId: saved.id, priority: saved.priority, category: saved.category },
      }).catch(() => {});

      this.notificationService.create({
        type: 'ticket_critical',
        severity: 'critical',
        title: `Ticket crítico aberto: ${saved.title.substring(0, 80)}`,
        message: `Plano: ${actor.planCode ?? 'FREE'} | Categoria: ${saved.category} | SLA: ${sla.slaPolicy}`,
        source: 'support',
        sourceId: saved.id,
        tenantId: actor.tenantId,
      }).catch(() => {});
    }

    if (sla.slaTier === 'enterprise') {
      this.notificationService.create({
        type: 'ticket_enterprise',
        severity: 'warning',
        title: `Ticket Enterprise aberto: ${saved.title.substring(0, 80)}`,
        message: `SLA: primeira resposta em 2h | ${saved.priority} priority`,
        source: 'support',
        sourceId: saved.id,
        tenantId: actor.tenantId,
      }).catch(() => {});
    }

    await this.addEvent(saved.id, 'ticket_created', {
      actorType: 'tenant',
      actorId: actor.funcionarioId,
      actorEmail: actor.email,
      message: `Ticket criado | SLA: ${sla.slaPolicy} | Tier: ${sla.slaTier}`,
    });
    await this.addEvent(saved.id, 'support_sla_assigned', {
      actorType: 'system',
      newValue: { slaTier: sla.slaTier, firstResponseDueAt: sla.firstResponseDueAt, resolutionDueAt: sla.resolutionDueAt },
      message: `SLA atribuído: ${sla.slaPolicy}`,
    });
    this.timeline.recordEvent({
      tenantId: actor.tenantId,
      type: 'support_ticket_created',
      severity: finalPriority === 'critical' ? 'error' : finalPriority === 'high' ? 'warning' : 'info',
      title: `Ticket criado: ${dto.title}`,
      description: dto.description ?? undefined,
      actorType: 'tenant',
      actorId: actor.funcionarioId,
      actorEmail: actor.email,
      source: 'support',
      sourceId: saved.id,
      metadata: { ticketId: saved.id, status: 'open', priority: finalPriority, category: dto.category, slaTier: sla.slaTier },
    });
    this.timeline.recordEvent({
      tenantId: actor.tenantId,
      type: 'support_sla_assigned',
      severity: 'info',
      title: `SLA atribuído: ${sla.slaPolicy}`,
      actorType: 'system',
      source: 'support',
      sourceId: saved.id,
      metadata: { slaTier: sla.slaTier, firstResponseDueAt: sla.firstResponseDueAt, resolutionDueAt: sla.resolutionDueAt },
    });
    return saved;
  }

  async listMyTickets(tenantId: string): Promise<SupportTicket[]> {
    return this.ticketRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async getTicketForTenant(id: string, tenantId: string): Promise<SupportTicket & { comments: SupportTicketComment[]; events: SupportTicketEvent[] }> {
    const ticket = await this.ticketRepo.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    if (ticket.tenantId !== tenantId) throw new ForbiddenException('Acesso negado');
    const [comments, events] = await Promise.all([
      this.commentRepo.find({ where: { ticketId: id, internal: false }, order: { createdAt: 'ASC' } }),
      this.eventRepo.find({ where: { ticketId: id }, order: { createdAt: 'ASC' } }),
    ]);
    return Object.assign(ticket, { comments, events });
  }

  async addCommentByTenant(
    ticketId: string,
    tenantId: string,
    dto: CreateSupportCommentDto,
    actor: { funcionarioId: string; email: string; name: string },
  ): Promise<SupportTicketComment> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    if (ticket.tenantId !== tenantId) throw new ForbiddenException('Acesso negado');
    if (ticket.status === 'closed' || ticket.status === 'cancelled') {
      throw new BadRequestException('Não é possível comentar em ticket fechado ou cancelado');
    }
    const comment = this.commentRepo.create({
      ticketId,
      authorType: 'tenant',
      authorId: actor.funcionarioId,
      authorEmail: actor.email,
      authorName: actor.name,
      message: dto.message,
      internal: false,
    });
    const saved = await this.commentRepo.save(comment);
    await this.addEvent(ticketId, 'comment_added', {
      actorType: 'tenant',
      actorId: actor.funcionarioId,
      actorEmail: actor.email,
      message: `Tenant adicionou comentário`,
    });
    this.timeline.recordEvent({
      tenantId: ticket.tenantId,
      type: 'support_ticket_commented',
      severity: 'info',
      title: `Tenant respondeu ao ticket`,
      actorType: 'tenant',
      actorId: actor.funcionarioId,
      actorEmail: actor.email,
      source: 'support',
      sourceId: ticketId,
      metadata: { ticketId, status: ticket.status },
    });
    if (ticket.status === 'waiting_customer') {
      await this.ticketRepo.update(ticketId, { status: 'in_progress' });
      await this.addEvent(ticketId, 'status_changed', {
        actorType: 'system',
        oldValue: { status: 'waiting_customer' },
        newValue: { status: 'in_progress' },
        message: 'Status atualizado automaticamente após resposta do tenant',
      });
    }
    return saved;
  }

  async listAllTickets(query: ListSupportTicketsQueryDto): Promise<{ data: SupportTicket[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.ticketRepo.createQueryBuilder('t')
      .orderBy('t.created_at', 'DESC')
      .skip(skip)
      .take(limit);

    if (query.tenantId) qb.andWhere('t.tenant_id = :tenantId', { tenantId: query.tenantId });
    if (query.status) qb.andWhere('t.status = :status', { status: query.status });
    if (query.priority) qb.andWhere('t.priority = :priority', { priority: query.priority });
    if (query.category) qb.andWhere('t.category = :category', { category: query.category });
    if (query.planCode) qb.andWhere('t.plan_code = :planCode', { planCode: query.planCode });
    if ((query as any).slaStatus) qb.andWhere('t.sla_status = :slaStatus', { slaStatus: (query as any).slaStatus });
    if ((query as any).slaTier) qb.andWhere('t.sla_tier = :slaTier', { slaTier: (query as any).slaTier });
    if ((query as any).slaOverdue === 'true' || (query as any).slaOverdue === true) {
      const now = new Date().toISOString();
      qb.andWhere(`(t.first_response_due_at < :now AND t.first_responded_at IS NULL) OR (t.resolution_due_at < :now AND t.status NOT IN ('resolved','closed','cancelled'))`, { now });
    }
    if ((query as any).slaWarning === 'true' || (query as any).slaWarning === true) {
      const nowPlus2h = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const now = new Date().toISOString();
      qb.andWhere(`((t.first_response_due_at BETWEEN :now AND :nowPlus2h AND t.first_responded_at IS NULL) OR (t.resolution_due_at BETWEEN :now AND :nowPlus2h AND t.status NOT IN ('resolved','closed','cancelled')))`, { now, nowPlus2h });
    }
    if (query.search) {
      qb.andWhere('(t.title ILIKE :search OR t.created_by_email ILIKE :search)', { search: `%${query.search}%` });
    }
    if (query.dateFrom) qb.andWhere('t.created_at >= :dateFrom', { dateFrom: new Date(query.dateFrom) });
    if (query.dateTo) qb.andWhere('t.created_at <= :dateTo', { dateTo: new Date(query.dateTo) });

    const [data, total] = await qb.getManyAndCount();
    return { data, total, page, limit };
  }

  async getTicketForSuperAdmin(id: string): Promise<SupportTicket & { comments: SupportTicketComment[]; events: SupportTicketEvent[] }> {
    const ticket = await this.ticketRepo.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    const [comments, events] = await Promise.all([
      this.commentRepo.find({ where: { ticketId: id }, order: { createdAt: 'ASC' } }),
      this.eventRepo.find({ where: { ticketId: id }, order: { createdAt: 'ASC' } }),
    ]);
    return Object.assign(ticket, { comments, events });
  }

  async updateTicketBySuperAdmin(
    id: string,
    dto: UpdateSupportTicketDto,
    actor: { adminId: string; email: string },
  ): Promise<SupportTicket> {
    const ticket = await this.ticketRepo.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');

    const updates: Partial<SupportTicket> = {};
    const events: Array<{ type: string; oldValue: any; newValue: any; message: string }> = [];

    if (dto.status && dto.status !== ticket.status) {
      events.push({ type: 'status_changed', oldValue: { status: ticket.status }, newValue: { status: dto.status }, message: `Status alterado para ${dto.status}` });
      updates.status = dto.status;
    }
    if (dto.priority && dto.priority !== ticket.priority) {
      events.push({ type: 'priority_changed', oldValue: { priority: ticket.priority }, newValue: { priority: dto.priority }, message: `Prioridade alterada para ${dto.priority}` });
      updates.priority = dto.priority;
    }
    if (dto.category && dto.category !== ticket.category) {
      updates.category = dto.category;
    }
    if (dto.assignedToSuperAdminId !== undefined) {
      events.push({ type: 'assigned', oldValue: { assignedTo: ticket.assignedToSuperAdminId }, newValue: { assignedTo: dto.assignedToSuperAdminId }, message: `Ticket atribuído` });
      updates.assignedToSuperAdminId = dto.assignedToSuperAdminId ?? null;
    }

    if (Object.keys(updates).length > 0) {
      await this.ticketRepo.update(id, updates);
    }
    for (const ev of events) {
      await this.addEvent(id, ev.type, { actorType: 'super_admin', actorId: actor.adminId, actorEmail: actor.email, oldValue: ev.oldValue, newValue: ev.newValue, message: ev.message });
    }
    return this.ticketRepo.findOne({ where: { id } }) as Promise<SupportTicket>;
  }

  async addCommentBySuperAdmin(
    ticketId: string,
    dto: CreateSupportCommentDto,
    actor: { adminId: string; email: string; name: string },
  ): Promise<SupportTicketComment> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    const comment = this.commentRepo.create({
      ticketId,
      authorType: 'super_admin',
      authorId: actor.adminId,
      authorEmail: actor.email,
      authorName: actor.name,
      message: dto.message,
      internal: dto.internal ?? false,
    });
    const saved = await this.commentRepo.save(comment);

    const now = new Date();
    const ticketUpdates: Partial<SupportTicket> = { lastStaffReplyAt: now };

    if (!dto.internal) {
      if (!ticket.firstRespondedAt && ticket.firstResponseDueAt) {
        ticketUpdates.firstRespondedAt = now;
        const slaResult = evaluateFirstResponse(now, ticket.firstResponseDueAt);
        ticketUpdates.slaStatus = slaResult;
        if (slaResult === 'first_response_breached' && !ticket.slaBreachedAt) {
          ticketUpdates.slaBreachedAt = now;
        }
        await this.ticketRepo.update(ticketId, { ...ticketUpdates, slaStatus: slaResult });

        const action = slaResult === 'first_response_met'
          ? AuditAction.SUPPORT_FIRST_RESPONSE_MET
          : AuditAction.SUPPORT_FIRST_RESPONSE_BREACHED;
        this.auditService.log({
          action,
          entityName: 'SupportTicket',
          entityId: ticketId,
          tenantId: ticket.tenantId,
          funcionarioEmail: actor.email,
          actorId: actor.adminId,
          newData: { firstRespondedAt: now, slaStatus: slaResult, firstResponseDueAt: ticket.firstResponseDueAt },
          severity: slaResult === 'first_response_breached' ? 'warning' : 'info',
          source: 'support',
        });

        this.timeline.recordEvent({
          tenantId: ticket.tenantId,
          type: slaResult === 'first_response_met' ? 'support_first_response_met' : 'support_first_response_breached',
          severity: slaResult === 'first_response_breached' ? 'warning' : 'success',
          title: slaResult === 'first_response_met' ? 'SLA: Primeira resposta cumprida' : 'SLA: Primeira resposta violada',
          actorType: 'super_admin',
          actorId: actor.adminId,
          actorEmail: actor.email,
          source: 'support',
          sourceId: ticketId,
          metadata: { ticketId, slaStatus: slaResult, firstRespondedAt: now },
        });

        if (slaResult === 'first_response_breached') {
          this.notificationService.create({
            type: 'sla_first_response_breached',
            severity: 'critical',
            title: `SLA violado: primeira resposta atrasada`,
            message: `Ticket: ${ticket.title.substring(0, 80)} | Tier: ${ticket.slaTier ?? 'standard'}`,
            source: 'support',
            sourceId: ticketId,
            tenantId: ticket.tenantId,
          }).catch(() => {});
        }

        await this.addEvent(ticketId, slaResult, {
          actorType: 'system',
          message: slaResult === 'first_response_met' ? 'Primeira resposta dentro do prazo SLA' : 'Primeira resposta FORA do prazo SLA',
          newValue: { firstRespondedAt: now, slaStatus: slaResult },
        });
      } else {
        await this.ticketRepo.update(ticketId, ticketUpdates);
      }

      this.tenantNotification.create({
        tenantId: ticket.tenantId,
        type: 'support_reply',
        severity: 'info',
        title: 'O suporte respondeu seu chamado',
        message: `O suporte respondeu ao seu chamado. Abra o ticket para ver a resposta.`,
        supportTicketId: ticketId,
        metadata: { ticketTitle: ticket.title.substring(0, 100) },
      }).catch(() => {});

      if (ticket.createdByEmail) {
        this.emailService.sendSupportReplyEmail({
          to: ticket.createdByEmail,
          recipientName: ticket.createdByName ?? undefined,
          ticketTitle: ticket.title,
          eventType: 'reply',
        }).catch(() => {});
      }
    } else {
      await this.ticketRepo.update(ticketId, ticketUpdates);
    }

    await this.addEvent(ticketId, 'comment_added', {
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      message: dto.internal ? 'Super Admin adicionou nota interna' : 'Super Admin respondeu ao ticket',
    });
    if (dto.internal) {
      this.auditService.log({
        action: AuditAction.SUPPORT_TICKET_INTERNAL_COMMENT,
        entityName: 'SupportTicket',
        entityId: ticketId,
        tenantId: ticket.tenantId,
        funcionarioEmail: actor.email,
        actorId: actor.adminId,
        severity: 'info',
        source: 'support',
      });
    }
    return saved;
  }

  async assignTicket(ticketId: string, superAdminId: string, actor: { adminId: string; email: string }): Promise<SupportTicket> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    await this.ticketRepo.update(ticketId, { assignedToSuperAdminId: superAdminId });
    await this.addEvent(ticketId, 'assigned', {
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      newValue: { assignedTo: superAdminId },
      message: `Ticket atribuído ao Super Admin ${superAdminId}`,
    });
    return this.ticketRepo.findOne({ where: { id: ticketId } }) as Promise<SupportTicket>;
  }

  async resolveTicket(ticketId: string, reason: string, actor: { adminId: string; email: string }): Promise<SupportTicket> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    const now = new Date();

    const resolutionUpdates: Partial<SupportTicket> = { status: 'resolved', resolvedAt: now };

    if (ticket.resolutionDueAt) {
      const slaResult = evaluateResolution(now, ticket.resolutionDueAt);
      resolutionUpdates.slaStatus = slaResult;
      if (slaResult === 'resolution_breached' && !ticket.slaBreachedAt) {
        resolutionUpdates.slaBreachedAt = now;
      }
      const resAction = slaResult === 'resolution_met'
        ? AuditAction.SUPPORT_RESOLUTION_MET
        : AuditAction.SUPPORT_RESOLUTION_BREACHED;
      this.auditService.log({
        action: resAction,
        entityName: 'SupportTicket',
        entityId: ticketId,
        tenantId: ticket.tenantId,
        funcionarioEmail: actor.email,
        actorId: actor.adminId,
        newData: { resolvedAt: now, slaStatus: slaResult, resolutionDueAt: ticket.resolutionDueAt },
        severity: slaResult === 'resolution_breached' ? 'warning' : 'info',
        source: 'support',
      });
      this.timeline.recordEvent({
        tenantId: ticket.tenantId,
        type: slaResult === 'resolution_met' ? 'support_resolution_met' : 'support_resolution_breached',
        severity: slaResult === 'resolution_breached' ? 'warning' : 'success',
        title: slaResult === 'resolution_met' ? 'SLA: Resolução dentro do prazo' : 'SLA: Resolução fora do prazo',
        actorType: 'super_admin',
        actorId: actor.adminId,
        actorEmail: actor.email,
        source: 'support',
        sourceId: ticketId,
        metadata: { ticketId, slaStatus: slaResult, resolvedAt: now },
      });
      await this.addEvent(ticketId, slaResult, {
        actorType: 'system',
        message: slaResult === 'resolution_met' ? 'Resolução dentro do prazo SLA' : 'Resolução FORA do prazo SLA',
        newValue: { resolvedAt: now, slaStatus: slaResult },
      });
    }

    await this.ticketRepo.update(ticketId, resolutionUpdates);

    this.tenantNotification.create({
      tenantId: ticket.tenantId,
      type: 'support_resolved',
      severity: 'success',
      title: 'Chamado resolvido',
      message: `Seu chamado foi marcado como resolvido pelo suporte.`,
      supportTicketId: ticketId,
      metadata: { ticketTitle: ticket.title.substring(0, 100) },
    }).catch(() => {});

    if (ticket.createdByEmail) {
      this.emailService.sendSupportReplyEmail({
        to: ticket.createdByEmail,
        recipientName: ticket.createdByName ?? undefined,
        ticketTitle: ticket.title,
        eventType: 'resolved',
      }).catch(() => {});
    }

    await this.addEvent(ticketId, 'status_changed', {
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      oldValue: { status: ticket.status },
      newValue: { status: 'resolved' },
      message: reason || 'Ticket resolvido',
    });
    this.timeline.recordEvent({
      tenantId: ticket.tenantId,
      type: 'support_ticket_resolved',
      severity: 'success',
      title: `Ticket resolvido`,
      description: reason || undefined,
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      source: 'support',
      sourceId: ticketId,
      metadata: { ticketId, status: 'resolved' },
    });
    this.auditService.log({
      action: AuditAction.SUPPORT_TICKET_STATUS_CHANGED,
      entityName: 'SupportTicket',
      entityId: ticketId,
      tenantId: ticket.tenantId,
      funcionarioEmail: actor.email,
      actorId: actor.adminId,
      oldData: { status: ticket.status },
      newData: { status: 'resolved', slaStatus: resolutionUpdates.slaStatus },
      reason: reason || undefined,
      severity: 'info',
      source: 'support',
    });
    return this.ticketRepo.findOne({ where: { id: ticketId } }) as Promise<SupportTicket>;
  }

  async closeTicket(ticketId: string, reason: string, actor: { adminId: string; email: string }): Promise<SupportTicket> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado');
    const now = new Date();
    await this.ticketRepo.update(ticketId, { status: 'closed', closedAt: now });

    this.tenantNotification.create({
      tenantId: ticket.tenantId,
      type: 'support_closed',
      severity: 'info',
      title: 'Chamado encerrado',
      message: `Seu chamado foi encerrado. Você ainda pode consultar o histórico.`,
      supportTicketId: ticketId,
      metadata: { ticketTitle: ticket.title.substring(0, 100) },
    }).catch(() => {});

    if (ticket.createdByEmail) {
      this.emailService.sendSupportReplyEmail({
        to: ticket.createdByEmail,
        recipientName: ticket.createdByName ?? undefined,
        ticketTitle: ticket.title,
        eventType: 'closed',
      }).catch(() => {});
    }

    await this.addEvent(ticketId, 'status_changed', {
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      oldValue: { status: ticket.status },
      newValue: { status: 'closed' },
      message: reason || 'Ticket fechado',
    });
    this.timeline.recordEvent({
      tenantId: ticket.tenantId,
      type: 'support_ticket_closed',
      severity: 'info',
      title: `Ticket fechado`,
      description: reason || undefined,
      actorType: 'super_admin',
      actorId: actor.adminId,
      actorEmail: actor.email,
      source: 'support',
      sourceId: ticketId,
      metadata: { ticketId, status: 'closed' },
    });
    this.auditService.log({
      action: AuditAction.SUPPORT_TICKET_STATUS_CHANGED,
      entityName: 'SupportTicket',
      entityId: ticketId,
      tenantId: ticket.tenantId,
      funcionarioEmail: actor.email,
      actorId: actor.adminId,
      oldData: { status: ticket.status },
      newData: { status: 'closed' },
      reason: reason || undefined,
      severity: 'info',
      source: 'support',
    });
    return this.ticketRepo.findOne({ where: { id: ticketId } }) as Promise<SupportTicket>;
  }

  // ─── SLA Job: scan tickets for breaches/warnings ──────────────────────────

  async scanSlaTickets(): Promise<void> {
    const now = new Date();
    const openStatuses = ['open', 'triage', 'in_progress', 'waiting_customer', 'waiting_internal'];

    const tickets = await this.ticketRepo
      .createQueryBuilder('t')
      .where('t.status IN (:...statuses)', { statuses: openStatuses })
      .andWhere('t.sla_status NOT IN (:...done)', { done: ['cancelled', 'resolution_met', 'resolution_breached', 'not_started'] })
      .andWhere('(t.first_response_due_at IS NOT NULL OR t.resolution_due_at IS NOT NULL)')
      .getMany();

    for (const ticket of tickets) {
      await this.processSlaTicket(ticket, now);
    }
  }

  private async processSlaTicket(ticket: SupportTicket, now: Date): Promise<void> {
    try {
      const updates: Partial<SupportTicket> = {};
      let statusChanged = false;

      // First response overdue
      if (!ticket.firstRespondedAt && ticket.firstResponseDueAt && now > ticket.firstResponseDueAt) {
        if (ticket.slaStatus !== 'first_response_breached') {
          updates.slaStatus = 'first_response_breached';
          if (!ticket.slaBreachedAt) updates.slaBreachedAt = now;
          statusChanged = true;

          if (!ticket.slaBreachSentAt) {
            updates.slaBreachSentAt = now;
            await this.notificationService.create({
              type: 'sla_breached',
              severity: 'critical',
              title: `SLA violado: primeira resposta (${ticket.slaTier ?? 'standard'})`,
              message: `Ticket: ${ticket.title.substring(0, 80)} | Venceu: ${ticket.firstResponseDueAt.toISOString()}`,
              source: 'support',
              sourceId: ticket.id,
              tenantId: ticket.tenantId,
            });
            if (ticket.slaTier === 'enterprise' || ticket.priority === 'critical') {
              this.incidentsService.autoCreateOrUpdate({
                title: `SLA violado: ticket ${ticket.slaTier} sem resposta`,
                service: 'support',
                source: 'support_sla',
                sourceId: ticket.id,
                severity: ticket.priority === 'critical' ? 'critical' : 'high',
                tenantId: ticket.tenantId,
                metadata: { ticketId: ticket.id, slaStatus: 'first_response_breached', tier: ticket.slaTier },
              }).catch(() => {});
            }
            this.timeline.recordEvent({
              tenantId: ticket.tenantId,
              type: 'support_first_response_breached',
              severity: 'error',
              title: 'SLA: Primeira resposta violada',
              actorType: 'system',
              source: 'support',
              sourceId: ticket.id,
              metadata: { ticketId: ticket.id, firstResponseDueAt: ticket.firstResponseDueAt },
            });
            this.auditService.log({
              action: AuditAction.SUPPORT_FIRST_RESPONSE_BREACHED,
              entityName: 'SupportTicket',
              entityId: ticket.id,
              tenantId: ticket.tenantId,
              severity: 'warning',
              source: 'support',
            });
          }
        }
      } else if (!ticket.firstRespondedAt && ticket.firstResponseDueAt && isSlaWarning(ticket.firstResponseDueAt)) {
        if (!ticket.slaWarningSentAt) {
          updates.slaWarningSentAt = now;
          await this.notificationService.create({
            type: 'sla_warning',
            severity: 'warning',
            title: `SLA próximo de vencer: primeira resposta`,
            message: `Ticket: ${ticket.title.substring(0, 80)} | Vence: ${ticket.firstResponseDueAt.toISOString()}`,
            source: 'support',
            sourceId: ticket.id,
            tenantId: ticket.tenantId,
          });
        }
      }

      // Resolution overdue
      if (
        ticket.resolutionDueAt &&
        now > ticket.resolutionDueAt &&
        !['resolved', 'closed', 'cancelled'].includes(ticket.status)
      ) {
        if (ticket.slaStatus !== 'resolution_breached') {
          updates.slaStatus = 'resolution_breached';
          if (!ticket.slaBreachedAt) updates.slaBreachedAt = now;
          statusChanged = true;

          if (!ticket.slaBreachSentAt) {
            updates.slaBreachSentAt = now;
            await this.notificationService.create({
              type: 'sla_resolution_breached',
              severity: 'critical',
              title: `SLA violado: prazo de resolução (${ticket.slaTier ?? 'standard'})`,
              message: `Ticket: ${ticket.title.substring(0, 80)} | Venceu: ${ticket.resolutionDueAt.toISOString()}`,
              source: 'support',
              sourceId: ticket.id,
              tenantId: ticket.tenantId,
            });
            if (ticket.slaTier === 'enterprise' || (ticket.priority === 'critical' || ticket.priority === 'high')) {
              this.incidentsService.autoCreateOrUpdate({
                title: `SLA de resolução violado: ${ticket.slaTier} ticket`,
                service: 'support',
                source: 'support_sla',
                sourceId: ticket.id,
                severity: ticket.priority === 'critical' ? 'critical' : 'high',
                tenantId: ticket.tenantId,
                metadata: { ticketId: ticket.id, slaStatus: 'resolution_breached', tier: ticket.slaTier },
              }).catch(() => {});
            }
            this.timeline.recordEvent({
              tenantId: ticket.tenantId,
              type: 'support_resolution_breached',
              severity: 'error',
              title: 'SLA: Resolução violada',
              actorType: 'system',
              source: 'support',
              sourceId: ticket.id,
              metadata: { ticketId: ticket.id, resolutionDueAt: ticket.resolutionDueAt },
            });
          }
        }
      } else if (
        ticket.resolutionDueAt &&
        !['resolved', 'closed', 'cancelled'].includes(ticket.status) &&
        isSlaWarning(ticket.resolutionDueAt, 4)
      ) {
        if (!ticket.slaWarningSentAt) {
          updates.slaWarningSentAt = now;
          await this.notificationService.create({
            type: 'sla_warning',
            severity: 'warning',
            title: `SLA de resolução próximo de vencer`,
            message: `Ticket: ${ticket.title.substring(0, 80)} | Vence: ${ticket.resolutionDueAt.toISOString()}`,
            source: 'support',
            sourceId: ticket.id,
            tenantId: ticket.tenantId,
          });
        }
      }

      if (Object.keys(updates).length > 0) {
        await this.ticketRepo.update(ticket.id, updates);
      }
    } catch (err: any) {
      this.logger.warn(`processSlaTicket failed for ${ticket.id}: ${err.message}`);
    }
  }

  private async addEvent(
    ticketId: string,
    type: string,
    data: { actorType?: string; actorId?: string; actorEmail?: string; oldValue?: any; newValue?: any; message?: string; metadata?: any },
  ): Promise<void> {
    try {
      const event = this.eventRepo.create({
        ticketId,
        type,
        actorType: data.actorType ?? null,
        actorId: data.actorId ?? null,
        actorEmail: data.actorEmail ?? null,
        oldValue: data.oldValue ?? null,
        newValue: data.newValue ?? null,
        message: data.message ?? null,
        metadata: data.metadata ?? null,
      });
      await this.eventRepo.save(event);
    } catch {
      // Events são best-effort, não bloqueiam operação principal
    }
  }
}
