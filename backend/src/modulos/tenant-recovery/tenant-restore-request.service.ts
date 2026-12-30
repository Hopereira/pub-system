import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { Optional } from '@nestjs/common';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { TenantRecoveryRestoreExecutor } from './tenant-recovery-restore-executor.service';
import { TenantRecoveryRuntimeReadiness } from './tenant-recovery-runtime-readiness.service';

const allowed: Record<string, readonly string[]> = {
  REQUESTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['RESTORE_FAILED'],
  RESTORE_FAILED: [], REJECTED: [], CANCELLED: [], RESTORED: [],
};

@Injectable()
export class TenantRestoreRequestService {
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Optional() private readonly restoreExecutor?: TenantRecoveryRestoreExecutor,
    @Optional() private readonly points?: TenantRecoveryPointService,
    @Optional() private readonly runtimeReadiness?: TenantRecoveryRuntimeReadiness) {}

  executionStatus(): { enabled: boolean; status: 'DISABLED' | 'UNAVAILABLE' | 'READY'; reason: string | null } {
    const enabled = process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED === 'true';
    if (!enabled) return { enabled: false, status: 'DISABLED', reason: 'Restore automático está desativado por configuração.' };
    if (!this.restoreExecutor || !this.points) return { enabled: false, status: 'UNAVAILABLE', reason: 'Executor de restore não está registrado.' };
    if (!this.runtimeReadiness?.isReady()) return { enabled: false, status: 'UNAVAILABLE', reason: 'Preflight da identidade PostgreSQL e do armazenamento protegido não foi concluído.' };
    const configured = Boolean(process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim()
      && process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME?.trim()
      && process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD);
    if (!configured) return { enabled: false, status: 'UNAVAILABLE', reason: 'Identidade PostgreSQL dedicada não está configurada.' };
    return { enabled: true, status: 'READY', reason: null };
  }

  async create(tenantId: string, pointId: string, actorId: string, reason: string) {
    if (!reason?.trim() || reason.length > 1000) throw new BadRequestException('Informe um motivo válido.');
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      const plan = await m.query(`SELECT p.limits->'backupPolicy' AS policy FROM public.tenants t JOIN public.plans p ON upper(p.code)=upper(t.plano) WHERE t.id=$1::uuid`, [tenantId]);
      if (!plan[0]?.policy || plan[0].policy.restoreRequestEnabled !== true) throw new BadRequestException('Solicitação de restore indisponível no plano.');
      const point = await m.query(`SELECT id FROM public.tenant_recovery_points WHERE id=$1::uuid AND tenant_id=$2::uuid AND state='READY'`, [pointId, tenantId]);
      if (!point.length) throw new BadRequestException('Recovery point não pertence ao tenant ou não está READY.');
      const rows = await m.query(`INSERT INTO public.tenant_restore_requests(tenant_id,recovery_point_id,requested_by_id,reason,history) VALUES($1::uuid,$2::uuid,$3::uuid,$4,jsonb_build_array(jsonb_build_object('status','REQUESTED','actorId',$3,'at',now()))) RETURNING *`, [tenantId, pointId, actorId, reason.trim()]);
      return rows[0];
    });
  }

  async list(tenantId: string) {
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      return m.query('SELECT * FROM public.tenant_restore_requests WHERE tenant_id=$1::uuid ORDER BY created_at DESC', [tenantId]);
    });
  }

  async transition(tenantId: string, id: string, status: string, actorId: string, result?: Record<string, unknown>, actorEmail?: string) {
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      const rows = await m.query('SELECT * FROM public.tenant_restore_requests WHERE id=$1::uuid AND tenant_id=$2::uuid FOR UPDATE', [id, tenantId]);
      const request = rows[0];
      if (!request) throw new NotFoundException('Solicitação não encontrada.');
      if (!allowed[request.status]?.includes(status)) throw new BadRequestException('Transição de estado inválida.');
      const executionAuthorized = status === 'APPROVED' && this.executionStatus().status === 'READY';
      if (status === 'APPROVED' && executionAuthorized && !/^\S+@\S+\.\S+$/.test(actorEmail ?? '')) throw new BadRequestException('Identidade de auditoria do aprovador indisponível.');
      const updated = await m.query(`UPDATE public.tenant_restore_requests SET status=$3,status_actor_id=$4::uuid,status_changed_at=now(),result=$5::jsonb,execution_authorized=$6,execution_actor_email=$7,history=history||jsonb_build_array(jsonb_build_object('status',$3,'actorId',$4,'at',now(),'result',$5::jsonb)),updated_at=now() WHERE id=$1::uuid AND tenant_id=$2::uuid RETURNING *`, [id, tenantId, status, actorId, JSON.stringify(result ?? null), executionAuthorized, executionAuthorized ? actorEmail!.trim() : null]);
      return updated[0];
    });
  }

  /** Atomically claims one approved request. Expired claims become ambiguous and are never replayed. */
  async claimNext(tenantId: string, requestId: string, leaseMs = 86_400_000): Promise<Record<string, unknown> | null> {
    if (this.executionStatus().status !== 'READY') return null;
    const claimId = randomUUID();
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      const rows = await m.query(`WITH candidate AS (
        SELECT id FROM public.tenant_restore_requests
         WHERE tenant_id=$3::uuid AND id=$4::uuid AND status='APPROVED' AND execution_authorized=true
           AND execution_claim_id IS NULL AND execution_outcome_unknown=false
           AND nullif(btrim(execution_actor_email),'') IS NOT NULL AND status_actor_id IS NOT NULL
         ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE public.tenant_restore_requests r
           SET execution_claim_id=$1::uuid, execution_lease_until=now()+($2::int * interval '1 millisecond'),
               execution_started_at=now(), execution_attempts=execution_attempts+1, updated_at=now()
          FROM candidate c WHERE r.id=c.id
          RETURNING r.execution_claim_id::text, r.id::text, r.tenant_id::text, r.recovery_point_id::text, r.reason,
                    r.requested_by_id::text, r.status_actor_id::text, r.execution_actor_email`, [claimId, leaseMs, tenantId, requestId]);
      return rows[0] ?? null;
    });
  }

  async executeApprovedRequest(tenantId: string, requestId: string): Promise<Record<string, unknown>> {
    if (!this.restoreExecutor || !this.points || this.executionStatus().status !== 'READY') {
      throw new BadRequestException('Restore execution is unavailable.');
    }
    const claim = await this.claimNext(tenantId, requestId);
    if (!claim) throw new BadRequestException('Request is not approved, eligible, or already claimed.');
    const claimId = String(claim.execution_claim_id);
    let restoreCompleted = false;
    try {
      const expectedSchemaVersion = await this.points.getCurrentSchemaVersion();
      const result = await this.restoreExecutor.execute({
        tenantId,
        recoveryPointId: String(claim.recovery_point_id),
        expectedSchemaVersion,
        confirmation: `RESTORE ${tenantId} ${String(claim.recovery_point_id)}`,
        reason: String(claim.reason),
        actor: { id: String(claim.status_actor_id), email: String(claim.execution_actor_email), cargo: 'SUPER_ADMIN' },
      });
      restoreCompleted = true;
      await this.db.transaction(async (m) => {
        await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
        await m.query(`UPDATE public.tenant_restore_requests SET status='RESTORED',status_changed_at=now(),execution_completed_at=now(),execution_lease_until=NULL,result=$3::jsonb,
          history=history||jsonb_build_array(jsonb_build_object('status','RESTORED','actorId',status_actor_id,'at',now(),'result',$3::jsonb)),updated_at=now()
          WHERE tenant_id=$1::uuid AND id=$2::uuid AND execution_claim_id=$4::uuid AND execution_outcome_unknown=false`,
        [tenantId, requestId, JSON.stringify(result), claimId]);
      });
      return result as unknown as Record<string, unknown>;
    } catch (error) {
      const outcomeUnknown = restoreCompleted || (error as { code?: string })?.code === 'RESTORE_OUTCOME_UNKNOWN';
      await this.db.transaction(async (m) => {
        await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
        await m.query(`UPDATE public.tenant_restore_requests SET status=CASE WHEN $4 THEN status ELSE 'RESTORE_FAILED' END,
          status_changed_at=CASE WHEN $4 THEN status_changed_at ELSE now() END, execution_outcome_unknown=$4,
          execution_completed_at=CASE WHEN $4 THEN NULL ELSE now() END, execution_lease_until=NULL,
          result=jsonb_build_object('code',$5),
          history=history||jsonb_build_array(jsonb_build_object('status',CASE WHEN $4 THEN status ELSE 'RESTORE_FAILED' END,
            'actorId',status_actor_id,'at',now(),'result',jsonb_build_object('code',$5))), updated_at=now()
          WHERE tenant_id=$1::uuid AND id=$2::uuid AND execution_claim_id=$3::uuid`, [tenantId, requestId, claimId, outcomeUnknown, outcomeUnknown ? 'RESTORE_OUTCOME_UNKNOWN' : 'RESTORE_FAILED']);
      });
      throw error;
    }
  }

  async status(tenantId: string, requestId: string): Promise<Record<string, unknown>> {
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      await m.query(`UPDATE public.tenant_restore_requests
      SET execution_outcome_unknown=true, execution_lease_until=NULL, updated_at=now(),
          result=jsonb_build_object('code','RESTORE_OUTCOME_UNKNOWN'),
          history=history||jsonb_build_array(jsonb_build_object('status','APPROVED','result',jsonb_build_object('code','RESTORE_OUTCOME_UNKNOWN'),'at',now()))
      WHERE tenant_id=$1::uuid AND id=$2::uuid AND execution_claim_id IS NOT NULL
        AND execution_completed_at IS NULL AND execution_lease_until < now() AND execution_outcome_unknown=false`, [tenantId, requestId]);
      const rows = await m.query('SELECT * FROM public.tenant_restore_requests WHERE tenant_id=$1::uuid AND id=$2::uuid', [tenantId, requestId]);
      if (!rows[0]) throw new NotFoundException('Solicitação não encontrada.');
      return { request: rows[0], execution: this.executionStatus() };
    });
  }
}
