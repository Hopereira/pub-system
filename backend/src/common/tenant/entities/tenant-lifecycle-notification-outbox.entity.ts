import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  DeliveryMode,
  RecipientPolicy,
  TenantLifecycleNotificationDomain,
} from '../services/tenant-lifecycle-notification-policy.util';

export enum LifecycleNotificationOutboxStatus {
  PENDING_OBSERVE = 'PENDING_OBSERVE',
}

export interface LifecycleNotificationDecisionSnapshot {
  domain: TenantLifecycleNotificationDomain;
  type: string;
  reason: string;
  blockerCodes: string[];
  sourceEventType: string | null;
  sourceEventId: string | null;
  scheduledFor: string | null;
  occurredAt: string | null;
  recipientPolicy: RecipientPolicy;
  deliveryMode: DeliveryMode;
  communicationExists: boolean;
  timelineBacked: boolean;
  evaluatedAt: string;
}

@Entity('tenant_lifecycle_notification_outbox')
@Index('ux_tlno_domain_type_idempotency_hash', ['domain', 'type', 'idempotencyKeyHash'], { unique: true })
@Index('idx_tlno_status_created_at', ['status', 'createdAt'])
@Index('idx_tlno_domain_type', ['domain', 'type'])
@Index('idx_tlno_tenant_id_snapshot', ['tenantIdSnapshot'])
@Index('idx_tlno_source_event', ['sourceEventType', 'sourceEventId'])
@Index('idx_tlno_scheduled_for', ['scheduledFor'])
export class TenantLifecycleNotificationOutbox {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null;

  @Column({ name: 'tenant_id_snapshot', type: 'uuid' })
  tenantIdSnapshot: string;

  @Column({ name: 'tenant_slug_snapshot', type: 'varchar', length: 120, nullable: true })
  tenantSlugSnapshot: string | null;

  @Column({ type: 'varchar', length: 40 })
  domain: TenantLifecycleNotificationDomain;

  @Column({ type: 'varchar', length: 100 })
  type: string;

  @Column({ name: 'source_event_type', type: 'varchar', length: 100, nullable: true })
  sourceEventType: string | null;

  @Column({ name: 'source_event_id', type: 'uuid', nullable: true })
  sourceEventId: string | null;

  @Column({ name: 'idempotency_key_hash', type: 'char', length: 64 })
  idempotencyKeyHash: string;

  @Column({ type: 'varchar', length: 32, default: LifecycleNotificationOutboxStatus.PENDING_OBSERVE })
  status: LifecycleNotificationOutboxStatus;

  @Column({ name: 'recipient_policy', type: 'varchar', length: 50 })
  recipientPolicy: RecipientPolicy;

  @Column({ name: 'scheduled_for', type: 'timestamp', nullable: true })
  scheduledFor: Date | null;

  @Column({ name: 'occurred_at', type: 'timestamp', nullable: true })
  occurredAt: Date | null;

  @Column({ name: 'decision_snapshot', type: 'jsonb' })
  decisionSnapshot: LifecycleNotificationDecisionSnapshot;

  @Column({ name: 'last_error_code', type: 'varchar', length: 80, nullable: true })
  lastErrorCode: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;
}
