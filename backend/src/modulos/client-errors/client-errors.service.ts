import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Inject,
  Logger,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository, MoreThanOrEqual, IsNull } from 'typeorm';
import { ClientErrorReport, ErrorSeverity, ErrorSource } from './entities/client-error-report.entity';
import { SuperAdminNotification } from '../support/entities/super-admin-notification.entity';
import { SuperAdminAlertType } from '../support/super-admin-alert.service';
import { CreateClientErrorReportDto } from './dto/create-client-error-report.dto';
import { ListClientErrorsQueryDto } from './dto/list-client-errors-query.dto';
import { TenantTimelineService } from '../tenant-timeline/tenant-timeline.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import { Tenant } from '../../common/tenant/entities/tenant.entity';

const SENSITIVE_PARAMS = [
  'token', 'access_token', 'refresh_token', 'password', 'senha', 'secret', 'code', 'authorization',
];
const SENSITIVE_TOKEN_RE = /[A-Za-z0-9\-_]{30,}/g;

function maskSensitiveTokensInText(text: string): string {
  return text.replace(SENSITIVE_TOKEN_RE, (match) => {
    if (match.length >= 30) return `${match.slice(0, 8)}...[MASKED]`;
    return match;
  });
}

function sanitizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    let changed = false;
    for (const key of SENSITIVE_PARAMS) {
      if (u.searchParams.has(key)) {
        u.searchParams.set(key, 'REDACTED');
        changed = true;
      }
    }
    if (!changed) return raw.substring(0, 2048);
    // Rebuild manually to avoid bracket-encoding from URLSearchParams.toString()
    const base = `${u.origin}${u.pathname}`;
    const params = u.searchParams.toString();
    const result = params ? `${base}?${params}` : base;
    return result.substring(0, 2048);
  } catch {
    return raw.substring(0, 2048);
  }
}

function sanitizePayload(dto: CreateClientErrorReportDto): CreateClientErrorReportDto {
  return {
    ...dto,
    message: maskSensitiveTokensInText(dto.message ?? '').substring(0, 2000),
    stack: dto.stack ? maskSensitiveTokensInText(dto.stack).substring(0, 8000) : undefined,
    url: dto.url ? sanitizeUrl(dto.url) : undefined,
    apiUrl: dto.apiUrl ? sanitizeUrl(dto.apiUrl) : undefined,
    metadata: dto.metadata ? sanitizeMetadata(dto.metadata) : undefined,
  };
}

function sanitizeMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const BLOCKED_KEYS = new Set([
    'password', 'senha', 'token', 'access_token', 'refresh_token', 'authorization',
    'cookie', 'cookies', 'secret', 'jwt',
  ]);
  const result: Record<string, unknown> = {};
  let keyCount = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (keyCount >= 20) break;
    if (BLOCKED_KEYS.has(k.toLowerCase())) continue;
    result[k] = typeof v === 'string' ? v.substring(0, 500) : v;
    keyCount++;
  }
  return result;
}

const DEDUP_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const SERVER_ERROR_THRESHOLD = 5;

const UPLOAD_413_INCIDENT_THRESHOLD = 3; // 413s no mesmo tenant em 30min → incidente
const UPLOAD_413_WINDOW_MS = 30 * 60 * 1000; // 30 minutes

const ERROR_SPIKE_THRESHOLD = parseInt(process.env.SUPER_ADMIN_ERROR_SPIKE_THRESHOLD ?? '10', 10);
const ERROR_SPIKE_WINDOW_MINUTES = parseInt(process.env.SUPER_ADMIN_ERROR_SPIKE_WINDOW_MINUTES ?? '10', 10);
const ALERT_DEDUP_WINDOW_MS = 30 * 60 * 1000; // 30 min

@Injectable()
export class ClientErrorsService {
  private readonly logger = new Logger(ClientErrorsService.name);

  constructor(
    @InjectRepository(ClientErrorReport)
    private readonly repo: Repository<ClientErrorReport>,
    @InjectRepository(SuperAdminNotification)
    private readonly notificationRepo: Repository<SuperAdminNotification>,
    private readonly timeline: TenantTimelineService,
    private readonly auditService: AuditService,
    @Inject(forwardRef(() => IncidentsService))
    private readonly incidentsService: IncidentsService,
    private readonly dataSource: DataSource,
  ) {}

