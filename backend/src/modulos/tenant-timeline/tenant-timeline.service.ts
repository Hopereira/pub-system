import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  TenantTimelineEvent,
  TimelineEventType,
  TimelineSeverity,
} from './entities/tenant-timeline-event.entity';
import { ListTenantTimelineQueryDto } from './dto/list-tenant-timeline-query.dto';
import { CreateManualTimelineNoteDto } from './dto/create-manual-timeline-note.dto';

const SENSITIVE_METADATA_KEYS = new Set([
  'password', 'senha', 'token', 'access_token', 'refresh_token',
  'authorization', 'cookie', 'cookies', 'secret', 'jwt',
]);

function sanitizeMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (count >= 20) break;
    if (SENSITIVE_METADATA_KEYS.has(k.toLowerCase())) continue;
    result[k] = typeof v === 'string' ? v.substring(0, 500) : v;
    count++;
  }
  return result;
}

export interface RecordEventInput {
  tenantId: string;
  type: TimelineEventType;
  severity?: TimelineSeverity;
  title: string;
  description?: string;
  actorType?: string;
  actorId?: string;
  actorEmail?: string;
  actorName?: string;
  source?: string;
  sourceId?: string;
  sourceRoute?: string;
  requestId?: string;
  frontendTraceId?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class TenantTimelineService {
  private readonly logger = new Logger(TenantTimelineService.name);

  constructor(
    @InjectRepository(TenantTimelineEvent)
    private readonly repo: Repository<TenantTimelineEvent>,
  ) {}

  async recordEvent(input: RecordEventInput): Promise<void> {
    try {
      const event = this.repo.create({
        tenantId: input.tenantId,
        type: input.type,
        severity: input.severity ?? 'info',
        title: input.title.substring(0, 255),
        description: input.description ? input.description.substring(0, 5000) : null,
        actorType: input.actorType ?? null,
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        actorName: input.actorName ?? null,
        source: input.source ?? null,
        sourceId: input.sourceId ?? null,
        sourceRoute: input.sourceRoute ?? null,
        requestId: input.requestId ?? null,
        frontendTraceId: input.frontendTraceId ?? null,
        metadata: input.metadata ? sanitizeMetadata(input.metadata) : null,
      });
      await this.repo.save(event);
    } catch (err) {
      this.logger.error(`Failed to record timeline event [${input.type}] for tenant ${input.tenantId}`, err);
    }
  }

  async recordManualNote(
    tenantId: string,
    dto: CreateManualTimelineNoteDto,
    actor: { id: string; email: string; name?: string },
  ): Promise<TenantTimelineEvent> {
    const event = this.repo.create({
      tenantId,
      type: 'manual_note',
      severity: (dto.severity as TimelineSeverity) ?? 'info',
      title: dto.title.substring(0, 255),
      description: dto.description ? dto.description.substring(0, 5000) : null,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      actorName: actor.name ?? null,
      source: 'manual',
    });
    return this.repo.save(event);
  }

  async listByTenant(
    tenantId: string,
    query: ListTenantTimelineQueryDto,
  ): Promise<{ items: TenantTimelineEvent[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;

    const qb = this.repo
      .createQueryBuilder('tte')
      .where('tte.tenantId = :tenantId', { tenantId })
      .orderBy('tte.createdAt', 'DESC');

    if (query.type) qb.andWhere('tte.type = :type', { type: query.type });
    if (query.severity) qb.andWhere('tte.severity = :severity', { severity: query.severity });
    if (query.source) qb.andWhere('tte.source = :source', { source: query.source });
    if (query.dateFrom) qb.andWhere('tte.createdAt >= :dateFrom', { dateFrom: new Date(query.dateFrom) });
    if (query.dateTo) qb.andWhere('tte.createdAt <= :dateTo', { dateTo: new Date(query.dateTo) });
    if (query.search) {
      qb.andWhere('(tte.title ILIKE :s OR tte.description ILIKE :s)', { s: `%${query.search}%` });
    }

    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, total, page, limit };
  }
}
