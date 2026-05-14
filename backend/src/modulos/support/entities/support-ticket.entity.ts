import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  OneToMany,
} from 'typeorm';
import { SupportTicketComment } from './support-ticket-comment.entity';
import { SupportTicketEvent } from './support-ticket-event.entity';

export const TICKET_STATUSES = [
  'open',
  'triage',
  'in_progress',
  'waiting_customer',
  'waiting_internal',
  'resolved',
  'closed',
  'cancelled',
] as const;

export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;

export const TICKET_CATEGORIES = [
  'login',
  'pedidos',
  'comandas',
  'caixa',
  'pagamento',
  'websocket',
  'cardapio',
  'funcionarios',
  'relatorios',
  'performance',
  'erro_tela',
  'outro',
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

@Entity('support_tickets')
@Index('idx_support_tickets_tenant_id', ['tenantId'])
@Index('idx_support_tickets_status', ['status'])
@Index('idx_support_tickets_priority', ['priority'])
@Index('idx_support_tickets_category', ['category'])
@Index('idx_support_tickets_created_at', ['createdAt'])
export class SupportTicket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'tenant_id', nullable: true })
  tenantId: string | null;

  @Column({ type: 'uuid', name: 'created_by_funcionario_id', nullable: true })
  createdByFuncionarioId: string | null;

  @Column({ type: 'varchar', length: 255, name: 'created_by_email', nullable: true })
  createdByEmail: string | null;

  @Column({ type: 'varchar', length: 255, name: 'created_by_name', nullable: true })
  createdByName: string | null;

  @Column({ type: 'varchar', length: 64 })
  category: string;

  @Column({ type: 'varchar', length: 32, default: 'medium' })
  priority: string;

  @Column({ type: 'varchar', length: 32, default: 'open' })
  status: string;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 32, default: 'tenant' })
  source: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  route: string | null;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  @Column({ type: 'text', name: 'user_agent', nullable: true })
  userAgent: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  browser: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  os: string | null;

  @Column({ type: 'varchar', length: 128, name: 'request_id', nullable: true })
  requestId: string | null;

  @Column({ type: 'varchar', length: 128, name: 'frontend_trace_id', nullable: true })
  frontendTraceId: string | null;

  @Column({ type: 'varchar', length: 32, name: 'plan_code', nullable: true })
  planCode: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ type: 'uuid', name: 'assigned_to_super_admin_id', nullable: true })
  assignedToSuperAdminId: string | null;

  @Column({ type: 'timestamp', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'timestamp', name: 'closed_at', nullable: true })
  closedAt: Date | null;

  // ─── SLA fields ────────────────────────────────────────────────────────────

  @Column({ type: 'varchar', length: 120, name: 'sla_policy', nullable: true })
  slaPolicy: string | null;

  @Column({ type: 'varchar', length: 32, name: 'sla_tier', nullable: true })
  slaTier: string | null;

  @Column({ type: 'timestamp', name: 'first_response_due_at', nullable: true })
  firstResponseDueAt: Date | null;

  @Column({ type: 'timestamp', name: 'resolution_due_at', nullable: true })
  resolutionDueAt: Date | null;

  @Column({ type: 'timestamp', name: 'first_responded_at', nullable: true })
  firstRespondedAt: Date | null;

  @Column({ type: 'varchar', length: 48, name: 'sla_status', default: 'not_started' })
  slaStatus: string;

  @Column({ type: 'timestamp', name: 'sla_breached_at', nullable: true })
  slaBreachedAt: Date | null;

  @Column({ type: 'timestamp', name: 'sla_warning_sent_at', nullable: true })
  slaWarningSentAt: Date | null;

  @Column({ type: 'timestamp', name: 'sla_breach_sent_at', nullable: true })
  slaBreachSentAt: Date | null;

  @Column({ type: 'timestamp', name: 'last_customer_reply_at', nullable: true })
  lastCustomerReplyAt: Date | null;

  @Column({ type: 'timestamp', name: 'last_staff_reply_at', nullable: true })
  lastStaffReplyAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => SupportTicketComment, (c) => c.ticket, { cascade: false })
  comments: SupportTicketComment[];

  @OneToMany(() => SupportTicketEvent, (e) => e.ticket, { cascade: false })
  events: SupportTicketEvent[];
}
