import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('tenant_lifecycle_notification_recipient_operations')
@Index('ux_tlnro_actor_operation_key', ['actorId', 'operation', 'idempotencyKeyHash'], { unique: true })
export class TenantLifecycleNotificationRecipientOperation {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'actor_id', type: 'uuid' }) actorId: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string;
  @Column({ name: 'operation', type: 'varchar', length: 40 }) operation: string;
  @Column({ name: 'idempotency_key_hash', type: 'char', length: 64 }) idempotencyKeyHash: string;
  @Column({ name: 'request_fingerprint', type: 'char', length: 64 }) requestFingerprint: string;
  @Column({ type: 'varchar', length: 24, default: 'COMPLETED' }) status: string;
  @Column({ name: 'result_snapshot', type: 'jsonb', nullable: true }) resultSnapshot: Record<string, unknown> | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
}
