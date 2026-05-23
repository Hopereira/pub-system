import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export const NOTIFICATION_TYPES = [
  'sla_warning',
  'sla_breached',
  'ticket_critical',
  'ticket_enterprise',
  'sla_first_response_breached',
  'sla_resolution_breached',
  'backup_failed',
  'backup_recovered',
  'restore_test_failed',
  'restore_test_recovered',
  'client_errors_spike',
  'api_5xx_spike',
  'trial_expiring_no_activity',
  'trial_suspended',
  'lead_stale',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

@Entity('super_admin_notifications')
@Index('idx_san_type', ['type'])
@Index('idx_san_severity', ['severity'])
@Index('idx_san_created_at', ['createdAt'])
export class SuperAdminNotification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  type: string;

  @Column({ type: 'varchar', length: 32, default: 'info' })
  severity: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  source: string | null;

  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Column({ type: 'uuid', name: 'tenant_id', nullable: true })
  tenantId: string | null;

  @Column({ type: 'timestamp', name: 'read_at', nullable: true })
  readAt: Date | null;

  @Column({ type: 'varchar', length: 255, name: 'action_route', nullable: true })
  actionRoute: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
