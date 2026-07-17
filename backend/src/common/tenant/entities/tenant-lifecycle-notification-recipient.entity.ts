import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum TenantNotificationRecipientRole {
  PRIMARY_OWNER = 'PRIMARY_OWNER',
  BILLING_CONTACT = 'BILLING_CONTACT',
  SECURITY_CONTACT = 'SECURITY_CONTACT',
}

@Entity('tenant_lifecycle_notification_recipients')
@Index('idx_tlnr_tenant_role_active', ['tenantId', 'role', 'isActive'])
export class TenantLifecycleNotificationRecipient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 40 })
  role: TenantNotificationRecipientRole;

  @Column({ name: 'funcionario_id', type: 'uuid' })
  funcionarioId: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;
}
