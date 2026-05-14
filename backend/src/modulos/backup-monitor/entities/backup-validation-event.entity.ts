import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { BackupRecord } from './backup-record.entity';

export const BACKUP_EVENT_TYPES = [
  'backup_detected',
  'backup_missing',
  'backup_old',
  'backup_empty',
  'backup_unreadable',
  'backup_integrity_checked',
  'restore_test_not_configured',
  'manual_validation',
  'scan_completed',
  'scan_error',
] as const;
export type BackupEventType = (typeof BACKUP_EVENT_TYPES)[number];

@Entity('backup_validation_events')
@Index(['eventType'])
@Index(['createdAt'])
export class BackupValidationEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'backup_record_id', type: 'uuid', nullable: true })
  backupRecordId: string | null;

  @ManyToOne(() => BackupRecord, (r) => r.events, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'backup_record_id' })
  backupRecord: BackupRecord | null;

  @Column({ name: 'event_type', type: 'varchar', length: 128 })
  eventType: string;

  @Column({ name: 'status', type: 'varchar', length: 64 })
  status: string;

  @Column({ name: 'message', type: 'text', nullable: true })
  message: string | null;

  @Column({ name: 'details', type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
