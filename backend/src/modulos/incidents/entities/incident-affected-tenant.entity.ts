import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { Incident } from './incident.entity';

@Entity('incident_affected_tenants')
@Unique(['incidentId', 'tenantId'])
@Index(['incidentId'])
@Index(['tenantId'])
export class IncidentAffectedTenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'incident_id' })
  incidentId: string;

  @ManyToOne(() => Incident, (i) => i.affectedTenants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'incident_id' })
  incident: Incident;

  @Column({ type: 'uuid', name: 'tenant_id' })
  tenantId: string;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'tenant_name' })
  tenantName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'tenant_slug' })
  tenantSlug: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  impact: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