  async reportError(
    dto: CreateClientErrorReportDto,
    actor: {
      tenantId: string | null;
      funcionarioId: string | null;
      email: string | null;
      nome: string | null;
      cargo: string | null;
    },
  ): Promise<ClientErrorReport> {
    const sanitized = sanitizePayload(dto);

    const persist = async (repo: Repository<ClientErrorReport>): Promise<ClientErrorReport> => {
      const since = new Date(Date.now() - DEDUP_WINDOW_MS);
      const existing = await repo.findOne({ where: { tenantId: actor.tenantId ?? undefined, route: sanitized.route ?? undefined, message: sanitized.message, frontendTraceId: sanitized.frontendTraceId ?? undefined, lastSeenAt: MoreThanOrEqual(since) } });
      if (existing) {
        existing.occurrenceCount += 1;
        existing.lastSeenAt = new Date();
        return repo.save(existing);
      }
      const now = new Date();
      const report = repo.create({
      tenantId: actor.tenantId,
      funcionarioId: actor.funcionarioId,
      funcionarioEmail: actor.email,
      funcionarioNome: actor.nome,
      role: actor.cargo,
      message: sanitized.message,
      stack: sanitized.stack ?? null,
      component: sanitized.component ?? null,
      severity: (sanitized.severity as ErrorSeverity) ?? 'error',
      errorType: sanitized.errorType ?? null,
      source: (sanitized.source as ErrorSource) ?? null,
      route: sanitized.route ?? null,
      url: sanitized.url ?? null,
      frontendTraceId: sanitized.frontendTraceId ?? null,
      requestId: sanitized.requestId ?? null,
      apiStatusCode: sanitized.apiStatusCode ?? null,
      apiUrl: sanitized.apiUrl ?? null,
      apiMethod: sanitized.apiMethod ?? null,
      userAgent: sanitized.userAgent ?? null,
      browser: sanitized.browser ?? null,
      os: sanitized.os ?? null,
      metadata: sanitized.metadata ?? null,
      occurrenceCount: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      });
      return repo.save(report);
    };

    const runDerivedEffects = async (
      saved: ClientErrorReport,
      reportRepo: Repository<ClientErrorReport> = this.repo,
      manager?: EntityManager,
    ): Promise<void> => {
      const effects: Array<Promise<unknown>> = [
        this.maybeCreateIncident(saved, actor, manager),
        this.maybeSpikeAlert(saved, actor, reportRepo),
        this.maybeUpload413Alert(saved, actor, reportRepo, manager),
      ];

      if (actor.tenantId) {
        effects.push(this.timeline.recordEvent({
          tenantId: actor.tenantId,
          type: 'client_error_reported',
          severity: saved.severity === 'critical' ? 'critical' : saved.severity === 'error' ? 'error' : 'warning',
          title: `Erro frontend: ${saved.message.substring(0, 120)}`,
          actorType: 'tenant',
          actorId: actor.funcionarioId ?? undefined,
          actorEmail: actor.email ?? undefined,
          source: 'client_errors',
          sourceId: saved.id,
          sourceRoute: saved.route ?? undefined,
          frontendTraceId: saved.frontendTraceId ?? undefined,
          metadata: {
            errorId: saved.id,
            severity: saved.severity,
            route: saved.route,
            source: saved.source,
            occurrenceCount: saved.occurrenceCount,
          },
        }));
      }

      await Promise.allSettled(effects);
    };

    if (actor.tenantId) {
      return this.dataSource.transaction(async (manager) => {
        const tenant = await manager.getRepository(Tenant).findOne({
          where: { id: actor.tenantId },
          select: { id: true },
          lock: { mode: 'pessimistic_read' },
        });
        if (!tenant) throw new NotFoundException('Tenant não encontrado');

        const reportRepo = manager.getRepository(ClientErrorReport);
        const saved = await persist(reportRepo);
        await runDerivedEffects(saved, reportRepo, manager);
        return saved;
      });
    }

    const saved = await persist(this.repo);
    await runDerivedEffects(saved);
    return saved;
  }

  async listAll(query: ListClientErrorsQueryDto): Promise<{ data: ClientErrorReport[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.repo.createQueryBuilder('cer').orderBy('cer.lastSeenAt', 'DESC');

    if (query.tenantId) qb.andWhere('cer.tenantId = :tenantId', { tenantId: query.tenantId });
    if (query.severity) qb.andWhere('cer.severity = :severity', { severity: query.severity });
    if (query.route) qb.andWhere('cer.route ILIKE :route', { route: `%${query.route}%` });
    if (query.frontendTraceId) qb.andWhere('cer.frontendTraceId = :frontendTraceId', { frontendTraceId: query.frontendTraceId });
    if (query.supportTicketId) qb.andWhere('cer.supportTicketId = :supportTicketId', { supportTicketId: query.supportTicketId });
    if (query.dateFrom) qb.andWhere('cer.createdAt >= :dateFrom', { dateFrom: new Date(query.dateFrom) });
    if (query.dateTo) qb.andWhere('cer.createdAt <= :dateTo', { dateTo: new Date(query.dateTo) });
    if (query.search) {
      qb.andWhere('(cer.message ILIKE :search OR cer.route ILIKE :search)', { search: `%${query.search}%` });
    }

    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit };
  }

