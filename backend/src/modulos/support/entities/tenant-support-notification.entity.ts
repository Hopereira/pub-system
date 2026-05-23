import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export const TENANT_NOTIFICATION_TYPES = [
  'support_reply',
  'support_resolved',
  'support_closed',
  'support_waiting_customer',
  'support_status_changed',
] as const;

export type TenantNotificationType = (typeof TENANT_NOTIFICATION_TYPES)[number];

@Entity('tenant_support_notifications')
@Index('idx_tsn_tenant_unread', ['tenantId', 'isRead', 'createdAt'])
@Index('idx_tsn_tenant_ticket', ['tenantId', 'supportTicketId'])
@Index('idx_tsn_created_at', ['createdAt'])
export class TenantSupportNotification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'tenant_id' })
  tenantId: string;

  @Column({ type: 'varchar', length: 64 })
  type: string;

  @Column({ type: 'varchar', length: 32, default: 'info' })
  severity: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'uuid', name: 'support_ticket_id', nullable: true })
  supportTicketId: string | null;

  @Column({ type: 'boolean', name: 'is_read', default: false })
  isRead: boolean;

  @Column({ type: 'timestamp', name: 'read_at', nullable: true })
  readAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
