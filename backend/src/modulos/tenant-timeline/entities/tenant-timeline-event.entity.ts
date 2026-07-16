import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export const TIMELINE_EVENT_TYPES = [
  'tenant_created', 'tenant_updated', 'tenant_suspended', 'tenant_reactivated',
  'tenant_plan_changed', 'tenant_soft_deleted', 'tenant_hard_delete_requested', 'tenant_hard_deleted', 'tenant_hard_delete_completed',
  'admin_password_reset', 'password_link_generated', 'welcome_email_resent', 'empresa_updated',
  'support_ticket_created', 'support_ticket_updated', 'support_ticket_commented',
  'support_ticket_resolved', 'support_ticket_closed',
  'support_sla_assigned',
  'support_first_response_met', 'support_first_response_breached',
  'support_resolution_met', 'support_resolution_breached',
  'support_notification_sent',
  'client_error_reported', 'client_error_linked_to_ticket',
  'payment_failed', 'payment_succeeded', 'payment_status_changed',
  'paid_subscription_activated',
  'trial_expired_to_free',
  'backup_warning', 'backup_failed', 'backup_completed',
  'manual_note',
  'incident_created', 'incident_updated', 'incident_resolved',
] as const;

export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

export const TIMELINE_SEVERITIES = ['info', 'success', 'warning', 'error', 'critical'] as const;
export type TimelineSeverity = (typeof TIMELINE_SEVERITIES)[number];

@Entity('tenant_timeline_events')
@Index('idx_tte_tenant_id', ['tenantId'])
@Index('idx_tte_type', ['type'])
@Index('idx_tte_severity', ['severity'])
@Index('idx_tte_source', ['source'])
@Index('idx_tte_source_id', ['sourceId'])
@Index('idx_tte_frontend_trace_id', ['frontendTraceId'])
@Index('idx_tte_created_at', ['createdAt'])
export class TenantTimelineEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'type', type: 'varchar', length: 64 })
  type: TimelineEventType;

  @Column({ name: 'severity', type: 'varchar', length: 32, default: 'info' })
  severity: TimelineSeverity;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'actor_type', type: 'varchar', length: 32, nullable: true })
  actorType: string | null;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ name: 'actor_email', type: 'varchar', length: 255, nullable: true })
  actorEmail: string | null;

  @Column({ name: 'actor_name', type: 'varchar', length: 255, nullable: true })
  actorName: string | null;

  @Column({ name: 'source', type: 'varchar', length: 64, nullable: true })
  source: string | null;

  @Column({ name: 'source_id', type: 'uuid', nullable: true })
  sourceId: string | null;

  @Column({ name: 'source_route', type: 'varchar', length: 512, nullable: true })
  sourceRoute: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId: string | null;

  @Column({ name: 'frontend_trace_id', type: 'varchar', length: 128, nullable: true })
  frontendTraceId: string | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