  async getOne(id: string): Promise<ClientErrorReport> {
    const report = await this.repo.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Erro não encontrado');
    return report;
  }

  async listByTenant(tenantId: string, query: ListClientErrorsQueryDto): Promise<{ data: ClientErrorReport[]; total: number; page: number; limit: number }> {
    return this.listAll({ ...query, tenantId });
  }

  async linkToTicket(
    errorId: string,
    ticketId: string,
    actorTenantId: string | null,
  ): Promise<ClientErrorReport> {
    const report = await this.repo.findOne({ where: { id: errorId } });
    if (!report) throw new NotFoundException('Erro não encontrado');

    // If error has a tenantId, ticket must belong to same tenant
    if (report.tenantId && actorTenantId && report.tenantId !== actorTenantId) {
      throw new ForbiddenException('Erro pertence a outro tenant');
    }

    report.supportTicketId = ticketId;
    const updated = await this.repo.save(report);
    if (report.tenantId) {
      this.timeline.recordEvent({
        tenantId: report.tenantId,
        type: 'client_error_linked_to_ticket',
        severity: 'info',
        title: `Erro frontend vinculado a ticket`,
        actorType: 'super_admin',
        source: 'client_errors',
        sourceId: errorId,
        metadata: { errorId, ticketId },
      });
      this.auditService.log({
        action: AuditAction.CLIENT_ERROR_LINKED,
        entityName: 'ClientErrorReport',
        entityId: errorId,
        tenantId: report.tenantId,
        newData: { ticketId },
        severity: 'info',
        source: 'client_errors',
      });
    }
    return updated;
  }

  async getRelatedByTraceId(frontendTraceId: string): Promise<ClientErrorReport[]> {
    return this.repo.find({
      where: { frontendTraceId },
      order: { lastSeenAt: 'DESC' },
      take: 10,
    });
  }

