import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Index,
  JoinColumn,
} from 'typeorm';
import { Funcionario } from '../../funcionario/entities/funcionario.entity';
import { TenantAwareEntity } from '../../../common/tenant/entities/tenant-aware.entity';

export enum AuditAction {
  CREATE = 'CREATE',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
  LOGIN = 'LOGIN',
  LOGOUT = 'LOGOUT',
  LOGIN_FAILED = 'LOGIN_FAILED',
  PASSWORD_CHANGE = 'PASSWORD_CHANGE',
  PERMISSION_CHANGE = 'PERMISSION_CHANGE',
  EXPORT = 'EXPORT',
  IMPORT = 'IMPORT',
  ACCESS_DENIED = 'ACCESS_DENIED',

  // Super Admin — ações críticas
  TENANT_SUSPENDED = 'TENANT_SUSPENDED',
  TENANT_REACTIVATED = 'TENANT_REACTIVATED',
  TENANT_PLAN_CHANGED = 'TENANT_PLAN_CHANGED',
  TENANT_SOFT_DELETED = 'TENANT_SOFT_DELETED',
  TENANT_HARD_DELETE_REQUESTED = 'TENANT_HARD_DELETE_REQUESTED',
  TENANT_HARD_DELETED = 'TENANT_HARD_DELETED',
  TENANT_HARD_DELETE_BLOCKED = 'TENANT_HARD_DELETE_BLOCKED',
  TENANT_HARD_DELETE_FAILED = 'TENANT_HARD_DELETE_FAILED',
  TENANT_UPDATED = 'TENANT_UPDATED',
  EMPRESA_UPDATED = 'EMPRESA_UPDATED',
  ADMIN_PASSWORD_RESET = 'ADMIN_PASSWORD_RESET',
  PASSWORD_LINK_GENERATED = 'PASSWORD_LINK_GENERATED',
  WELCOME_EMAIL_RESENT = 'WELCOME_EMAIL_RESENT',
  PAYMENT_GATEWAY_UPDATED = 'PAYMENT_GATEWAY_UPDATED',

  // Etapa 5 — novos valores
  TENANT_CREATED = 'TENANT_CREATED',
  PLAN_CREATED = 'PLAN_CREATED',
  PLAN_UPDATED = 'PLAN_UPDATED',
  PLAN_DEACTIVATED = 'PLAN_DEACTIVATED',
  PLAN_FEATURE_CHANGED = 'PLAN_FEATURE_CHANGED',
  SUPPORT_TICKET_STATUS_CHANGED = 'SUPPORT_TICKET_STATUS_CHANGED',
  SUPPORT_TICKET_INTERNAL_COMMENT = 'SUPPORT_TICKET_INTERNAL_COMMENT',
  CLIENT_ERROR_LINKED = 'CLIENT_ERROR_LINKED',
  MANUAL_TIMELINE_NOTE = 'MANUAL_TIMELINE_NOTE',

  // Etapa 7 — Backup Monitor
  BACKUP_SCAN_REQUESTED = 'BACKUP_SCAN_REQUESTED',
  BACKUP_FILE_VALIDATED = 'BACKUP_FILE_VALIDATED',
  BACKUP_CREATED = 'BACKUP_CREATED',

  // Etapa 8 — Pagamentos SaaS
  PAYMENT_WEBHOOK_INVALID = 'PAYMENT_WEBHOOK_INVALID',
  PAYMENT_WEBHOOK_PROCESSED = 'PAYMENT_WEBHOOK_PROCESSED',
  SUBSCRIPTION_ACTIVATED = 'SUBSCRIPTION_ACTIVATED',
  SUBSCRIPTION_CANCELLED = 'SUBSCRIPTION_CANCELLED',

  // Etapa 9 — SLA e Notificações de Suporte
  SUPPORT_SLA_ASSIGNED = 'SUPPORT_SLA_ASSIGNED',
  SUPPORT_FIRST_RESPONSE_MET = 'SUPPORT_FIRST_RESPONSE_MET',
  SUPPORT_FIRST_RESPONSE_BREACHED = 'SUPPORT_FIRST_RESPONSE_BREACHED',
  SUPPORT_RESOLUTION_MET = 'SUPPORT_RESOLUTION_MET',
  SUPPORT_RESOLUTION_BREACHED = 'SUPPORT_RESOLUTION_BREACHED',
  SUPPORT_NOTIFICATION_SENT = 'SUPPORT_NOTIFICATION_SENT',
  SUPPORT_TICKET_PRIORITY_BOOSTED = 'SUPPORT_TICKET_PRIORITY_BOOSTED',

