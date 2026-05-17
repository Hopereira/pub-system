import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Status do tenant
 */
export enum TenantStatus {
  ATIVO = 'ATIVO',
  INATIVO = 'INATIVO',
  SUSPENSO = 'SUSPENSO',
  TRIAL = 'TRIAL',
}

/**
 * Tipo de lifecycle do tenant.
 * NORMAL: tenant regular (cliente real ou trial).
 * DEMO_INTERNAL: tenant de demonstração interna da plataforma —
 *   protegido contra suspensão, soft delete e hard delete automático.
 *   billing_enabled = false, auto_suspend_enabled = false, auto_delete_enabled = false.
 */
export enum LifecycleType {
  NORMAL = 'NORMAL',
  DEMO_INTERNAL = 'DEMO_INTERNAL',
}

/**
 * Plano de assinatura do tenant
 */
export enum TenantPlano {
  FREE = 'FREE',
  BASIC = 'BASIC',
  PRO = 'PRO',
  ENTERPRISE = 'ENTERPRISE',
}

/**
 * Configurações específicas do tenant
 */
export interface TenantConfig {
  maxUsuarios?: number;
  maxMesas?: number;
  maxProdutos?: number;
  modulosAtivos?: string[];
  corPrimaria?: string;
  logoUrl?: string;
  paymentGateways?: {
    picpay?: { enabled: boolean; apiKey?: string };
    mercadopago?: { enabled: boolean; accessToken?: string };
    stripe?: { enabled: boolean; secretKey?: string };
  };
}

/**
 * Entidade Tenant - Representa um bar/restaurante na plataforma SaaS
 * 
 * Esta é a tabela central do multi-tenancy. Todos os dados operacionais
 * são vinculados a um tenant através da coluna tenant_id.
 */
@Entity('tenants')
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 255 })
  nome: string;

  @Index('idx_tenants_slug', { unique: true })
  @Column({ unique: true, length: 100 })
  slug: string;

  @Column({ nullable: true, length: 18 })
  cnpj: string;

  @Index('idx_tenants_status')
  @Column({
    type: 'enum',
    enum: TenantStatus,
    default: TenantStatus.ATIVO,
  })
  status: TenantStatus;

  @Column({
    type: 'enum',
    enum: TenantPlano,
    default: TenantPlano.FREE,
  })
  plano: TenantPlano;

  @Column({ type: 'jsonb', nullable: true })
  config: TenantConfig;

  @Column({ name: 'onboarding_step', nullable: true, length: 30 })
  onboardingStep: string;

  @Column({ name: 'email_status', nullable: true, length: 30, default: 'PENDING' })
  emailStatus: string;

  @Column({ name: 'email_sent_at', type: 'timestamp', nullable: true })
  emailSentAt: Date;

  @Index('idx_tenants_lifecycle_type')
  @Column({
    name: 'lifecycle_type',
    type: 'enum',
    enum: LifecycleType,
    enumName: 'tenant_lifecycle_type_enum',
    default: LifecycleType.NORMAL,
  })
  lifecycleType: LifecycleType;

  @Column({ name: 'trial_ends_at', type: 'timestamptz', nullable: true })
  trialEndsAt: Date | null;

  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt: Date | null;

  @Column({ name: 'suspension_reason', type: 'varchar', length: 500, nullable: true })
  suspensionReason: string | null;

  @Column({ name: 'deletion_notice_sent_at', type: 'timestamptz', nullable: true })
  deletionNoticeSentAt: Date | null;

  @Column({ name: 'scheduled_deletion_at', type: 'timestamptz', nullable: true })
  scheduledDeletionAt: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'billing_enabled', type: 'boolean', default: true })
  billingEnabled: boolean;

  @Column({ name: 'auto_suspend_enabled', type: 'boolean', default: true })
  autoSuspendEnabled: boolean;

  @Column({ name: 'auto_delete_enabled', type: 'boolean', default: false })
  autoDeleteEnabled: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /**
   * Verifica se o tenant está ativo (ATIVO, TRIAL ou DEMO_INTERNAL)
   */
  isAtivo(): boolean {
    return this.status === TenantStatus.ATIVO || this.status === TenantStatus.TRIAL;
  }

  /**
   * Verifica se o tenant é demo interno (não pode ser suspenso/deletado automaticamente)
   */
  isDemoInternal(): boolean {
    return this.lifecycleType === LifecycleType.DEMO_INTERNAL;
  }

  /**
   * Verifica se o trial expirou
   */
  isTrialExpired(): boolean {
    if (this.status !== TenantStatus.TRIAL) return false;
    if (!this.trialEndsAt) return false;
    return new Date() > this.trialEndsAt;
  }

  /**
   * Verifica se o tenant pode usar determinado módulo
   */
  hasModulo(modulo: string): boolean {
    if (!this.config?.modulosAtivos) return true;
    return this.config.modulosAtivos.includes(modulo);
  }
}
