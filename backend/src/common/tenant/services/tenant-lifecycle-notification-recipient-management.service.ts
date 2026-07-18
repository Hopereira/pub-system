import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../../modulos/audit/audit.service';
import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { recipientEligibilityIssue } from './tenant-lifecycle-notification-recipient-eligibility.policy';

type ContactRole = 'BILLING_CONTACT' | 'SECURITY_CONTACT';
type RecipientRole = 'PRIMARY_OWNER' | ContactRole;
export interface RecipientManagementActor { id: string; cargo: string; requestId?: string; }
export interface AssignRecipientInput { tenantId: string; funcionarioId: string; role: ContactRole; idempotencyKey: string; }
export interface RevokeRecipientInput { tenantId: string; recipientAssignmentId: string; expectedRole: RecipientRole; idempotencyKey: string; }
export interface TransferPrimaryOwnerInput { tenantId: string; newFuncionarioId: string; expectedCurrentOwnerAssignmentId?: string | null; confirmation: 'TRANSFER_PRIMARY_OWNER'; idempotencyKey: string; }
export interface RecipientMutationResult { status: 'ASSIGNED' | 'REVOKED'; tenantId: string; assignmentId: string; role: RecipientRole; funcionarioId: string; readiness: 'CONFIGURED_VALID'; }
export interface PrimaryOwnerTransferResult { status: 'TRANSFERRED'; tenantId: string; previousOwnerAssignmentId: string | null; newOwnerAssignmentId: string; readiness: 'CONFIGURED_VALID'; }

@Injectable()
export class TenantLifecycleNotificationRecipientManagementService {
  // test-only: integration specs set this through `as any` to prove transaction rollback.
  private testAfterPrimaryOwnerRevoked?: () => Promise<void>;
  constructor(private readonly dataSource: DataSource, private readonly audit: AuditService) {}

