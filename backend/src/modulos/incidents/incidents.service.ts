import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In } from 'typeorm';
import {
  Incident,
  IncidentStatus,
  ImpactScope,
} from './entities/incident.entity';
import { IncidentEvent } from './entities/incident-event.entity';
import { IncidentAffectedTenant } from './entities/incident-affected-tenant.entity';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { CreateIncidentEventDto } from './dto/create-incident-event.dto';
import { ListIncidentsQueryDto } from './dto/list-incidents-query.dto';
import { PublishIncidentDto } from './dto/publish-incident.dto';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { TenantTimelineService } from '../tenant-timeline/tenant-timeline.service';
import { sanitizeAuditData } from '../audit/helpers/sanitize-audit-data.helper';
import { RunbooksService } from '../runbooks/runbooks.service';
import { ClientErrorReport } from '../client-errors/entities/client-error-report.entity';
import { Tenant } from '../../common/tenant/entities/tenant.entity';

const AUTO_DEDUP_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
const ACTIVE_INCIDENT_STATUSES: IncidentStatus[] = [
  'open',
  'investigating',
  'identified',
  'monitoring',
];

@Injectable()
export class IncidentsService {
  private readonly logger = new Logger(IncidentsService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidentRepo: Repository<Incident>,
    @InjectRepository(IncidentEvent)
    private readonly eventRepo: Repository<IncidentEvent>,
    @InjectRepository(IncidentAffectedTenant)
    private readonly affectedRepo: Repository<IncidentAffectedTenant>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly timeline: TenantTimelineService,
    private readonly runbooksService: RunbooksService,
    @Optional()
    @InjectRepository(ClientErrorReport)
    private readonly clientErrorRepo: Repository<ClientErrorReport> | null,
  ) {}

  // ─── List ─────────────────────────────────────────────────────────────────

