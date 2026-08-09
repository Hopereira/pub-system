import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  UpdateDateColumn, OneToMany, Index,
} from 'typeorm';
import { BackupValidationEvent } from './backup-validation-event.entity';
import { BackupRestoreEvidence } from './backup-restore-evidence.entity';

export const BACKUP_STATUSES = [
  'ok', 'warning', 'critical', 'invalid', 'missing', 'deleted', 'protected',
  'unavailable', 'unknown',
] as const;
export type BackupStatus = (typeof BACKUP_STATUSES)[number];

export const BACKUP_ORIGINS = ['automatic', 'manual', 'imported'] as const;
export type BackupOrigin = (typeof BACKUP_ORIGINS)[number];

export const INTEGRITY_STATUSES = ['unknown', 'not_checked', 'valid', 'invalid', 'empty', 'unreadable'] as const;
export type IntegrityStatus = (typeof INTEGRITY_STATUSES)[number];

export const RESTORE_TEST_STATUSES = ['not_configured', 'not_tested', 'passed', 'failed', 'running'] as const;
export type RestoreTestStatus = (typeof RESTORE_TEST_STATUSES)[number];

@Entity('backup_records')
@Index(['status'])
@Index(['detectedAt'])
@Index(['integrityStatus'])
export class BackupRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'file_name', type: 'varchar', length: 512, unique: true })
  fileName: string;

  @Column({ name: 'file_path', type: 'text', nullable: true })
  filePath: string | null;

  @Column({ name: 'relative_path', type: 'varchar', length: 512, nullable: true })
  relativePath: string | null;

  @Column({ name: 'file_size_bytes', type: 'bigint', nullable: true })
  fileSizeBytes: number | null;

  @Column({ name: 'extension', type: 'varchar', length: 32, nullable: true })
  extension: string | null;

  @Column({ name: 'backup_type', type: 'varchar', length: 64, default: 'database' })
  backupType: string;

  @Column({ name: 'origin', type: 'varchar', length: 32, default: 'imported' })
  origin: BackupOrigin;

  @Column({ name: 'status', type: 'varchar', length: 64, default: 'unknown' })
  status: BackupStatus;

  @Column({ name: 'detected_at', type: 'timestamp' })
  detectedAt: Date;

  @Column({ name: 'last_modified_at', type: 'timestamp', nullable: true })
  lastModifiedAt: Date | null;

  @Column({ name: 'age_hours', type: 'numeric', precision: 10, scale: 2, nullable: true })
  ageHours: number | null;

  @Column({ name: 'checksum_sha256', type: 'varchar', length: 64, nullable: true })
  checksumSha256: string | null;

  @Column({ name: 'is_empty', type: 'boolean', default: false })
  isEmpty: boolean;

  @Column({ name: 'is_recent', type: 'boolean', default: false })
  isRecent: boolean;

  @Column({ name: 'is_readable', type: 'boolean', default: false })
  isReadable: boolean;

  @Column({ name: 'exists_physically', type: 'boolean', default: true })
  existsPhysically: boolean;

  @Column({ name: 'is_protected', type: 'boolean', default: false })
  isProtected: boolean;

  @Column({ name: 'protected_reason', type: 'varchar', length: 500, nullable: true })
  protectedReason: string | null;

  @Column({ name: 'status_reason', type: 'varchar', length: 1000, nullable: true })
  statusReason: string | null;

  @Column({ name: 'integrity_status', type: 'varchar', length: 64, default: 'unknown' })
  integrityStatus: IntegrityStatus;

  @Column({ name: 'restore_test_status', type: 'varchar', length: 64, default: 'not_configured' })
  restoreTestStatus: RestoreTestStatus;

  @Column({ name: 'last_restore_test_at', type: 'timestamp', nullable: true })
  lastRestoreTestAt: Date | null;

  @Column({ name: 'last_validation_at', type: 'timestamp', nullable: true })
  lastValidationAt: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @OneToMany(() => BackupValidationEvent, (e) => e.backupRecord)
  events: BackupValidationEvent[];

  @OneToMany(() => BackupRestoreEvidence, (e) => e.backupRecord)
  restoreEvidences: BackupRestoreEvidence[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
