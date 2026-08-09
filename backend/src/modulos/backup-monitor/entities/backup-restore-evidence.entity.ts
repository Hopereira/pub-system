import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  UpdateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { BackupRecord } from './backup-record.entity';

export const RESTORE_EVIDENCE_VERIFICATION_STATUSES = [
  'unknown',
  'pre_verified',
  'consumed_verified',
  'missing_checksum',
  'malformed_checksum',
  'mismatch',
  'artifact_missing',
  'size_mismatch',
  'hash_failed',
  'unavailable',
] as const;
export type RestoreEvidenceVerificationStatus = (typeof RESTORE_EVIDENCE_VERIFICATION_STATUSES)[number];

export const RESTORE_BYTE_IDENTITY_STATUSES = [
  'unknown',
  'proven',
  'mismatch',
  'missing',
  'unavailable',
  'inconsistent',
] as const;
export type RestoreByteIdentityStatus = (typeof RESTORE_BYTE_IDENTITY_STATUSES)[number];

export const RESTORE_EVIDENCE_SAFE_ERROR_CODES = [
  'ARTIFACT_MISSING',
  'EXPECTED_CHECKSUM_MISSING',
  'EXPECTED_CHECKSUM_MALFORMED',
  'CHECKSUM_CALCULATION_FAILED',
  'CHECKSUM_MISMATCH',
  'SIZE_MISMATCH',
  'RESTORE_PROCESS_FAILED',
  'DECOMPRESSION_FAILED',
  'SANITY_CHECK_FAILED',
  'EVIDENCE_PERSIST_FAILED',
  'STREAM_FAILED',
] as const;
export type RestoreEvidenceSafeErrorCode = (typeof RESTORE_EVIDENCE_SAFE_ERROR_CODES)[number];

@Entity('backup_restore_evidences')
@Index(['backupRecordId'])
@Index(['restoreRunId'], { unique: true })
@Index(['backupRecordId', 'createdAt'])
@Index(['backupRecordId', 'byteIdentityStatus', 'restoreStatus'])
export class BackupRestoreEvidence {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'backup_record_id', type: 'uuid', nullable: true })
  backupRecordId: string | null;

  @ManyToOne(() => BackupRecord, (r) => r.restoreEvidences, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'backup_record_id' })
  backupRecord: BackupRecord | null;

  @Column({ name: 'restore_run_id', type: 'uuid', unique: true })
  restoreRunId: string;

  @Column({ name: 'expected_artifact_checksum_sha256', type: 'varchar', length: 64, nullable: true })
  expectedArtifactChecksumSha256: string | null;

  @Column({ name: 'pre_restore_artifact_checksum_sha256', type: 'varchar', length: 64, nullable: true })
  preRestoreArtifactChecksumSha256: string | null;

  @Column({ name: 'consumed_artifact_checksum_sha256', type: 'varchar', length: 64, nullable: true })
  consumedArtifactChecksumSha256: string | null;

  @Column({ name: 'artifact_size_bytes', type: 'bigint', nullable: true })
  artifactSizeBytes: number | null;

  @Column({ name: 'artifact_mtime', type: 'timestamp', nullable: true })
  artifactMtime: Date | null;

  @Column({ name: 'pre_restore_artifact_verified_at', type: 'timestamp', nullable: true })
  preRestoreArtifactVerifiedAt: Date | null;

  @Column({ name: 'consumed_artifact_verified_at', type: 'timestamp', nullable: true })
  consumedArtifactVerifiedAt: Date | null;

  @Column({ name: 'restore_started_at', type: 'timestamp', nullable: true })
  restoreStartedAt: Date | null;

  @Column({ name: 'restore_finished_at', type: 'timestamp', nullable: true })
  restoreFinishedAt: Date | null;

  @Column({ name: 'verification_status', type: 'varchar', length: 64, default: 'unknown' })
  verificationStatus: RestoreEvidenceVerificationStatus;

  @Column({ name: 'restore_status', type: 'varchar', length: 64, default: 'running' })
  restoreStatus: string;

  @Column({ name: 'byte_identity_status', type: 'varchar', length: 64, default: 'unknown' })
  byteIdentityStatus: RestoreByteIdentityStatus;

  @Column({ name: 'safe_error_code', type: 'varchar', length: 128, nullable: true })
  safeErrorCode: RestoreEvidenceSafeErrorCode | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
