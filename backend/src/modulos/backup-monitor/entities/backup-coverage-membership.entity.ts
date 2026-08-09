import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { BackupCoverageBatch } from './backup-coverage-batch.entity';

@Entity('backup_coverage_memberships')
@Index(['tenantIdSnapshot', 'coverageBatchId'])
export class BackupCoverageMembership {
  @PrimaryColumn({ name: 'coverage_batch_id', type: 'uuid' })
  coverageBatchId: string;

  @PrimaryColumn({ name: 'tenant_id_snapshot', type: 'uuid' })
  tenantIdSnapshot: string;

  @ManyToOne(() => BackupCoverageBatch, (batch) => batch.memberships, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'coverage_batch_id' })
  coverageBatch: BackupCoverageBatch;

  @Column({ name: 'captured_at', type: 'timestamptz' })
  capturedAt: Date;
}
