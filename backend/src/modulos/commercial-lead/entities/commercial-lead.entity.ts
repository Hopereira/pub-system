import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum CommercialLeadStatus {
  NEW = 'new',
  CONTACTED = 'contacted',
  QUALIFIED = 'qualified',
  TRIAL_STARTED = 'trial_started',
  CONVERTED = 'converted',
  LOST = 'lost',
  INVALID = 'invalid',
}

export enum LeadPlanInterest {
  FREE = 'FREE',
  BASIC = 'BASIC',
  PRO = 'PRO',
  ENTERPRISE = 'ENTERPRISE',
}

/**
 * CommercialLead — Lead comercial do Pub System.
 *
 * Captura dados de interesse comercial no cadastro público.
 * Visível apenas para SUPER_ADMIN. Nunca exposto para outros tenants.
 * Campos de PII (phone, document, email) são mascarados nos logs.
 */
@Entity('commercial_leads')
export class CommercialLead {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_commercial_leads_tenant_id')
  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null;

  @Column({ name: 'responsible_name', length: 255 })
  responsibleName: string;

  @Column({ name: 'business_name', length: 255 })
  businessName: string;

  @Index('idx_commercial_leads_email')
  @Column({ length: 255 })
  email: string;

  @Index('idx_commercial_leads_phone')
  @Column({ length: 20 })
  phone: string;

  @Column({ length: 20, nullable: true })
  document: string | null;

  @Column({ length: 100, nullable: true })
  city: string | null;

  @Column({ length: 2, nullable: true })
  state: string | null;

  @Index('idx_commercial_leads_plan_interest')
  @Column({
    name: 'plan_interest',
    type: 'enum',
    enum: LeadPlanInterest,
    nullable: true,
  })
  planInterest: LeadPlanInterest | null;

  @Index('idx_commercial_leads_source')
  @Column({ length: 100, nullable: true })
  source: string | null;

  @Column({ length: 100, nullable: true })
  campaign: string | null;

  @Index('idx_commercial_leads_status')
  @Column({
    type: 'enum',
    enum: CommercialLeadStatus,
    default: CommercialLeadStatus.NEW,
  })
  status: CommercialLeadStatus;

  @Column({ name: 'lost_reason', length: 500, nullable: true })
  lostReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'lgpd_consent', type: 'boolean', default: false })
  lgpdConsent: boolean;

  @Column({ name: 'lgpd_consent_at', type: 'timestamptz', nullable: true })
  lgpdConsentAt: Date | null;

  @Column({ name: 'lgpd_consent_version', length: 20, nullable: true })
  lgpdConsentVersion: string | null;

  @Column({ name: 'last_contact_at', type: 'timestamptz', nullable: true })
  lastContactAt: Date | null;

  @Column({ name: 'converted_at', type: 'timestamptz', nullable: true })
  convertedAt: Date | null;

  @Index('idx_commercial_leads_status_created_at')
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
