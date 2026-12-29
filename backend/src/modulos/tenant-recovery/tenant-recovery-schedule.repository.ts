import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { getNextTenantBackupAt, resolveTenantBackupPolicy, TenantBackupPlanRow, TenantBackupSchedulePolicy } from './tenant-recovery-schedule';

export type TenantBackupScheduleClaim = Readonly<{ tenantId: string; slotAt: Date; planCode: string; policy: TenantBackupSchedulePolicy; nextScheduledAt: Date }>;

/** DB-backed idempotent schedule claims. Execution is deliberately separate from claiming. */
@Injectable()
export class TenantRecoveryScheduleRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async claimDue(now = new Date(), limit = 25): Promise<TenantBackupScheduleClaim[]> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const rows = await runner.query(`
        SELECT t.id AS "tenantId", UPPER(t.plano) AS "planCode", p.limits
        FROM public.tenants t
        JOIN public.plans p ON UPPER(p.code) = UPPER(t.plano)
        LEFT JOIN public.tenant_backup_schedule_state s ON s.tenant_id = t.id
        WHERE jsonb_typeof(p.limits->'backupPolicy') = 'object'
          AND (s.tenant_id IS NULL OR (s.execution_status <> 'RUNNING' AND s.next_scheduled_at <= $1))
        ORDER BY s.next_scheduled_at ASC NULLS FIRST, t.id
        LIMIT $2 FOR UPDATE OF t SKIP LOCKED
      `, [now, limit]) as TenantBackupPlanRow[];
      const claims: TenantBackupScheduleClaim[] = [];
      for (const row of rows) {
        const policy = resolveTenantBackupPolicy([row], row.tenantId);
        if (!policy) continue;
        const state = (await runner.query(`SELECT next_scheduled_at FROM public.tenant_backup_schedule_state WHERE tenant_id=$1 FOR UPDATE`, [row.tenantId]))?.[0];
        const dueAt = state?.next_scheduled_at ? new Date(state.next_scheduled_at) : new Date(0);
        if (dueAt > now) continue;
        const next = getNextTenantBackupAt(policy, now);
        if (!next) continue;
        const inserted = await runner.query(`
          INSERT INTO public.tenant_backup_schedule_state(tenant_id,last_attempt_at,next_scheduled_at,execution_status,last_error_code,claimed_slot_at)
          VALUES($1,$2,$3,'RUNNING',NULL,$4)
          ON CONFLICT(tenant_id) DO UPDATE SET last_attempt_at=EXCLUDED.last_attempt_at,next_scheduled_at=EXCLUDED.next_scheduled_at,execution_status='RUNNING',last_error_code=NULL,claimed_slot_at=EXCLUDED.claimed_slot_at
          WHERE tenant_backup_schedule_state.execution_status <> 'RUNNING' AND tenant_backup_schedule_state.next_scheduled_at <= $2
          RETURNING tenant_id
        `, [row.tenantId, now, next, dueAt]);
        if (inserted?.length) claims.push({ tenantId: row.tenantId, slotAt: dueAt, planCode: row.planCode, policy, nextScheduledAt: next });
      }
      await runner.commitTransaction();
      return claims;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally { await runner.release(); }
  }

  async finish(tenantId: string, succeeded: boolean, errorCode: string | null = null): Promise<void> {
    await this.dataSource.query(`UPDATE public.tenant_backup_schedule_state SET execution_status=$2,last_error_code=$3,completed_at=now() WHERE tenant_id=$1 AND execution_status='RUNNING'`, [tenantId, succeeded ? 'READY' : 'FAILED', errorCode ?? (succeeded ? null : 'BACKUP_FAILED')]);
  }
}
