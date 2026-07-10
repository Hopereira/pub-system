import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('tenant_hard_delete_authorizations')
@Index('idx_thda_tenant_id', ['tenantId'])
@Index('idx_thda_expires_at', ['expiresAt'])
@Index('idx_thda_requested_by_created_at', ['requestedByUserId', 'createdAt'])
export class TenantHardDeleteAuthorization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'tenant_slug_snapshot', type: 'varchar', length: 100 })
  tenantSlugSnapshot: string;

  @Column({ name: 'tenant_name_snapshot', type: 'varchar', length: 255 })
  tenantNameSnapshot: string;

  @Column({ name: 'requested_by_user_id', type: 'uuid', nullable: true })
  requestedByUserId: string | null;

  @Column({ name: 'requested_by_email', type: 'varchar', length: 255, nullable: true })
  requestedByEmail: string | null;

  @Column({ type: 'text' })
  reason: string;

  @Column({ name: 'deletion_report_snapshot', type: 'jsonb' })
  deletionReportSnapshot: Record<string, any>;

  @Column({ name: 'storage_report_snapshot', type: 'jsonb', nullable: true })
  storageReportSnapshot: Record<string, any> | null;

  @Column({ name: 'backup_status_snapshot', type: 'jsonb', nullable: true })
  backupStatusSnapshot: Record<string, any> | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ name: 'used_by_user_id', type: 'uuid', nullable: true })
  usedByUserId: string | null;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoked_by_user_id', type: 'uuid', nullable: true })
  revokedByUserId: string | null;

  @Column({ name: 'revoke_reason', type: 'text', nullable: true })
  revokeReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