  async findAll(query: ListIncidentsQueryDto): Promise<{
    items: Incident[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 50, 100);
    const skip = (page - 1) * limit;

    const qb = this.incidentRepo
      .createQueryBuilder('i')
      .leftJoinAndSelect('i.affectedTenants', 'at')
      .orderBy('i.detected_at', 'DESC')
      .offset(skip)
      .limit(limit);

    if (query.statusIn) {
      const statuses = query.statusIn
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length > 0)
        qb.andWhere('i.status IN (:...statuses)', { statuses });
    } else if (query.status) {
      qb.andWhere('i.status = :status', { status: query.status });
    }
    if (query.severity)
      qb.andWhere('i.severity = :severity', { severity: query.severity });
    if (query.service)
      qb.andWhere('i.service = :service', { service: query.service });
    if (query.tenantId)
      qb.andWhere('at.tenant_id = :tenantId', { tenantId: query.tenantId });
    if (query.dateFrom)
      qb.andWhere('i.detected_at >= :from', { from: query.dateFrom });
    if (query.dateTo) qb.andWhere('i.detected_at <= :to', { to: query.dateTo });
    if (query.impactScope)
      qb.andWhere('i.impact_scope = :impactScope', {
        impactScope: query.impactScope,
      });
    if (query.source)
      qb.andWhere('i.source ILIKE :source', { source: `%${query.source}%` });
    if (query.acknowledged === true)
      qb.andWhere('i.acknowledged_at IS NOT NULL');
    if (query.acknowledged === false) qb.andWhere('i.acknowledged_at IS NULL');
    if (query.search) {
      qb.andWhere('(i.title ILIKE :s OR i.description ILIKE :s)', {
        s: `%${query.search}%`,
      });
    }

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, limit };
  }

  // ─── Get one ──────────────────────────────────────────────────────────────

  async findById(id: string): Promise<Incident> {
    const incident = await this.incidentRepo.findOne({
      where: { id },
      relations: ['events', 'affectedTenants'],
      order: { events: { createdAt: 'ASC' } },
    });
    if (!incident) throw new NotFoundException(`Incident ${id} not found`);
    return incident;
  }

  // ─── Create ───────────────────────────────────────────────────────────────

  async create(
    dto: CreateIncidentDto,
    actor: { id?: string; email?: string },
  ): Promise<Incident> {
    const meta = dto.metadata ? sanitizeAuditData(dto.metadata) : null;

    const incident = this.incidentRepo.create({
      title: dto.title.substring(0, 255),
      description: dto.description ?? null,
      severity: dto.severity ?? 'medium',
      status: 'open',
      service: dto.service ?? 'unknown',
      source: dto.source ?? null,
      sourceId: dto.sourceId ?? null,
      startedAt: dto.startedAt ? new Date(dto.startedAt) : null,
      detectedAt: new Date(),
      createdById: actor.id ?? null,
      createdByEmail: actor.email ?? null,
      metadata: meta as Record<string, unknown> | null,
    });

    const saved = await this.incidentRepo.save(incident);

    await this.addEventInternal(
      saved.id,
      'incident_opened',
      'Incidente criado',
      actor,
    );

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_CREATED,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity:
          saved.severity === 'critical' || saved.severity === 'high'
            ? 'error'
            : 'warning',
        source: 'incidents',
        description: `Incidente criado: ${saved.title}`,
        newData: {
          id: saved.id,
          title: saved.title,
          severity: saved.severity,
          service: saved.service,
        },
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for INCIDENT_CREATED: ${e.message}`);
    }

    return saved;
  }

  // ─── Update ───────────────────────────────────────────────────────────────

  async update(
    id: string,
    dto: UpdateIncidentDto,
    actor: { id?: string; email?: string },
  ): Promise<Incident> {
    const incident = await this.findById(id);
    const before: Partial<Incident> = {
      status: incident.status,
      severity: incident.severity,
      service: incident.service,
      title: incident.title,
    };

    const prevStatus = incident.status;

    if (dto.title !== undefined) incident.title = dto.title.substring(0, 255);
    if (dto.description !== undefined) incident.description = dto.description;
    if (dto.severity !== undefined) incident.severity = dto.severity;
    if (dto.service !== undefined) incident.service = dto.service;
    if (dto.assignedToEmail !== undefined)
      incident.assignedToEmail = dto.assignedToEmail.substring(0, 255);
    if (dto.status !== undefined) incident.status = dto.status;
    if (dto.metadata !== undefined)
      incident.metadata = sanitizeAuditData(dto.metadata) as Record<
        string,
        unknown
      >;

    const saved = await this.incidentRepo.save(incident);

    if (dto.status && dto.status !== prevStatus) {
      await this.addEventInternal(
        saved.id,
        'status_changed',
        `Status alterado: ${prevStatus} → ${dto.status}`,
        actor,
      );
    }

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_UPDATED,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'info',
        source: 'incidents',
        oldData: before,
        newData: {
          title: saved.title,
          status: saved.status,
          severity: saved.severity,
          service: saved.service,
        },
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for INCIDENT_UPDATED: ${e.message}`);
    }

    return saved;
  }

  // ─── Resolve ──────────────────────────────────────────────────────────────

  async resolve(
    id: string,
    reason: string,
    actor: { id?: string; email?: string },
  ): Promise<Incident> {
    const incident = await this.findById(id);
    incident.status = 'resolved';
    incident.resolvedAt = new Date();

    const saved = await this.incidentRepo.save(incident);
    await this.addEventInternal(
      saved.id,
      'resolved',
      reason || 'Incidente resolvido',
      actor,
    );

    this.notifyAffectedTenantsTimeline(saved, 'incident_resolved', actor);

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_RESOLVED,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'success',
        source: 'incidents',
        reason,
        description: `Incidente resolvido: ${saved.title}`,
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for INCIDENT_RESOLVED: ${e.message}`);
    }

    return saved;
  }

  // ─── Close ────────────────────────────────────────────────────────────────

  async close(
    id: string,
    reason: string,
    actor: { id?: string; email?: string },
  ): Promise<Incident> {
    const incident = await this.findById(id);

    const openStatuses: IncidentStatus[] = [
      'open',
      'investigating',
      'identified',
      'monitoring',
    ];
    if (openStatuses.includes(incident.status)) {
      throw new BadRequestException(
        'Não é possível fechar um incidente ainda aberto sem resolver primeiro. Use cancel para cancelar sem resolução.',
      );
    }

    incident.status = 'closed';
    incident.closedAt = new Date();

    const saved = await this.incidentRepo.save(incident);
    await this.addEventInternal(
      saved.id,
      'closed',
      reason || 'Incidente fechado',
      actor,
    );

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_CLOSED,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'info',
        source: 'incidents',
        reason,
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for INCIDENT_CLOSED: ${e.message}`);
    }

    return saved;
  }

  async bulkAcknowledge(
    ids: string[],
    reason: string,
    actor: { id?: string; email?: string },
  ): Promise<BulkIncidentActionResult> {
    const incidents = await this.findBulkIncidents(ids);
    const now = new Date();
    const changed = incidents.filter((incident) => !incident.acknowledgedAt);

    for (const incident of changed) {
      incident.acknowledgedAt = now;
      incident.acknowledgedBy = actor.email ?? actor.id ?? 'unknown';
    }

    if (changed.length > 0) {
      await this.incidentRepo.save(changed);
      await Promise.all(
        changed.map((incident) =>
          this.addEventInternal(
            incident.id,
            'incident_acknowledged',
            reason ||
              `Incidente reconhecido por ${actor.email ?? 'super admin'}`,
            actor,
            { bulk: true },
          ),
        ),
      );
    }

    await this.logBulkIncidentAction(
      AuditAction.INCIDENT_ACKNOWLEDGED,
      ids,
      reason,
      actor,
      changed.length,
    );

    return {
      success: true,
      action: 'ack',
      requested: ids.length,
      affected: changed.length,
      skipped: ids.length - changed.length,
      ids,
      message: `${changed.length} incidente(s) reconhecido(s) com sucesso.`,
    };
  }

  async bulkResolve(
    ids: string[],
    reason: string,
    actor: { id?: string; email?: string },
  ): Promise<BulkIncidentActionResult> {
    const incidents = await this.findBulkIncidents(ids);
    const invalid = incidents.filter(
      (incident) =>
        !ACTIVE_INCIDENT_STATUSES.includes(incident.status) ||
        !incident.acknowledgedAt,
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        'Só é possível resolver em lote incidentes ativos que já foram reconhecidos.',
      );
    }

    const now = new Date();
    for (const incident of incidents) {
      incident.status = 'resolved';
      incident.resolvedAt = now;
    }

    await this.incidentRepo.save(incidents);
    await Promise.all(
      incidents.map((incident) =>
        this.addEventInternal(
          incident.id,
          'resolved',
          reason || 'Incidente resolvido em lote',
          actor,
          { bulk: true },
        ),
      ),
    );
    incidents.forEach((incident) =>
      this.notifyAffectedTenantsTimeline(incident, 'incident_resolved', actor),
    );

    await this.logBulkIncidentAction(
      AuditAction.INCIDENT_RESOLVED,
      ids,
      reason,
      actor,
      incidents.length,
    );

    return {
      success: true,
      action: 'resolve',
      requested: ids.length,
      affected: incidents.length,
      skipped: 0,
      ids,
      message: `${incidents.length} incidente(s) resolvido(s) com sucesso.`,
    };
  }

  async bulkClose(
    ids: string[],
    reason: string,
    actor: { id?: string; email?: string },
  ): Promise<BulkIncidentActionResult> {
    const incidents = await this.findBulkIncidents(ids);
    const invalid = incidents.filter(
      (incident) => incident.status !== 'resolved',
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        'Só é possível fechar em lote incidentes com status resolvido.',
      );
    }

    const now = new Date();
    for (const incident of incidents) {
      incident.status = 'closed';
      incident.closedAt = now;
    }

    await this.incidentRepo.save(incidents);
    await Promise.all(
      incidents.map((incident) =>
        this.addEventInternal(
          incident.id,
          'closed',
          reason || 'Incidente fechado em lote',
          actor,
          { bulk: true },
        ),
      ),
    );

    await this.logBulkIncidentAction(
      AuditAction.INCIDENT_CLOSED,
      ids,
      reason,
      actor,
      incidents.length,
    );

    return {
      success: true,
      action: 'close',
      requested: ids.length,
      affected: incidents.length,
      skipped: 0,
      ids,
      message: `${incidents.length} incidente(s) fechado(s) com sucesso.`,
    };
  }

  // ─── Add Event ────────────────────────────────────────────────────────────

  async addEvent(
    id: string,
    dto: CreateIncidentEventDto,
    actor: { id?: string; email?: string },
  ): Promise<IncidentEvent> {
    const incident = await this.findById(id);
    const event = await this.addEventInternal(
      incident.id,
      dto.type,
      dto.message,
      actor,
      dto.metadata,
    );

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_EVENT_ADDED,
        entityName: 'Incident',
        entityId: incident.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'info',
        source: 'incidents',
        description: `Evento '${dto.type}' adicionado ao incidente ${incident.title}`,
      });
    } catch (e) {
      this.logger.warn(
        `Audit log failed for INCIDENT_EVENT_ADDED: ${e.message}`,
      );
    }

    return event;
  }

  // ─── Affected Tenants ─────────────────────────────────────────────────────

  async addAffectedTenant(
    id: string,
    tenantId: string,
    impact: string | undefined,
    tenantName?: string,
    tenantSlug?: string,
    actor?: { id?: string; email?: string },
    manager?: EntityManager,
  ): Promise<IncidentAffectedTenant> {
    const add = async (
      transactionManager: EntityManager,
    ): Promise<IncidentAffectedTenant> => {
      const tenant = await transactionManager.getRepository(Tenant).findOne({
        where: { id: tenantId },
        select: { id: true, nome: true, slug: true },
        lock: { mode: 'pessimistic_read' },
      });
      if (!tenant) throw new NotFoundException(`Tenant ${tenantId} não encontrado`);

      const incident = await transactionManager.getRepository(Incident).findOne({
        where: { id },
      });
      if (!incident) throw new NotFoundException(`Incidente ${id} não encontrado`);

      const affectedRepo = transactionManager.getRepository(
        IncidentAffectedTenant,
      );
      const existing = await affectedRepo.findOne({
        where: { incidentId: id, tenantId },
      });
      if (existing) return existing;

      const affected = affectedRepo.create({
        incidentId: id,
        tenantId,
        // The database tenant is authoritative, not administrative input.
        tenantName: tenant.nome,
        tenantSlug: tenant.slug,
        impact: impact?.substring(0, 255) ?? null,
      });
      const saved = await affectedRepo.save(affected);

      await this.notifyTenantTimeline(tenantId, id, saved.incidentId, actor);

      try {
        await this.auditService.log({
          action: AuditAction.INCIDENT_AFFECTED_TENANT_ADDED,
          entityName: 'Incident',
          entityId: id,
          funcionarioEmail: actor?.email,
          actorId: actor?.id,
          severity: 'info',
          source: 'incidents',
          description: `Tenant ${tenantId} adicionado ao incidente`,
        });
      } catch (e) {
        this.logger.warn(
          `Audit log failed for INCIDENT_AFFECTED_TENANT_ADDED: ${e.message}`,
        );
      }

      return saved;
    };

    // reportError already owns this tenant's FOR SHARE lock. Reusing its manager
    // avoids an independent transaction waiting behind a pending hard delete.
    return manager ? add(manager) : this.dataSource.transaction(add);
  }

  async removeAffectedTenant(
    id: string,
    tenantId: string,
    actor: { id?: string; email?: string },
  ): Promise<void> {
    const existing = await this.affectedRepo.findOne({
      where: { incidentId: id, tenantId },
    });
    if (!existing)
      throw new NotFoundException(
        `Tenant ${tenantId} not affected by incident ${id}`,
      );

    await this.affectedRepo.remove(existing);

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_AFFECTED_TENANT_REMOVED,
        entityName: 'Incident',
        entityId: id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'info',
        source: 'incidents',
        description: `Tenant ${tenantId} removido do incidente`,
      });
    } catch (e) {
      this.logger.warn(
        `Audit log failed for INCIDENT_AFFECTED_TENANT_REMOVED: ${e.message}`,
      );
    }
  }

  // ─── Platform Health ──────────────────────────────────────────────────────

  async getPlatformHealth(backupStatus?: {
    status: string;
    message: string;
    lastBackupAt?: string;
    ageHours?: number;
    warnings?: string[];
    restoreTestStatus?: string;
  }): Promise<PlatformHealth> {
    const services: ServiceHealth[] = [];
    const checkedAt = new Date().toISOString();

    // 1. API self
    services.push({ service: 'api', status: 'ok', message: 'API responding' });

    // 2. DB ping
    try {
      await this.dataSource.query('SELECT 1');
      services.push({
        service: 'database',
        status: 'ok',
        message: 'Database query successful',
      });
    } catch {
      services.push({
        service: 'database',
        status: 'down',
        message: 'Database unreachable',
      });
    }

    // 3. Backup
    if (backupStatus) {
      const bStatus =
        backupStatus.status === 'ok'
          ? 'ok'
          : backupStatus.status === 'warning'
            ? 'degraded'
            : 'down';
      services.push({
        service: 'backup',
        status: bStatus as any,
        message: backupStatus.message,
        restoreTestStatus: backupStatus.restoreTestStatus ?? 'not_configured',
      });
    } else {
      services.push({
        service: 'backup',
        status: 'unknown',
        message: 'Backup status unavailable',
      });
    }

    // 4. Open incidents count
    let openIncidents = 0;
    let criticalOpen = 0;
    try {
      openIncidents = await this.incidentRepo.count({
        where: [
          { status: 'open' },
          { status: 'investigating' },
          { status: 'identified' },
          { status: 'monitoring' },
        ],
      });
      criticalOpen = await this.incidentRepo.count({
        where: [
          { status: 'open', severity: 'critical' },
          { status: 'investigating', severity: 'critical' },
        ],
      });
    } catch {
      // silent
    }

    // 5. Critical client errors last hour
    let criticalClientErrorsLastHour = 0;
    try {
      const hourAgo = new Date(Date.now() - 3600_000);
      const result = await this.dataSource.query(
        `SELECT COUNT(*) as cnt FROM client_error_reports WHERE severity = 'critical' AND created_at >= $1`,
        [hourAgo],
      );
      criticalClientErrorsLastHour = parseInt(result[0]?.cnt ?? '0', 10);
    } catch {
      // silent
    }

    // 6. Critical tickets open
    let criticalTicketsOpen = 0;
    try {
      const result = await this.dataSource.query(
        `SELECT COUNT(*) as cnt FROM support_tickets WHERE priority = 'critical' AND status NOT IN ('resolved','closed','cancelled')`,
      );
      criticalTicketsOpen = parseInt(result[0]?.cnt ?? '0', 10);
    } catch {
      // silent
    }

    // Overall status
    const hasDown = services.some((s) => s.status === 'down');
    const hasDegraded = services.some((s) => s.status === 'degraded');
    const hasUnknown = services.some((s) => s.status === 'unknown');

    let overallStatus: PlatformHealth['overallStatus'] = 'ok';
    if (hasDown || criticalOpen > 0) overallStatus = 'down';
    else if (
      hasDegraded ||
      openIncidents > 0 ||
      criticalClientErrorsLastHour > 5
    )
      overallStatus = 'degraded';
    else if (hasUnknown) overallStatus = 'unknown';

    return {
      overallStatus,
      checkedAt,
      services,
      openIncidents,
      criticalClientErrorsLastHour,
      criticalTicketsOpen,
    };
  }

  // ─── Resolve ImpactScope ────────────────────────────────────────────────

  resolveImpactScope(input: {
    source?: string;
    service?: string;
    severity?: string;
  }): ImpactScope {
    const src = (input.source ?? '').toLowerCase();
    const svc = (input.service ?? '').toLowerCase();

    if (
      src.includes('rollback') ||
      src.includes('deploy_fail') ||
      src.includes('smoke_fail')
    )
      return 'DEPLOY_RELATED';
    if (src.includes('kill_switch')) return 'DEPLOY_RELATED';
    if (
      src.includes('/health/ready') ||
      src === 'infra' ||
      src.includes('disk') ||
      src.includes('redis') ||
      src.includes('bullmq')
    )
      return 'INFRASTRUCTURE';
    if (src.includes('/health') && !src.includes('/health/ready'))
      return 'GLOBAL';
    if (src.includes('/auth/login') || src.includes('login')) return 'GLOBAL';
    if (svc === 'backup') return 'BACKUP_ONLY';
    if (svc === 'payment') return 'PAYMENT_ONLY';
    if (svc === 'websocket') return 'WEBSOCKET_ONLY';
    if (svc === 'frontend') return 'FRONTEND_ONLY';
    if (svc === 'api' || svc === 'database') return 'BACKEND_ONLY';
    if (
      src.includes('/pedidos') ||
      src.includes('/comandas') ||
      src.includes('orders')
    )
      return 'SINGLE_ROUTE';
    if (svc === 'tenant') return 'SINGLE_TENANT';
    return 'UNKNOWN';
  }

  // ─── Acknowledge ──────────────────────────────────────────────────────────

  async acknowledgeIncident(
    id: string,
    actor: { id?: string; email?: string },
  ): Promise<{ incident: Incident; alreadyAcknowledged: boolean }> {
    const incident = await this.findById(id);

    if (incident.acknowledgedAt) {
      return { incident, alreadyAcknowledged: true };
    }

    incident.acknowledgedAt = new Date();
    incident.acknowledgedBy = actor.email ?? actor.id ?? 'unknown';
    const saved = await this.incidentRepo.save(incident);

    await this.addEventInternal(
      saved.id,
      'incident_acknowledged',
      `Incidente reconhecido por ${actor.email ?? 'super admin'}`,
      actor,
    );

    try {
      await this.auditService.log({
        action: AuditAction.INCIDENT_ACKNOWLEDGED,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'info',
        source: 'incidents',
        description: `Incidente reconhecido: ${saved.title}`,
        newData: {
          acknowledgedAt: saved.acknowledgedAt,
          acknowledgedBy: saved.acknowledgedBy,
        },
      });
    } catch (e) {
      this.logger.warn(
        `Audit log failed for INCIDENT_ACKNOWLEDGED: ${e.message}`,
      );
    }

    return { incident: saved, alreadyAcknowledged: false };
  }

  // ─── Create from ClientError ──────────────────────────────────────────────

  async createFromClientError(
    clientErrorId: string,
    actor: { id?: string; email?: string },
  ): Promise<{ incident: Incident; created: boolean }> {
    if (!this.clientErrorRepo)
      throw new BadRequestException('ClientErrorRepository not available');

    const err = await this.clientErrorRepo.findOne({
      where: { id: clientErrorId },
    });
    if (!err)
      throw new NotFoundException(`ClientError ${clientErrorId} not found`);

    // Check for existing open incident already linked to this error
    const windowStart = new Date(Date.now() - AUTO_DEDUP_WINDOW_MS);
    const existing =
      (await this.incidentRepo
        .createQueryBuilder('i')
        .where('i.source = :source', { source: 'client_errors' })
        .andWhere('i.source_id = :sourceId', { sourceId: err.id })
        .andWhere('i.status NOT IN (:...closed)', {
          closed: ['closed', 'cancelled'],
        })
        .getOne()) ??
      (await this.incidentRepo
        .createQueryBuilder('i')
        .where('i.service = :service', { service: 'frontend' })
        .andWhere('i.source = :source', { source: 'client_errors' })
        .andWhere('i.created_at >= :window', { window: windowStart })
        .andWhere('i.status NOT IN (:...closed)', {
          closed: ['closed', 'cancelled'],
        })
        .getOne());

    if (existing) {
      if (err.tenantId) {
        await this.addAffectedTenant(
          existing.id,
          err.tenantId,
          undefined,
          undefined,
          undefined,
          actor,
        );
      }
      return { incident: existing, created: false };
    }

    const impactScope = this.resolveImpactScope({
      source: err.route ?? err.source ?? '',
      service: 'frontend',
      severity: err.severity,
    });
    const { runbookSlug, recommendedAction } =
      this.runbooksService.resolveSlugForAutoIncident({
        source: err.route ?? err.source ?? '',
        service: 'frontend',
      });

    const severity =
      err.severity === 'critical'
        ? 'critical'
        : err.severity === 'error'
          ? 'high'
          : 'medium';
    const title = `Erro frontend: ${err.message.substring(0, 180)}`;

    const incident = this.incidentRepo.create({
      title: title.substring(0, 255),
      description: err.stack ? `Stack: ${err.stack.substring(0, 500)}` : null,
      severity: severity as any,
      status: 'open',
      service: 'frontend',
      source: 'client_errors',
      sourceId: err.id,
      detectedAt: new Date(),
      createdById: actor.id ?? null,
      createdByEmail: actor.email ?? null,
      affectedRoutes: err.route ? [err.route] : null,
      impactScope,
      runbookSlug: runbookSlug ?? null,
      recommendedAction: recommendedAction ?? null,
      metadata: sanitizeAuditData({
        clientErrorId: err.id,
        route: err.route,
        errorType: err.errorType,
        browser: err.browser,
        os: err.os,
        occurrenceCount: err.occurrenceCount,
      }) as Record<string, unknown>,
    });

    const saved = await this.incidentRepo.save(incident);
    await this.addEventInternal(
      saved.id,
      'auto_created',
      `Convertido do erro de cliente: ${err.message.substring(0, 120)}`,
      actor,
    );

    if (err.tenantId) {
      await this.addAffectedTenant(
        saved.id,
        err.tenantId,
        undefined,
        undefined,
        undefined,
        actor,
      );
    }

    try {
      await this.auditService.log({
        action: AuditAction.CLIENT_ERROR_CONVERTED_TO_INCIDENT,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'warning',
        source: 'client_errors',
        description: `Erro ${err.id} convertido em incidente ${saved.id}`,
        newData: {
          incidentId: saved.id,
          clientErrorId: err.id,
          severity: saved.severity,
        },
      });
    } catch (e) {
      this.logger.warn(
        `Audit log failed for CLIENT_ERROR_CONVERTED_TO_INCIDENT: ${e.message}`,
      );
    }

    return { incident: saved, created: true };
  }

  // ─── Add event to open incident by source/sourceId ──────────────────────

  async addEventToOpenIncidentBySource(
    source: string,
    sourceId: string,
    type: string,
    message: string,
  ): Promise<void> {
    try {
      const existing = await this.incidentRepo
        .createQueryBuilder('i')
        .where('i.source = :source', { source })
        .andWhere('i.source_id = :sourceId', { sourceId })
        .andWhere('i.status NOT IN (:...closed)', {
          closed: ['closed', 'cancelled', 'resolved'],
        })
        .orderBy('i.created_at', 'DESC')
        .getOne();

      if (existing) {
        await this.addEventInternal(existing.id, type, message, {});
      }
    } catch (e) {
      this.logger.warn(`addEventToOpenIncidentBySource failed: ${e?.message}`);
    }
  }

  // ─── Auto-create from external sources ───────────────────────────────────

  async autoCreateOrUpdate(params: {
    title: string;
    service: string;
    source: string;
    sourceId?: string;
    severity: string;
    tenantId?: string;
    tenantName?: string;
    tenantSlug?: string;
    description?: string;
    metadata?: Record<string, unknown>;
    // Optional override fields (e.g. from external webhooks)
    impactScope?: ImpactScope;
    affectedRoutes?: string[];
    affectedServices?: string[];
    firstSeenRelease?: string;
    activeColor?: string;
    activeCommit?: string;
    runbookSlug?: string;
    recommendedAction?: string;
  }, manager?: EntityManager): Promise<void> {
    try {
      const windowStart = new Date(Date.now() - AUTO_DEDUP_WINDOW_MS);

      // Check for existing open incident with same source+sourceId
      let existing: Incident | null = null;

      if (params.sourceId) {
        existing = await this.incidentRepo
          .createQueryBuilder('i')
          .where('i.source = :source', { source: params.source })
          .andWhere('i.source_id = :sourceId', { sourceId: params.sourceId })
          .andWhere('i.status NOT IN (:...closed)', {
            closed: ['closed', 'cancelled'],
          })
          .orderBy('i.created_at', 'DESC')
          .getOne();
      }

      // Or same service+similar title within 30 min window
      if (!existing) {
        existing = await this.incidentRepo
          .createQueryBuilder('i')
          .where('i.service = :service', { service: params.service })
          .andWhere('i.source = :source', { source: params.source })
          .andWhere('i.created_at >= :window', { window: windowStart })
          .andWhere('i.status NOT IN (:...closed)', {
            closed: ['closed', 'cancelled'],
          })
          .orderBy('i.created_at', 'DESC')
          .getOne();
      }

      if (existing) {
        await this.addEventInternal(
          existing.id,
          'auto_update',
          `Evento automático: ${params.description ?? params.title}`,
          {},
          params.metadata,
        );
        if (params.tenantId) {
          await this.addAffectedTenant(
            existing.id,
            params.tenantId,
            undefined,
            params.tenantName,
            params.tenantSlug,
            undefined,
            manager,
          );
        }
        return;
      }

      // Resolve runbook + impactScope for new incident (caller may override)
      const resolved = this.runbooksService.resolveSlugForAutoIncident({
        source: params.source,
        service: params.service,
      });
      const finalRunbookSlug =
        params.runbookSlug ?? resolved.runbookSlug ?? null;
      const finalRecommendedAction =
        params.recommendedAction ?? resolved.recommendedAction ?? null;
      const finalImpactScope =
        params.impactScope ??
        this.resolveImpactScope({
          source: params.source,
          service: params.service,
          severity: params.severity,
        });

      // Create new
      const incident = this.incidentRepo.create({
        title: params.title.substring(0, 255),
        description: params.description ?? null,
        severity: params.severity as any,
        status: 'open',
        service: params.service as any,
        source: params.source,
        sourceId: params.sourceId ?? null,
        detectedAt: new Date(),
        metadata: params.metadata
          ? (sanitizeAuditData(params.metadata) as Record<string, unknown>)
          : null,
        runbookSlug: finalRunbookSlug,
        recommendedAction: finalRecommendedAction,
        impactScope: finalImpactScope,
        affectedRoutes: params.affectedRoutes ?? null,
        affectedServices: params.affectedServices ?? null,
        firstSeenRelease: params.firstSeenRelease ?? null,
        activeColor: params.activeColor ?? null,
        activeCommit: params.activeCommit ?? null,
      });

      const saved = await this.incidentRepo.save(incident);
      await this.addEventInternal(
        saved.id,
        'auto_created',
        params.description ??
          `Incidente criado automaticamente por ${params.source}`,
        {},
      );

      if (params.tenantId) {
        await this.addAffectedTenant(
          saved.id,
          params.tenantId,
          undefined,
          params.tenantName,
          params.tenantSlug,
          undefined,
          manager,
        );
      }
    } catch (e) {
      this.logger.warn(
        `autoCreateOrUpdate failed (non-blocking): ${e.message}`,
      );
    }
  }

  // ─── Publish / Unpublish ──────────────────────────────────────────────────

  async publishIncident(
    id: string,
    dto: PublishIncidentDto,
    actor: { id?: string; email?: string },
  ): Promise<Incident> {
    const incident = await this.findById(id);

    if (
      dto.isPublic &&
      (!dto.publicTitle?.trim() || !dto.publicMessage?.trim())
    ) {
      throw new BadRequestException(
        'Para publicar um incidente, título público e mensagem pública são obrigatórios.',
      );
    }

    const wasPublic = incident.isPublic;
    incident.isPublic = dto.isPublic;

    if (dto.isPublic) {
      incident.publicTitle = dto.publicTitle?.substring(0, 255) ?? null;
      incident.publicMessage = dto.publicMessage?.substring(0, 2000) ?? null;
      incident.publicStatus = dto.publicStatus ?? null;
      if (!incident.publicStartedAt) incident.publicStartedAt = new Date();
      incident.publishedAt = new Date();
      incident.publishedByEmail = actor.email ?? null;
    } else {
      incident.publicResolvedAt = incident.publicResolvedAt ?? new Date();
    }

    const saved = await this.incidentRepo.save(incident);

    const auditAction = dto.isPublic
      ? wasPublic
        ? AuditAction.INCIDENT_PUBLIC_UPDATED
        : AuditAction.INCIDENT_PUBLISHED
      : AuditAction.INCIDENT_UNPUBLISHED;

    const eventType = dto.isPublic
      ? wasPublic
        ? 'public_updated'
        : 'published'
      : 'unpublished';
    const eventMsg = dto.isPublic
      ? wasPublic
        ? `Mensagem pública atualizada`
        : `Incidente publicado na status page`
      : `Incidente removido da status page`;

    await this.addEventInternal(saved.id, eventType, eventMsg, actor);

    try {
      await this.auditService.log({
        action: auditAction,
        entityName: 'Incident',
        entityId: saved.id,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: 'warning',
        source: 'incidents',
        description: eventMsg,
        newData: {
          isPublic: saved.isPublic,
          publicStatus: saved.publicStatus,
          publicTitle: saved.publicTitle,
        },
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for ${auditAction}: ${e.message}`);
    }

    return saved;
  }

  // ─── Public Status (sem autenticação) ─────────────────────────────────────

  async getPublicStatus(): Promise<PublicStatusResponse> {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const activeStatuses: IncidentStatus[] = [
      'open',
      'investigating',
      'identified',
      'monitoring',
    ];

    const [activePublic, recentResolved] = await Promise.all([
      this.incidentRepo.find({
        where: activeStatuses.map((s) => ({ isPublic: true, status: s })),
        order: { detectedAt: 'DESC' },
      }),
      this.incidentRepo.find({
        where: [
          { isPublic: true, status: 'resolved' as IncidentStatus },
          { isPublic: true, status: 'closed' as IncidentStatus },
        ],
        order: { resolvedAt: 'DESC' },
        take: 10,
      }),
    ]);

    const recentResolvedFiltered = recentResolved.filter(
      (i) => i.resolvedAt && i.resolvedAt >= thirtyDaysAgo,
    );

    const overallStatus = this.calculatePublicOverallStatus(activePublic);

    const MESSAGE_MAP: Record<string, string> = {
      operational: 'Todos os sistemas estão operando normalmente.',
      degraded:
        'Algumas funcionalidades podem estar instáveis. Nossa equipe já está acompanhando.',
      partial_outage:
        'Identificamos uma instabilidade parcial e estamos trabalhando na correção.',
      major_outage:
        'Identificamos uma instabilidade significativa e estamos trabalhando na correção.',
    };

    const components = this.buildPublicComponents(activePublic);

    return {
      overallStatus,
      message: MESSAGE_MAP[overallStatus] ?? MESSAGE_MAP['operational'],
      lastUpdatedAt: new Date().toISOString(),
      components,
      activeIncidents: activePublic.map((i) => this.sanitizeForPublic(i)),
      recentIncidents: recentResolvedFiltered.map((i) =>
        this.sanitizeForPublic(i),
      ),
    };
  }

  private calculatePublicOverallStatus(
    active: Incident[],
  ): PublicOverallStatus {
    if (!active.length) return 'operational';
    const severities = active.map((i) => i.severity);
    if (severities.includes('critical')) return 'major_outage';
    if (severities.includes('high')) return 'partial_outage';
    if (severities.includes('medium')) return 'degraded';
    return 'degraded';
  }

  private buildPublicComponents(active: Incident[]): PublicComponent[] {
    const COMPONENT_DEFS: { key: string; name: string; services: string[] }[] =
      [
        { key: 'web', name: 'Aplicação Web', services: ['frontend'] },
        { key: 'api', name: 'API', services: ['api'] },
        { key: 'database', name: 'Banco de Dados', services: ['database'] },
        { key: 'auth', name: 'Login e Autenticação', services: ['security'] },
        {
          key: 'orders',
          name: 'Pedidos e Comandas',
          services: ['websocket', 'api'],
        },
        { key: 'support', name: 'Suporte', services: ['support'] },
        { key: 'backup', name: 'Backups', services: ['backup'] },
      ];

    return COMPONENT_DEFS.map((def) => {
      const affectedIncident = active.find((i) =>
        def.services.includes(i.service),
      );
      let status: PublicComponentStatus = 'operational';
      if (affectedIncident) {
        if (affectedIncident.severity === 'critical') status = 'major_outage';
        else if (affectedIncident.severity === 'high')
          status = 'partial_outage';
        else status = 'degraded';
      }
      return { key: def.key, name: def.name, status };
    });
  }

  private sanitizeForPublic(incident: Incident): PublicIncidentItem {
    return {
      id: incident.id,
      publicTitle: incident.publicTitle ?? incident.title.substring(0, 80),
      publicMessage: incident.publicMessage ?? null,
      publicStatus: incident.publicStatus ?? null,
      severity: incident.severity,
      service: incident.service,
      publicStartedAt:
        incident.publicStartedAt?.toISOString() ??
        incident.detectedAt.toISOString(),
      publicResolvedAt:
        incident.publicResolvedAt?.toISOString() ??
        incident.resolvedAt?.toISOString() ??
        null,
    };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private async addEventInternal(
    incidentId: string,
    type: string,
    message: string,
    actor: { id?: string; email?: string },
    metadata?: Record<string, unknown>,
  ): Promise<IncidentEvent> {
    const event = this.eventRepo.create({
      incidentId,
      type,
      message: message.substring(0, 5000),
      actorType: actor.email ? 'super_admin' : 'system',
      actorId: actor.id ?? null,
      actorEmail: actor.email ?? null,
      metadata: metadata
        ? (sanitizeAuditData(metadata) as Record<string, unknown>)
        : null,
    });
    return this.eventRepo.save(event);
  }

  private async findBulkIncidents(ids: string[]): Promise<Incident[]> {
    const uniqueIds = Array.from(new Set(ids));
    const incidents = await this.incidentRepo.find({
      where: { id: In(uniqueIds) },
      relations: ['affectedTenants'],
    });

    if (incidents.length !== uniqueIds.length) {
      throw new NotFoundException(
        'Um ou mais incidentes selecionados não foram encontrados.',
      );
    }

    return uniqueIds.map(
      (id) => incidents.find((incident) => incident.id === id)!,
    );
  }

  private async logBulkIncidentAction(
    action: AuditAction,
    ids: string[],
    reason: string,
    actor: { id?: string; email?: string },
    affected: number,
  ): Promise<void> {
    try {
      await this.auditService.log({
        action,
        entityName: 'IncidentBulk',
        entityId: undefined,
        funcionarioEmail: actor.email,
        actorId: actor.id,
        severity: action === AuditAction.INCIDENT_RESOLVED ? 'success' : 'info',
        source: 'incidents',
        reason,
        description: `Ação em massa ${action} aplicada a ${affected} incidente(s).`,
        newData: {
          action,
          quantity: affected,
          requestedQuantity: ids.length,
          ids,
          reason,
        },
      });
    } catch (e) {
      this.logger.warn(`Audit log failed for bulk ${action}: ${e.message}`);
    }
  }

  private notifyAffectedTenantsTimeline(
    incident: Incident,
    eventType: string,
    actor: { id?: string; email?: string },
  ): void {
    if (!incident.affectedTenants?.length) return;
    for (const at of incident.affectedTenants) {
      void this.notifyTenantTimeline(
        at.tenantId,
        incident.id,
        incident.title,
        actor,
        eventType,
        incident.severity,
        incident.status,
        incident.service,
      );
    }
  }

  private async notifyTenantTimeline(
    tenantId: string,
    incidentId: string,
    title: string,
    actor?: { id?: string; email?: string },
    eventType = 'incident_created',
    severity?: string,
    status?: string,
    service?: string,
  ): Promise<void> {
    const severityMap: Record<
      string,
      'info' | 'success' | 'warning' | 'error' | 'critical'
    > = {
      info: 'info',
      low: 'info',
      medium: 'warning',
      high: 'error',
      critical: 'critical',
    };

    const validTimelineTypes = [
      'incident_created',
      'incident_updated',
      'incident_resolved',
    ] as const;
    type ValidType = (typeof validTimelineTypes)[number];
    const safeType: ValidType = validTimelineTypes.includes(
      eventType as ValidType,
    )
      ? (eventType as ValidType)
      : 'incident_created';

    await this.timeline
      .recordEvent({
        tenantId,
        type: safeType,
        severity: severityMap[severity ?? 'medium'] ?? 'warning',
        title: `Incidente: ${title}`,
        description: `Serviço: ${service ?? 'unknown'} | Status: ${status ?? 'open'}`,
        actorType: actor?.email ? 'super_admin' : 'system',
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? null,
        source: 'incident',
        sourceId: incidentId,
        metadata: { incidentId, severity, service, status },
      })
      .catch((e) =>
        this.logger.warn(`Timeline notification failed: ${e.message}`),
      );
  }
}

export interface ServiceHealth {
  service: string;
  status: 'ok' | 'degraded' | 'down' | 'unknown';
  message: string;
  latencyMs?: number;
  restoreTestStatus?: string;
}

export interface PlatformHealth {
  overallStatus: 'ok' | 'degraded' | 'down' | 'unknown';
  checkedAt: string;
  services: ServiceHealth[];
  openIncidents: number;
  criticalClientErrorsLastHour: number;
  criticalTicketsOpen: number;
}

export type PublicOverallStatus =
  | 'operational'
  | 'degraded'
  | 'partial_outage'
  | 'major_outage';
export type PublicComponentStatus =
  | 'operational'
  | 'degraded'
  | 'partial_outage'
  | 'major_outage';

export interface PublicComponent {
  key: string;
  name: string;
  status: PublicComponentStatus;
}

export interface PublicIncidentItem {
  id: string;
  publicTitle: string;
  publicMessage: string | null;
  publicStatus: string | null;
  severity: string;
  service: string;
  publicStartedAt: string;
  publicResolvedAt: string | null;
}

export interface PublicStatusResponse {
  overallStatus: PublicOverallStatus;
  message: string;
  lastUpdatedAt: string;
  components: PublicComponent[];
  activeIncidents: PublicIncidentItem[];
  recentIncidents: PublicIncidentItem[];
}

export interface BulkIncidentActionResult {
  success: boolean;
  action: 'ack' | 'resolve' | 'close';
  requested: number;
  affected: number;
  skipped: number;
  ids: string[];
  message: string;
}
