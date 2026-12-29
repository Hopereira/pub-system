import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

const allowed: Record<string, readonly string[]> = {
  REQUESTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['RESTORE_FAILED'],
  RESTORE_FAILED: [], REJECTED: [], CANCELLED: [], RESTORED: [],
};

@Injectable()
export class TenantRestoreRequestService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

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

  async transition(tenantId: string, id: string, status: string, actorId: string, result?: Record<string, unknown>) {
    return this.db.transaction(async (m) => {
      await m.query("SELECT set_config('app.current_tenant_id',$1,true)", [tenantId]);
      const rows = await m.query('SELECT * FROM public.tenant_restore_requests WHERE id=$1::uuid AND tenant_id=$2::uuid FOR UPDATE', [id, tenantId]);
      const request = rows[0];
      if (!request) throw new NotFoundException('Solicitação não encontrada.');
      if (!allowed[request.status]?.includes(status)) throw new BadRequestException('Transição de estado inválida.');
      const updated = await m.query(`UPDATE public.tenant_restore_requests SET status=$3,status_actor_id=$4::uuid,status_changed_at=now(),result=$5::jsonb,history=history||jsonb_build_array(jsonb_build_object('status',$3,'actorId',$4,'at',now(),'result',$5::jsonb)),updated_at=now() WHERE id=$1::uuid AND tenant_id=$2::uuid RETURNING *`, [id, tenantId, status, actorId, JSON.stringify(result ?? null)]);
      return updated[0];
    });
  }
}