  // Etapa 6 — Incidents
  INCIDENT_CREATED = 'INCIDENT_CREATED',
  INCIDENT_UPDATED = 'INCIDENT_UPDATED',
  INCIDENT_RESOLVED = 'INCIDENT_RESOLVED',
  INCIDENT_CLOSED = 'INCIDENT_CLOSED',
  INCIDENT_EVENT_ADDED = 'INCIDENT_EVENT_ADDED',
  INCIDENT_AFFECTED_TENANT_ADDED = 'INCIDENT_AFFECTED_TENANT_ADDED',
  INCIDENT_AFFECTED_TENANT_REMOVED = 'INCIDENT_AFFECTED_TENANT_REMOVED',
  INCIDENT_PUBLISHED = 'INCIDENT_PUBLISHED',
  INCIDENT_UNPUBLISHED = 'INCIDENT_UNPUBLISHED',
  INCIDENT_PUBLIC_UPDATED = 'INCIDENT_PUBLIC_UPDATED',

  // Backup Restore Test
  BACKUP_RESTORE_TEST_STARTED = 'BACKUP_RESTORE_TEST_STARTED',
  BACKUP_RESTORE_TEST_PASSED = 'BACKUP_RESTORE_TEST_PASSED',
  BACKUP_RESTORE_TEST_FAILED = 'BACKUP_RESTORE_TEST_FAILED',

  // Fase 3 — Suporte com Anexos
  SUPPORT_ATTACHMENT_UPLOADED = 'SUPPORT_ATTACHMENT_UPLOADED',
  SUPPORT_ATTACHMENT_DELETED = 'SUPPORT_ATTACHMENT_DELETED',
  SUPPORT_ATTACHMENT_UPLOAD_BLOCKED = 'SUPPORT_ATTACHMENT_UPLOAD_BLOCKED',

  // ZD4.2 — Eventos Operacionais
  DEPLOY_EXECUTED = 'DEPLOY_EXECUTED',
  DEPLOY_FAILED = 'DEPLOY_FAILED',
  ROLLBACK_EXECUTED = 'ROLLBACK_EXECUTED',
  ROLLBACK_FAILED = 'ROLLBACK_FAILED',
  KILL_SWITCH_CHANGED = 'KILL_SWITCH_CHANGED',
  SMOKE_PASSED = 'SMOKE_PASSED',
  SMOKE_FAILED = 'SMOKE_FAILED',

  // ZD4.5 — Isolamento, ACK e conversão
  INCIDENT_ACKNOWLEDGED = 'INCIDENT_ACKNOWLEDGED',
  CLIENT_ERROR_CONVERTED_TO_INCIDENT = 'CLIENT_ERROR_CONVERTED_TO_INCIDENT',

  // ZD4.6 — Webhooks Externos
  GITHUB_ACTIONS_WEBHOOK = 'GITHUB_ACTIONS_WEBHOOK',
  SENTRY_WEBHOOK_RECEIVED = 'SENTRY_WEBHOOK_RECEIVED',
  UPTIME_MONITOR_DOWN = 'UPTIME_MONITOR_DOWN',
  UPTIME_MONITOR_RECOVERED = 'UPTIME_MONITOR_RECOVERED',
  SYNTHETIC_CHECK_FAILED = 'SYNTHETIC_CHECK_FAILED',
  SYNTHETIC_CHECK_PASSED = 'SYNTHETIC_CHECK_PASSED',
}

@Entity('audit_logs')
@Index(['funcionario', 'createdAt'])
@Index(['entityName', 'entityId'])
@Index(['action', 'createdAt'])
@Index(['createdAt'])
export class AuditLog extends TenantAwareEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Funcionario, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'funcionarioId' })
  funcionario: Funcionario;

  @Column({ type: 'varchar', length: 255, nullable: true })
  funcionarioEmail: string;

  @Column({
    type: 'enum',
    enum: AuditAction,
  })
  action: AuditAction;

  @Column({ type: 'varchar', length: 100 })
  entityName: string;

  @Column({ type: 'uuid', nullable: true })
  entityId: string;

  @Column({ type: 'jsonb', nullable: true })
  oldData: any;

  @Column({ type: 'jsonb', nullable: true })
  newData: any;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string;

  @Column({ type: 'text', nullable: true })
  userAgent: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  endpoint: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  method: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'text', nullable: true })
  reason: string;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'actor_id' })
  actorId: string;

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'request_id' })
  requestId: string;

  @Column({ type: 'varchar', length: 32, nullable: true, default: 'info' })
  severity: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  source: string;

  @CreateDateColumn()
  createdAt: Date;

}