  async getRelatedByTenantWindow(tenantId: string, windowMinutes = 30): Promise<ClientErrorReport[]> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);
    return this.repo.find({
      where: { tenantId, lastSeenAt: MoreThanOrEqual(since) },
      order: { lastSeenAt: 'DESC' },
      take: 10,
    });
  }

  private async maybeSpikeAlert(
    report: ClientErrorReport,
    actor: { tenantId: string | null },
    reportRepo: Repository<ClientErrorReport> = this.repo,
  ): Promise<void> {
    if (process.env.SUPER_ADMIN_ALERTS_ENABLED === 'false') return;
    try {
      const windowStart = new Date(Date.now() - ERROR_SPIKE_WINDOW_MINUTES * 60 * 1000);
      const count = await reportRepo.count({
        where: {
          tenantId: actor.tenantId ?? undefined,
          lastSeenAt: MoreThanOrEqual(windowStart),
        },
      });

      if (count < ERROR_SPIKE_THRESHOLD) return;

      const alertStart = new Date(Date.now() - ALERT_DEDUP_WINDOW_MS);
      const existing = await this.notificationRepo.findOne({
        where: {
          type: SuperAdminAlertType.CLIENT_ERRORS_SPIKE,
          tenantId: actor.tenantId ?? undefined,
          readAt: IsNull(),
          createdAt: MoreThanOrEqual(alertStart) as any,
        },
      });
      if (existing) return;

      const notification = this.notificationRepo.create({
        type: SuperAdminAlertType.CLIENT_ERRORS_SPIKE,
        severity: 'warning',
        title: `Spike de erros frontend detectado`,
        message: `${count} erros registrados nos últimos ${ERROR_SPIKE_WINDOW_MINUTES} minutos. Verifique a página de erros.`,
        source: 'client_errors',
        sourceId: report.id,
        tenantId: actor.tenantId ?? null,
        actionRoute: '/super-admin/erros',
        readAt: null,
      });
      await this.notificationRepo.save(notification);
    } catch (err: any) {
      this.logger.warn(`maybeSpikeAlert failed (non-blocking): ${err.message}`);
    }
  }

  private async maybeUpload413Alert(
    report: ClientErrorReport,
    actor: { tenantId: string | null },
    reportRepo: Repository<ClientErrorReport> = this.repo,
    manager?: EntityManager,
  ): Promise<void> {
    if (report.apiStatusCode !== 413) return;
    if (process.env.SUPER_ADMIN_ALERTS_ENABLED === 'false') return;

    try {
      const windowStart = new Date(Date.now() - UPLOAD_413_WINDOW_MS);

      const count413 = await reportRepo.count({
        where: {
          tenantId: actor.tenantId ?? undefined,
          apiStatusCode: 413,
          lastSeenAt: MoreThanOrEqual(windowStart),
        },
      });

      const dedupStart = new Date(Date.now() - ALERT_DEDUP_WINDOW_MS);

      if (count413 >= UPLOAD_413_INCIDENT_THRESHOLD) {
        // 3+ erros 413 no mesmo tenant em 30min → incidente warning
        const existingIncidentNotif = await this.notificationRepo.findOne({
          where: {
            type: SuperAdminAlertType.UPLOAD_413,
            tenantId: actor.tenantId ?? undefined,
            readAt: IsNull(),
            createdAt: MoreThanOrEqual(dedupStart) as any,
          },
        });
        if (!existingIncidentNotif) {
          const incidentParams = {
            title: `Upload 413 recorrente: ${count413} tentativas em 30min`,
            service: 'api',
            source: 'client_errors',
            sourceId: report.id,
            severity: 'high',
            tenantId: actor.tenantId ?? undefined,
            description: actor.tenantId != null
              ? `Tenant tentou ${count413} vezes enviar payload acima do limite nos últimos 30 minutos.`
              : `Tenant tentou ${count413} vezes enviar payload acima do limite nos últimos 30 minutos. Rota: ${report.route ?? 'N/A'}`,
            metadata: actor.tenantId != null
              ? { count413, apiStatusCode: 413, safeReason: 'payload_too_large' }
              : { count413, route: report.route, apiStatusCode: 413, safeReason: 'payload_too_large' },
          };
          await this.autoCreateIncident(incidentParams, manager);
          const notif = this.notificationRepo.create({
            type: SuperAdminAlertType.UPLOAD_413,
            severity: 'warning',
            title: 'Upload rejeitado repetidamente (413)',
            message: `${count413} tentativas de upload acima do limite em 30 minutos. Verifique se o tenant está com problemas de configuração.`,
            source: 'client_errors',
            sourceId: report.id,
            tenantId: actor.tenantId ?? null,
            actionRoute: '/super-admin/erros',
            readAt: null,
          });
          await this.notificationRepo.save(notif);
        }
      } else {
        // 413 isolado → apenas notificação warning, sem incidente
        const existingWarning = await this.notificationRepo.findOne({
          where: {
            type: SuperAdminAlertType.UPLOAD_413,
            tenantId: actor.tenantId ?? undefined,
            readAt: IsNull(),
            createdAt: MoreThanOrEqual(dedupStart) as any,
          },
        });
        if (!existingWarning) {
          const notif = this.notificationRepo.create({
            type: SuperAdminAlertType.UPLOAD_413,
            severity: 'warning',
            title: 'Falha de upload de produto',
            message: 'Um tenant tentou enviar uma imagem maior que o limite permitido.',
            source: 'client_errors',
            sourceId: report.id,
            tenantId: actor.tenantId ?? null,
            actionRoute: '/super-admin/erros',
            readAt: null,
          });
          await this.notificationRepo.save(notif);
        }
      }
    } catch (err: any) {
      this.logger.warn(`maybeUpload413Alert failed (non-blocking): ${err.message}`);
    }
  }

  private async maybeCreateIncident(
    report: ClientErrorReport,
    actor: { tenantId: string | null },
    manager?: EntityManager,
  ): Promise<void> {
    const isCritical = report.severity === 'critical';
    const isServerError = report.apiStatusCode != null &&
      [500, 502, 503, 504].includes(report.apiStatusCode);

    if (!isCritical && !isServerError) return;

    const service = isServerError ? 'api' : 'frontend';
    const tenantScoped = actor.tenantId != null;
    const title = tenantScoped
      ? (isCritical ? 'Client error crítico' : `Erro HTTP ${report.apiStatusCode} detectado`)
      : (isCritical
        ? `Erro crítico: ${report.message.substring(0, 120)}`
        : `Erros de servidor (${report.apiStatusCode}): ${report.route ?? 'unknown route'}`);

    const incidentParams = {
      title,
      service,
      source: 'client_errors',
      sourceId: report.id,
      severity: isCritical ? 'critical' : 'high',
      tenantId: actor.tenantId ?? undefined,
      description: tenantScoped
        ? 'Erro técnico crítico detectado pelo cliente.'
        : `${report.message.substring(0, 500)} — rota: ${report.route ?? 'N/A'}`,
      metadata: tenantScoped
        ? {
          errorId: report.id,
          apiStatusCode: report.apiStatusCode,
          severity: report.severity,
          source: report.source ?? 'client_errors',
        }
        : {
          errorId: report.id,
          route: report.route,
          apiStatusCode: report.apiStatusCode,
          apiUrl: report.apiUrl,
          severity: report.severity,
        },
    };
    await this.autoCreateIncident(incidentParams, manager);
  }

  private autoCreateIncident(
    params: Parameters<IncidentsService['autoCreateOrUpdate']>[0],
    manager?: EntityManager,
  ): Promise<void> {
    return manager
      ? this.incidentsService.autoCreateOrUpdate(params, manager)
      : this.incidentsService.autoCreateOrUpdate(params);
  }
}
