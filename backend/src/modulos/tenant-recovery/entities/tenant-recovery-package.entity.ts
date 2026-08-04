import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ValueTransformer } from 'typeorm';
import { Tenant } from '../../../common/tenant/entities/tenant.entity';
import { TenantRecoveryComponentStatus, TenantRecoveryPackageStatus, TenantRecoveryPackageTrigger } from '../enums/tenant-recovery-package.enum';

const NON_NEGATIVE_BIGINT_ERROR = 'Invalid tenant recovery package counter';
const DECIMAL_INTEGER_PATTERN = /^(0|[1-9][0-9]*)$/;

export const tenantRecoveryNonNegativeBigIntTransformer: ValueTransformer = {
  to(value: unknown): number | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
      throw new Error(NON_NEGATIVE_BIGINT_ERROR);
    }

    return value;
  },
  from(value: unknown): number | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error(NON_NEGATIVE_BIGINT_ERROR);
      }

      return value;
    }

    if (typeof value !== 'string' || !DECIMAL_INTEGER_PATTERN.test(value)) {
      throw new Error(NON_NEGATIVE_BIGINT_ERROR);
    }

    const numericValue = Number(value);
    if (!Number.isSafeInteger(numericValue) || numericValue < 0) {
      throw new Error(NON_NEGATIVE_BIGINT_ERROR);
    }

    return numericValue;
  },
};

/** Contract only: PR 1A neither creates packages nor accesses storage. */
@Entity('tenant_recovery_packages')
@Index('idx_trp_source_tenant_created_at', ['sourceTenantId', 'createdAt'])
@Index('idx_trp_source_tenant_idempotency', ['sourceTenantId', 'idempotencyKeyHash'], {
  where: 'idempotency_key_hash IS NOT NULL',
})
@Index('ux_trp_one_active_per_tenant', ['sourceTenantId'], {
  unique: true,
  where: "status IN ('PENDING', 'RUNNING', 'VERIFYING')",
})
export class TenantRecoveryPackage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'source_tenant_id', type: 'uuid', update: false }) sourceTenantId: string;
  @Column({ name: 'tenant_relation_id', type: 'uuid', nullable: true }) tenantRelationId: string | null;
  @ManyToOne(() => Tenant, { nullable: true, onDelete: 'SET NULL' }) @JoinColumn({ name: 'tenant_relation_id' }) tenantRelation: Tenant | null;
  @Column({ name: 'tenant_snapshot', type: 'jsonb', nullable: true }) tenantSnapshot: Record<string, unknown> | null;
  @Column({ type: 'varchar', length: 32, default: TenantRecoveryPackageStatus.PENDING }) status: TenantRecoveryPackageStatus;
  @Column({ type: 'varchar', length: 48 }) trigger: TenantRecoveryPackageTrigger;
  @Column({ name: 'format_version', type: 'varchar', length: 16, default: '1' }) formatVersion: string;
  @Column({ name: 'schema_version', type: 'varchar', length: 128, nullable: true }) schemaVersion: string | null;
  @Column({ name: 'application_version', type: 'varchar', length: 128, nullable: true }) applicationVersion: string | null;
  @Column({ name: 'migration_version', type: 'varchar', length: 128, nullable: true }) migrationVersion: string | null;
  @Column({ name: 'database_status', type: 'varchar', length: 32, default: TenantRecoveryComponentStatus.NOT_STARTED }) databaseStatus: TenantRecoveryComponentStatus;
  @Column({ name: 'package_artifact_storage_status', type: 'varchar', length: 32, default: TenantRecoveryComponentStatus.NOT_STARTED }) packageArtifactStorageStatus: TenantRecoveryComponentStatus;
  @Column({ name: 'tenant_business_files_status', type: 'varchar', length: 32, default: TenantRecoveryComponentStatus.NOT_APPLICABLE }) tenantBusinessFilesStatus: TenantRecoveryComponentStatus;
  @Column({ name: 'verification_status', type: 'varchar', length: 32, default: TenantRecoveryComponentStatus.NOT_STARTED }) verificationStatus: TenantRecoveryComponentStatus;
  @Column({ name: 'restore_test_status', type: 'varchar', length: 32, default: TenantRecoveryComponentStatus.NOT_APPLICABLE }) restoreTestStatus: TenantRecoveryComponentStatus;
  @Column({ name: 'manifest_object_key', type: 'text', nullable: true }) manifestObjectKey: string | null;
  @Column({ name: 'package_object_prefix', type: 'text', nullable: true }) packageObjectPrefix: string | null;
  @Column({ name: 'checksum_sha256', type: 'char', length: 64, nullable: true }) checksumSha256: string | null;
  @Column({ name: 'database_row_count', type: 'bigint', default: 0, transformer: tenantRecoveryNonNegativeBigIntTransformer }) databaseRowCount: number;
  @Column({ name: 'storage_object_count', type: 'bigint', default: 0, transformer: tenantRecoveryNonNegativeBigIntTransformer }) storageObjectCount: number;
  @Column({ name: 'size_bytes', type: 'bigint', default: 0, transformer: tenantRecoveryNonNegativeBigIntTransformer }) sizeBytes: number;
  @Column({ name: 'idempotency_key_hash', type: 'char', length: 64, nullable: true }) idempotencyKeyHash: string | null;
  @Column({ name: 'started_at', type: 'timestamptz', nullable: true }) startedAt: Date | null;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true }) completedAt: Date | null;
  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true }) verifiedAt: Date | null;
  @Column({ name: 'restore_tested_at', type: 'timestamptz', nullable: true }) restoreTestedAt: Date | null;
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ name: 'created_by_id', type: 'uuid', nullable: true }) createdById: string | null;
  @Column({ name: 'error_code', type: 'varchar', length: 96, nullable: true }) errorCode: string | null;
  @Column({ name: 'sanitized_error', type: 'varchar', length: 1000, nullable: true }) sanitizedError: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
