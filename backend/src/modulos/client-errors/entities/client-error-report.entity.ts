import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export const ERROR_SEVERITIES = ['info', 'warning', 'error', 'critical'] as const;
export type ErrorSeverity = (typeof ERROR_SEVERITIES)[number];

export const ERROR_SOURCES = [
  'window.onerror',
  'unhandledrejection',
  'react-error-boundary',
  'api',
  'manual',
] as const;
export type ErrorSource = (typeof ERROR_SOURCES)[number];

@Entity('client_error_reports')
@Index('idx_cer_tenant_id', ['tenantId'])
@Index('idx_cer_support_ticket_id', ['supportTicketId'])
@Index('idx_cer_frontend_trace_id', ['frontendTraceId'])
@Index('idx_cer_severity', ['severity'])
@Index('idx_cer_route', ['route'])
@Index('idx_cer_created_at', ['createdAt'])
@Index('idx_cer_last_seen_at', ['lastSeenAt'])
export class ClientErrorReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null;

  @Column({ name: 'funcionario_id', type: 'uuid', nullable: true })
  funcionarioId: string | null;

  @Column({ name: 'funcionario_email', type: 'varchar', length: 255, nullable: true })
  funcionarioEmail: string | null;

  @Column({ name: 'funcionario_nome', type: 'varchar', length: 255, nullable: true })
  funcionarioNome: string | null;

  @Column({ name: 'role', type: 'varchar', length: 64, nullable: true })
  role: string | null;

  @Column({ name: 'support_ticket_id', type: 'uuid', nullable: true })
  supportTicketId: string | null;

  @Column({ name: 'route', type: 'varchar', length: 512, nullable: true })
  route: string | null;

  @Column({ name: 'url', type: 'text', nullable: true })
  url: string | null;

  @Column({ name: 'message', type: 'text' })
  message: string;

  @Column({ name: 'stack', type: 'text', nullable: true })
  stack: string | null;

  @Column({ name: 'component', type: 'varchar', length: 255, nullable: true })
  component: string | null;

  @Column({ name: 'severity', type: 'varchar', length: 32, default: 'error' })
  severity: ErrorSeverity;

  @Column({ name: 'error_type', type: 'varchar', length: 128, nullable: true })
  errorType: string | null;

  @Column({ name: 'source', type: 'varchar', length: 64, nullable: true })
  source: ErrorSource | null;

  @Column({ name: 'frontend_trace_id', type: 'varchar', length: 128, nullable: true })
  frontendTraceId: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId: string | null;

  @Column({ name: 'api_status_code', type: 'int', nullable: true })
  apiStatusCode: number | null;

  @Column({ name: 'api_url', type: 'text', nullable: true })
  apiUrl: string | null;

  @Column({ name: 'api_method', type: 'varchar', length: 16, nullable: true })
  apiMethod: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @Column({ name: 'browser', type: 'varchar', length: 128, nullable: true })
  browser: string | null;

  @Column({ name: 'os', type: 'varchar', length: 128, nullable: true })
  os: string | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ name: 'occurrence_count', type: 'int', default: 1 })
  occurrenceCount: number;

  @Column({ name: 'first_seen_at', type: 'timestamp' })
  firstSeenAt: Date;

  @Column({ name: 'last_seen_at', type: 'timestamp' })
  lastSeenAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
