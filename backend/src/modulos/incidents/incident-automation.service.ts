import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Not, Repository } from 'typeorm';
import {
  Incident,
  ImpactScope,
  IncidentService,
  IncidentSeverity,
} from './entities/incident.entity';
import { IncidentAffectedTenant } from './entities/incident-affected-tenant.entity';
import { IncidentEvent } from './entities/incident-event.entity';
import { sanitizeAuditData } from '../audit/helpers/sanitize-audit-data.helper';
import { RunbooksService } from '../runbooks/runbooks.service';

const AUTO_DEDUP_WINDOW_MS = 30 * 60 * 1000;

export interface AutoIncidentParams {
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
  impactScope?: ImpactScope;
  affectedRoutes?: string[];
  affectedServices?: string[];
  firstSeenRelease?: string;
  activeColor?: string;
  activeCommit?: string;
  runbookSlug?: string;
  recommendedAction?: string;
}

@Injectable()
export class IncidentAutomationService {
  private readonly logger = new Logger(IncidentAutomationService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidentRepo: Repository<Incident>,
    @InjectRepository(IncidentEvent)
    private readonly eventRepo: Repository<IncidentEvent>,
    @InjectRepository(IncidentAffectedTenant)
    private readonly affectedRepo: Repository<IncidentAffectedTenant>,
    private readonly runbooksService: RunbooksService,
  ) {}

  async autoCreateOrUpdate(params: AutoIncidentParams): Promise<void> {
    try {
      const windowStart = new Date(Date.now() - AUTO_DEDUP_WINDOW_MS);
      let existing: Incident | null = null;

      if (params.sourceId) {
        existing = await this.incidentRepo.findOne({
          where: {
            source: params.source,
            sourceId: params.sourceId,
            status: Not(In(['closed', 'cancelled'])),
          },
          order: { createdAt: 'DESC' },
        });
      }

      if (!existing) {
        existing = await this.incidentRepo.findOne({
          where: {
            service: params.service as IncidentService,
            source: params.source,
            createdAt: MoreThanOrEqual(windowStart),
            status: Not(In(['closed', 'cancelled'])),
          },
          order: { createdAt: 'DESC' },
        });
      }

      if (existing) {
        await this.addEventInternal(
          existing.id,
          'auto_update',
          `Evento automatico: ${params.description ?? params.title}`,
          params.metadata,
        );
        if (params.tenantId) {
          await this.addAffectedTenant(
            existing.id,
            params.tenantId,
            params.tenantName,
            params.tenantSlug,
          );
        }
        return;
      }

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

      const incident = this.incidentRepo.create({
        title: params.title.substring(0, 255),
        description: params.description ?? null,
        severity: params.severity as IncidentSeverity,
        status: 'open',
        service: params.service as IncidentService,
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
      );

      if (params.tenantId) {
        await this.addAffectedTenant(
          saved.id,
          params.tenantId,
          params.tenantName,
          params.tenantSlug,
        );
      }
    } catch (e) {
      this.logger.warn(
        `autoCreateOrUpdate failed (non-blocking): ${(e as Error).message}`,
      );
    }
  }

  private async addEventInternal(
    incidentId: string,
    type: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): Promise<IncidentEvent> {
    const event = this.eventRepo.create({
      incidentId,
      type,
      message: message.substring(0, 5000),
      actorType: 'system',
      actorId: null,
      actorEmail: null,
      metadata: metadata
        ? (sanitizeAuditData(metadata) as Record<string, unknown>)
        : null,
    });
    return this.eventRepo.save(event);
  }

  private async addAffectedTenant(
    incidentId: string,
    tenantId: string,
    tenantName?: string,
    tenantSlug?: string,
  ): Promise<IncidentAffectedTenant> {
    const existing = await this.affectedRepo.findOne({
      where: { incidentId, tenantId },
    });
    if (existing) return existing;

    const affected = this.affectedRepo.create({
      incidentId,
      tenantId,
      tenantName: tenantName ?? null,
      tenantSlug: tenantSlug ?? null,
      impact: null,
    });
    return this.affectedRepo.save(affected);
  }

  private resolveImpactScope(input: {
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
}