  async assignRecipient(input: AssignRecipientInput, actor: RecipientManagementActor): Promise<RecipientMutationResult> {
    this.assertSuperAdmin(actor);
    if (!(['BILLING_CONTACT', 'SECURITY_CONTACT'] as string[]).includes(input.role)) throw new BadRequestException({ code: 'RECIPIENT_ROLE_NOT_ALLOWED' });
    const result = await this.runIdempotent('ASSIGN_RECIPIENT', input, actor, async (manager, operationId) => {
      await this.lockTenant(manager, input.tenantId); await this.validateEmployee(manager, input.tenantId, input.funcionarioId, input.role);
      const existing = await manager.query(`SELECT id, is_active FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role=$2 AND funcionario_id=$3 FOR UPDATE`, [input.tenantId, input.role, input.funcionarioId]);
      let assignmentId: string; let changed = false;
      if (existing[0]) { assignmentId = existing[0].id; if (!existing[0].is_active) { await manager.query(`UPDATE tenant_lifecycle_notification_recipients SET is_active=true, assigned_at=CURRENT_TIMESTAMP, assigned_by=$2, revoked_at=NULL, revoked_by=NULL WHERE id=$1`, [assignmentId, actor.id]); changed = true; } }
      else { const rows = await manager.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id, is_active, assigned_by) VALUES ($1,$2,$3,true,$4) RETURNING id`, [input.tenantId, input.role, input.funcionarioId, actor.id]); assignmentId = rows[0].id; changed = true; }
      const response: RecipientMutationResult = { status: 'ASSIGNED', tenantId: input.tenantId, assignmentId, role: input.role, funcionarioId: input.funcionarioId, readiness: 'CONFIGURED_VALID' };
      if (changed) await this.timeline(manager, operationId, input.tenantId, 'tenant_notification_recipient_assigned', actor, { recipientAssignmentId: assignmentId, role: input.role, funcionarioId: input.funcionarioId, actorId: actor.id, source: 'SUPER_ADMIN' });
      return response;
    });
    this.auditBestEffort('RECIPIENT_ASSIGNED', result, actor); return result;
  }

  async revokeRecipient(input: RevokeRecipientInput, actor: RecipientManagementActor): Promise<RecipientMutationResult> {
    this.assertSuperAdmin(actor);
    const result = await this.runIdempotent('REVOKE_RECIPIENT', input, actor, async (manager, operationId) => {
      await this.lockTenant(manager, input.tenantId);
      const rows = await manager.query(`SELECT id, role, funcionario_id, is_active FROM tenant_lifecycle_notification_recipients WHERE id=$1 AND tenant_id=$2 FOR UPDATE`, [input.recipientAssignmentId, input.tenantId]);
      const assignment = rows[0]; if (!assignment) throw new NotFoundException({ code: 'RECIPIENT_ASSIGNMENT_NOT_FOUND' });
      if (assignment.role !== input.expectedRole) throw new ConflictException({ code: 'RECIPIENT_TENANT_MISMATCH' });
      if (assignment.is_active) { await manager.query(`UPDATE tenant_lifecycle_notification_recipients SET is_active=false, revoked_at=CURRENT_TIMESTAMP, revoked_by=$2 WHERE id=$1`, [assignment.id, actor.id]); await this.timeline(manager, operationId, input.tenantId, 'tenant_notification_recipient_revoked', actor, { recipientAssignmentId: assignment.id, role: assignment.role, funcionarioId: assignment.funcionario_id, actorId: actor.id, source: 'SUPER_ADMIN' }); }
      return { status: 'REVOKED', tenantId: input.tenantId, assignmentId: assignment.id, role: assignment.role, funcionarioId: assignment.funcionario_id, readiness: 'CONFIGURED_VALID' } as RecipientMutationResult;
    }); this.auditBestEffort('RECIPIENT_REVOKED', result, actor); return result;
  }

  async transferPrimaryOwner(input: TransferPrimaryOwnerInput, actor: RecipientManagementActor): Promise<PrimaryOwnerTransferResult> {
    this.assertSuperAdmin(actor);
    if (input.confirmation !== 'TRANSFER_PRIMARY_OWNER') throw new BadRequestException({ code: 'PRIMARY_OWNER_TRANSFER_CONFIRMATION_REQUIRED' });
    const result = await this.runIdempotent('TRANSFER_PRIMARY_OWNER', input, actor, async (manager, operationId) => {
      await this.lockTenant(manager, input.tenantId); await this.validateEmployee(manager, input.tenantId, input.newFuncionarioId, TenantNotificationRecipientRole.PRIMARY_OWNER);
      const owners = await manager.query(`SELECT id, funcionario_id FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND is_active=true FOR UPDATE`, [input.tenantId]);
      const current = owners[0] ?? null;
      if (input.expectedCurrentOwnerAssignmentId !== undefined && (current?.id ?? null) !== input.expectedCurrentOwnerAssignmentId) throw new ConflictException({ code: 'PRIMARY_OWNER_EXPECTATION_MISMATCH' });
      if (current?.funcionario_id === input.newFuncionarioId) return { status: 'TRANSFERRED', tenantId: input.tenantId, previousOwnerAssignmentId: current.id, newOwnerAssignmentId: current.id, readiness: 'CONFIGURED_VALID' } as PrimaryOwnerTransferResult;
      if (current) { await manager.query(`UPDATE tenant_lifecycle_notification_recipients SET is_active=false, revoked_at=CURRENT_TIMESTAMP, revoked_by=$2 WHERE id=$1`, [current.id, actor.id]); await this.testAfterPrimaryOwnerRevoked?.(); }
      const historical = await manager.query(`SELECT id FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND funcionario_id=$2 FOR UPDATE`, [input.tenantId, input.newFuncionarioId]);
      let newOwnerAssignmentId: string;
      if (historical[0]) { newOwnerAssignmentId = historical[0].id; await manager.query(`UPDATE tenant_lifecycle_notification_recipients SET is_active=true, assigned_at=CURRENT_TIMESTAMP, assigned_by=$2, revoked_at=NULL, revoked_by=NULL WHERE id=$1`, [newOwnerAssignmentId, actor.id]); }
      else { const inserted = await manager.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id, is_active, assigned_by) VALUES ($1,'PRIMARY_OWNER',$2,true,$3) RETURNING id`, [input.tenantId, input.newFuncionarioId, actor.id]); newOwnerAssignmentId = inserted[0].id; }
      const response: PrimaryOwnerTransferResult = { status: 'TRANSFERRED', tenantId: input.tenantId, previousOwnerAssignmentId: current?.id ?? null, newOwnerAssignmentId, readiness: 'CONFIGURED_VALID' };
      await this.timeline(manager, operationId, input.tenantId, 'tenant_primary_owner_transferred', actor, { previousOwnerAssignmentId: current?.id ?? null, newOwnerAssignmentId, funcionarioId: input.newFuncionarioId, actorId: actor.id, source: 'SUPER_ADMIN' }); return response;
    }); this.auditBestEffort('PRIMARY_OWNER_TRANSFERRED', result, actor); return result;
  }

  private async runIdempotent<T>(operation: string, input: object, actor: RecipientManagementActor, mutation: (manager: EntityManager, operationId: string) => Promise<T>): Promise<T> {
    const key = (input as any).idempotencyKey; const keyHash = this.hash(key); const fingerprint = this.hash(this.canonicalize({ operation, ...input, idempotencyKey: undefined }));
    return this.dataSource.transaction(async (manager) => {
      await this.lockTenant(manager, (input as any).tenantId);
      const inserted = await manager.query(`INSERT INTO tenant_lifecycle_notification_recipient_operations (actor_id, tenant_id, operation, idempotency_key_hash, request_fingerprint, status) VALUES ($1,$2,$3,$4,$5,'PENDING') ON CONFLICT (actor_id,operation,idempotency_key_hash) DO NOTHING RETURNING id`, [actor.id, (input as any).tenantId, operation, keyHash, fingerprint]);
      if (!inserted[0]) { const [existing] = await manager.query(`SELECT id, request_fingerprint, result_snapshot FROM tenant_lifecycle_notification_recipient_operations WHERE actor_id=$1 AND operation=$2 AND idempotency_key_hash=$3 FOR UPDATE`, [actor.id, operation, keyHash]); if (existing.request_fingerprint !== fingerprint) throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' }); return existing.result_snapshot as T; }
      const result = await mutation(manager, inserted[0].id); await manager.query(`UPDATE tenant_lifecycle_notification_recipient_operations SET status='COMPLETED', result_snapshot=$2 WHERE id=$1`, [inserted[0].id, result]); return result;
    });
  }
  private async lockTenant(manager: EntityManager, tenantId: string) { const rows = await manager.query(`SELECT id FROM tenants WHERE id=$1 FOR UPDATE`, [tenantId]); if (!rows[0]) throw new NotFoundException({ code: 'TENANT_NOT_FOUND' }); }
  private assertSuperAdmin(actor: RecipientManagementActor) { if (actor.cargo !== 'SUPER_ADMIN') throw new ForbiddenException({ code: 'SUPER_ADMIN_REQUIRED' }); }
  private async validateEmployee(manager: EntityManager, tenantId: string, funcionarioId: string, role: TenantNotificationRecipientRole | ContactRole) { const [employee] = await manager.query(`SELECT id, tenant_id, cargo, status, email FROM funcionarios WHERE id=$1`, [funcionarioId]); if (!employee || employee.tenant_id !== tenantId) throw new BadRequestException({ code: 'RECIPIENT_TENANT_MISMATCH' }); const issue = recipientEligibilityIssue(employee, role as TenantNotificationRecipientRole); if (issue) throw new BadRequestException({ code: issue }); }
  private async timeline(manager: EntityManager, operationId: string, tenantId: string, type: string, actor: RecipientManagementActor, metadata: Record<string, unknown>) { await manager.query(`INSERT INTO tenant_timeline_events (tenant_id,type,severity,title,actor_type,actor_id,source,source_id,request_id,metadata) VALUES ($1,$2,'info',$3,'SUPER_ADMIN',$4,'TENANT_RECIPIENT_MANAGEMENT',$5,$6,$7) ON CONFLICT (source,source_id) WHERE source='TENANT_RECIPIENT_MANAGEMENT' DO NOTHING`, [tenantId, type, type, actor.id, operationId, actor.requestId ?? null, metadata]); }
  private auditBestEffort(operation: string, result: any, actor: RecipientManagementActor) { void this.audit.log({ action: 'UPDATE' as any, entityName: 'tenant_lifecycle_notification_recipient', entityId: result.assignmentId ?? result.newOwnerAssignmentId, tenantId: result.tenantId, actorId: actor.id, requestId: actor.requestId, source: 'SUPER_ADMIN', newData: { operation, role: result.role ?? 'PRIMARY_OWNER', assignmentId: result.assignmentId ?? result.newOwnerAssignmentId } } as any); }
  private hash(value: string) { return createHash('sha256').update(value, 'utf8').digest('hex'); }
  private canonicalize(value: unknown): string { if (Array.isArray(value)) return `[${value.map((item) => this.canonicalize(item)).join(',')}]`; if (value && typeof value === 'object') return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${this.canonicalize((value as any)[key])}`).join(',')}}`; return JSON.stringify(value); }
}
