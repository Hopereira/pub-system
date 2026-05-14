import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  OneToMany,
} from 'typeorm';
import { IncidentEvent } from './incident-event.entity';
import { IncidentAffectedTenant } from './incident-affected-tenant.entity';

export type IncidentStatus = 'open' | 'investigating' | 'identified' | 'monitoring' | 'resolved' | 'closed' | 'cancelled';
export type IncidentSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type IncidentService =
  | 'api' | 'database' | 'frontend' | 'websocket' | 'email' | 'backup'
  | 'payment' | 'storage' | 'cloudflare' | 'vercel' | 'support' | 'security' | 'tenant' | 'unknown';

@Entity('incidents')
@Index(['status'])
@Index(['severity'])
@Index(['service'])
@Index(['createdAt'])
@Index(['detectedAt'])
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 20, default: 'medium' })
  severity: IncidentSeverity;

  @Column({ type: 'varchar', length: 20, default: 'open' })
  status: IncidentStatus;

  @Column({ type: 'varchar', length: 50, default: 'unknown' })
  service: IncidentService;

  @Column({ type: 'varchar', length: 50, nullable: true })
  source: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'source_id' })
  sourceId: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'started_at' })
  startedAt: Date | null;

  @Column({ type: 'timestamp', default: () => 'NOW()', name: 'detected_at' })
  detectedAt: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'resolved_at' })
  resolvedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'closed_at' })
  closedAt: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'created_by_id' })
  createdById: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'created_by_email' })
  createdByEmail: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'assigned_to_id' })
  assignedToId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'assigned_to_email' })
  assignedToEmail: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @OneToMany(() => IncidentEvent, (e) => e.incident, { cascade: ['insert'] })
  events: IncidentEvent[];

  @OneToMany(() => IncidentAffectedTenant, (a) => a.incident, { cascade: ['insert'] })
  affectedTenants: IncidentAffectedTenant[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
