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
export type ImpactScope =
  | 'GLOBAL' | 'MULTI_TENANT' | 'SINGLE_TENANT' | 'SINGLE_FEATURE' | 'SINGLE_ROUTE'
  | 'INFRASTRUCTURE' | 'FRONTEND_ONLY' | 'BACKEND_ONLY' | 'DEPLOY_RELATED'
  | 'BACKUP_ONLY' | 'PAYMENT_ONLY' | 'WEBSOCKET_ONLY' | 'UNKNOWN';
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

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'source_id' })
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

  @Column({ name: 'is_public', type: 'boolean', default: false })
  isPublic: boolean;

  @Column({ name: 'public_title', type: 'varchar', length: 255, nullable: true })
  publicTitle: string | null;

  @Column({ name: 'public_message', type: 'text', nullable: true })
  publicMessage: string | null;

  @Column({ name: 'public_status', type: 'varchar', length: 30, nullable: true })
  publicStatus: string | null;

  @Column({ name: 'public_started_at', type: 'timestamptz', nullable: true })
  publicStartedAt: Date | null;

  @Column({ name: 'public_resolved_at', type: 'timestamptz', nullable: true })
  publicResolvedAt: Date | null;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ name: 'published_by_email', type: 'varchar', length: 255, nullable: true })
  publishedByEmail: string | null;

  @Column({ name: 'runbook_slug', type: 'varchar', length: 128, nullable: true })
  runbookSlug: string | null;

  @Column({ name: 'recommended_action', type: 'text', nullable: true })
  recommendedAction: string | null;

  @Column({ name: 'impact_scope', type: 'varchar', length: 50, nullable: true })
  impactScope: ImpactScope | null;

  @Column({ name: 'affected_routes', type: 'jsonb', nullable: true })
  affectedRoutes: string[] | null;

  @Column({ name: 'affected_services', type: 'jsonb', nullable: true })
  affectedServices: string[] | null;

  @Column({ name: 'first_seen_release', type: 'varchar', length: 128, nullable: true })
  firstSeenRelease: string | null;

  @Column({ name: 'active_color', type: 'varchar', length: 32, nullable: true })
  activeColor: string | null;

  @Column({ name: 'active_commit', type: 'varchar', length: 64, nullable: true })
  activeCommit: string | null;

  @Column({ name: 'acknowledged_at', type: 'timestamptz', nullable: true })
  acknowledgedAt: Date | null;

  @Column({ name: 'acknowledged_by', type: 'varchar', length: 255, nullable: true })
  acknowledgedBy: string | null;

  @OneToMany(() => IncidentEvent, (e) => e.incident, { cascade: ['insert'] })
  events: IncidentEvent[];

  @OneToMany(() => IncidentAffectedTenant, (a) => a.incident, { cascade: ['insert'] })
  affectedTenants: IncidentAffectedTenant[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
