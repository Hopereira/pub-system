import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { TenantSupportNotification } from './entities/tenant-support-notification.entity';

export interface CreateTenantNotificationParams {
  tenantId: string;
  type: string;
  severity?: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  supportTicketId?: string;
  metadata?: Record<string, unknown>;
}

export interface TenantNotificationListResult {
  data: TenantNotificationSafeDto[];
  total: number;
  unread: number;
}

export interface TenantNotificationSafeDto {
  id: string;
  type: string;
  severity: string;
  title: string;
  message: string | null;
  supportTicketId: string | null;
  isRead: boolean;
  createdAt: string;
}

@Injectable()
export class TenantNotificationService {
  private readonly logger = new Logger(TenantNotificationService.name);

  constructor(
    @InjectRepository(TenantSupportNotification)
    private readonly repo: Repository<TenantSupportNotification>,
  ) {}

  async create(params: CreateTenantNotificationParams): Promise<TenantSupportNotification | null> {
    try {
      const n = this.repo.create({
        tenantId: params.tenantId,
        type: params.type,
        severity: params.severity ?? 'info',
        title: params.title,
        message: params.message ?? null,
        supportTicketId: params.supportTicketId ?? null,
        isRead: false,
        readAt: null,
        metadata: params.metadata ?? null,
      });
      return await this.repo.save(n);
    } catch (err: any) {
      this.logger.warn(`Falha ao criar notificação tenant (non-blocking): ${err.message}`);
      return null;
    }
  }

  async listForTenant(tenantId: string, page = 1, limit = 20): Promise<TenantNotificationListResult> {
    const skip = (page - 1) * limit;
    const [data, total] = await this.repo.findAndCount({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });
    const unread = await this.repo.count({ where: { tenantId, isRead: false } });
    return {
      data: data.map(this.toSafeDto),
      total,
      unread,
    };
  }

  async countUnread(tenantId: string): Promise<number> {
    return this.repo.count({ where: { tenantId, isRead: false } });
  }

  async markRead(id: string, tenantId: string): Promise<void> {
    const n = await this.repo.findOne({ where: { id } });
    if (!n) throw new NotFoundException('Notificação não encontrada');
    if (n.tenantId !== tenantId) throw new ForbiddenException('Acesso negado');
    await this.repo.update(id, { isRead: true, readAt: new Date() });
  }

  async markAllRead(tenantId: string): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update()
      .set({ isRead: true, readAt: new Date() })
      .where('"tenant_id" = :tenantId AND "is_read" = false', { tenantId })
      .execute();
  }

  private toSafeDto(n: TenantSupportNotification): TenantNotificationSafeDto {
    return {
      id: n.id,
      type: n.type,
      severity: n.severity,
      title: n.title,
      message: n.message,
      supportTicketId: n.supportTicketId,
      isRead: n.isRead,
      createdAt: n.createdAt.toISOString(),
    };
  }
}
