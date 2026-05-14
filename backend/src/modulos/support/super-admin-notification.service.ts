import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { SuperAdminNotification } from './entities/super-admin-notification.entity';

export interface CreateNotificationParams {
  type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message?: string;
  source?: string;
  sourceId?: string;
  tenantId?: string | null;
}

@Injectable()
export class SuperAdminNotificationService {
  private readonly logger = new Logger(SuperAdminNotificationService.name);

  constructor(
    @InjectRepository(SuperAdminNotification)
    private readonly repo: Repository<SuperAdminNotification>,
  ) {}

  async create(params: CreateNotificationParams): Promise<SuperAdminNotification> {
    try {
      const notification = this.repo.create({
        type: params.type,
        severity: params.severity,
        title: params.title,
        message: params.message ?? null,
        source: params.source ?? null,
        sourceId: params.sourceId ?? null,
        tenantId: params.tenantId ?? null,
        readAt: null,
      });
      return await this.repo.save(notification);
    } catch (err: any) {
      this.logger.warn(`Falha ao criar notificação (non-blocking): ${err.message}`);
      return null as any;
    }
  }

  async listUnread(limit = 50): Promise<SuperAdminNotification[]> {
    return this.repo.find({
      where: { readAt: IsNull() },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async listAll(page = 1, limit = 50): Promise<{ data: SuperAdminNotification[]; total: number; unread: number }> {
    const skip = (page - 1) * limit;
    const [data, total] = await this.repo.findAndCount({
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });
    const unread = await this.repo.count({ where: { readAt: IsNull() } });
    return { data, total, unread };
  }

  async markRead(id: string): Promise<void> {
    await this.repo.update(id, { readAt: new Date() });
  }

  async markAllRead(): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update()
      .set({ readAt: new Date() })
      .where('"read_at" IS NULL')
      .execute();
  }

  async countUnread(): Promise<number> {
    return this.repo.count({ where: { readAt: IsNull() } });
  }
}
