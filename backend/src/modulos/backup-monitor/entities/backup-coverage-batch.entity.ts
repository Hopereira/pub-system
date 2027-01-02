import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BackupRecord } from './backup-record.entity';
import { BackupCoverageMembership } from './backup-coverage-membership.entity';

export const BACKUP_COVERAGE_BATCH_STATUSES = [
  'capturing',
  'captured',
  'artifact_ready',
  'awaiting_backup_record',
  'verified',
  'failed',
  'inconsistent',
] as const;
export type BackupCoverageBatchStatus = (typeof BACKUP_COVERAGE_BATCH_STATUSES)[number];

export const BACKUP_COVERAGE_SOURCES = ['backup_snapshot'] as const;
export type BackupCoverageSource = (typeof BACKUP_COVERAGE_SOURCES)[number];

export const BACKUP_COVERAGE_SAFE_ERROR_CODES = [
  'DATABASE_CONFIGURATION_FAILED',
  'PG_DUMP_VERSION_CHECK_FAILED',
  'PG_DUMP_VERSION_INCOMPATIBLE',
  'COVERAGE_BATCH_CREATE_FAILED',
  'SNAPSHOT_EXPORT_FAILED',
  'MEMBERSHIP_CAPTURE_FAILED',
  'TENANT_MEMBERSHIP_CAPTURE_FAILED',
  'DUMP_FAILED',
  'PG_DUMP_EXECUTION_FAILED',
  'GZIP_PIPELINE_FAILED',
  'ARTIFACT_VALIDATION_FAILED',
  'ARTIFACT_CHECKSUM_FAILED',
  'ARTIFACT_PUBLICATION_FAILED',
  'BACKUP_RECORD_PERSISTENCE_FAILED',
  'MEMBERSHIP_PERSISTENCE_FAILED',
  'GCS_PUBLICATION_FAILED',
  'GCS_READBACK_FAILED',
  'FINAL_VERIFICATION_FAILED',
  'EXPORTER_DISCONNECTED',
  'ARTIFACT_HASH_FAILED',
  'MEMBERSHIP_PERSIST_FAILED',
  'MANIFEST_COUNT_MISMATCH',
  'MANIFEST_HASH_MISMATCH',
  'BACKUP_RECORD_BIND_FAILED',
  'ARTIFACT_CHECKSUM_MISMATCH',
  'MEMBERSHIP_LIMIT_EXCEEDED',
  'BATCH_IMMUTABLE',
] as const;
export type BackupCoverageSafeErrorCode = (typeof BACKUP_COVERAGE_SAFE_ERROR_CODES)[number];

@Entity('backup_coverage_batches')
@Index(['backupRunId'], { unique: true })
@Index(['backupRecordId', 'status'])
@Index(['status'])
export class BackupCoverageBatch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'backup_run_id', type: 'uuid' })
  backupRunId: string;

  @Column({ name: 'backup_record_id', type: 'uuid', nullable: true })
  backupRecordId: string | null;

  @ManyToOne(() => BackupRecord, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'backup_record_id' })
  backupRecord: BackupRecord | null;

  @OneToMany(() => BackupCoverageMembership, (membership) => membership.coverageBatch)
  memberships: BackupCoverageMembership[];

  @Column({ name: 'postgres_snapshot_id', type: 'varchar', length: 128, nullable: true })
  postgresSnapshotId: string | null;

  @Column({ name: 'manifest_hash_version', type: 'int', default: 1 })
  manifestHashVersion: number;

  @Column({ name: 'manifest_hash_sha256', type: 'varchar', length: 64, nullable: true })
  manifestHashSha256: string | null;

  @Column({ name: 'tenant_count', type: 'int', nullable: true })
  tenantCount: number | null;

  @Column({ name: 'persisted_membership_count', type: 'int', nullable: true })
  persistedMembershipCount: number | null;

  @Column({ name: 'artifact_file_name', type: 'varchar', length: 512, nullable: true })
  artifactFileName: string | null;

  @Column({ name: 'artifact_size_bytes', type: 'bigint', nullable: true })
  artifactSizeBytes: number | null;

  @Column({ name: 'artifact_checksum_sha256', type: 'varchar', length: 64, nullable: true })
  artifactChecksumSha256: string | null;

  @Column({ name: 'status', type: 'varchar', length: 64, default: 'capturing' })
  status: BackupCoverageBatchStatus;

  @Column({ name: 'source', type: 'varchar', length: 64, default: 'backup_snapshot' })
  source: BackupCoverageSource;

  @Column({ name: 'snapshot_exported_at', type: 'timestamptz', nullable: true })
  snapshotExportedAt: Date | null;

  @Column({ name: 'membership_captured_at', type: 'timestamptz', nullable: true })
  membershipCapturedAt: Date | null;

  @Column({ name: 'dump_started_at', type: 'timestamptz', nullable: true })
  dumpStartedAt: Date | null;

  @Column({ name: 'dump_finished_at', type: 'timestamptz', nullable: true })
  dumpFinishedAt: Date | null;

  @Column({ name: 'artifact_completed_at', type: 'timestamptz', nullable: true })
  artifactCompletedAt: Date | null;

  @Column({ name: 'bound_at', type: 'timestamptz', nullable: true })
  boundAt: Date | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @Column({ name: 'safe_error_code', type: 'varchar', length: 64, nullable: true })
  safeErrorCode: BackupCoverageSafeErrorCode | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
