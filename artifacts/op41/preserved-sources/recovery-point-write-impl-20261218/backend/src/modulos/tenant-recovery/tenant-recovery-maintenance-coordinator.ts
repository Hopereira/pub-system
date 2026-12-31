import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import type { DataSource, EntityManager, QueryRunner } from 'typeorm';

import { normalizeTenantRecoverySourceTenantId } from './tenant-recovery-idempotency';
import { TenantRecoveryAdmissionDataSource } from './tenant-recovery-admission-data-source';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE = 'TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE' as const;
export const TENANT_RECOVERY_MAINTENANCE_STALE_FENCE = 'TENANT_RECOVERY_MAINTENANCE_STALE_FENCE' as const;
export const TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION = 'TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION' as const;
export const TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE = 'TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE' as const;

export class TenantRecoveryMaintenanceError extends Error {
  readonly name = 'TenantRecoveryMaintenanceError';

  constructor(readonly code:
    | typeof TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE
    | typeof TENANT_RECOVERY_MAINTENANCE_STALE_FENCE
    | typeof TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION
    | typeof TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE) {
    super('Tenant recovery maintenance operation failed');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type TenantRecoveryMaintenanceFence = Readonly<{
  tenantId: string;
  operationId: string;
  fencingToken: string;
}>;

export type TenantRecoveryRestartInspection = Readonly<{
  tenantId: string;
  operationId: string;
  status: 'ACTIVE_OR_UNKNOWN' | 'COMMITTED' | 'NOT_COMMITTED' | 'UNKNOWN';
  maintenanceState: 'MAINTENANCE' | 'OPEN' | null;
  preRestorePointId: string | null;
}>;

export type TenantRecoveryWriteAdmissionLease = Readonly<{ release(): Promise<void> }>;
export type TenantRecoveryBatchAdmissionLease = TenantRecoveryWriteAdmissionLease & Readonly<{
  manager: EntityManager;
  commit(): Promise<void>;
}>;

type MaintenanceRow = { tenant_id: string; operation_id: string; fencing_token: string; state: 'MAINTENANCE' | 'OPEN' };

function returnedRows(result: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(result)) return [];
  const rows = Array.isArray(result[0]) ? result[0] : result;
  return rows as Array<Record<string, unknown>>;
}

/**
 * Durable per-tenant maintenance authority. This service only manages the
 * persisted fence; callers must still hold the fence across every write path
 * and drain workers before a restore can safely execute.
 */
@Injectable()
export class TenantRecoveryMaintenanceCoordinator {
  private readonly maintenanceSessions = new Map<string, { runner: QueryRunner; fence: TenantRecoveryMaintenanceFence }>();
  private readonly pendingMaintenance = new Map<string, Promise<TenantRecoveryMaintenanceFence>>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly admissionPool?: TenantRecoveryAdmissionDataSource,
  ) {}

  /** Read durable restore state under a transient exclusive tenant lock. */
  async inspectRestartedRestore(tenantIdInput: string, operationIdInput: string): Promise<TenantRecoveryRestartInspection> {
    const tenantId = normalizeTenantRecoverySourceTenantId(tenantIdInput);
    const operationId = this.normalizeOperationId(operationIdInput);
    const runner = this.dataSource.createQueryRunner();
    let advisoryLockAcquired = false;
    try {
      await runner.connect();
      await runner.startTransaction('REPEATABLE READ');
      await runner.query('SET TRANSACTION READ ONLY');
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const lockRows = returnedRows(await runner.query(
        'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
        [this.advisoryKey(tenantId)],
      )) as Array<{ acquired: boolean }>;
      advisoryLockAcquired = lockRows[0]?.acquired === true;
      const maintenanceRows = returnedRows(await runner.query(
        `SELECT tenant_id::text, operation_id::text, fencing_token::text, state
           FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid`,
        [tenantId],
      )) as unknown as MaintenanceRow[];
      const maintenance = maintenanceRows[0];
      const matchingMaintenance = maintenance?.operation_id.toLowerCase() === operationId;
      const pointRows = returnedRows(await runner.query(
        `SELECT id::text, state FROM tenant_recovery_points
          WHERE tenant_id = $1::uuid AND operation_id = $2::uuid`,
        [tenantId, operationId],
      )) as Array<{ id: string; state: string }>;
      const point = pointRows.length === 1 ? pointRows[0] : undefined;
      if (!advisoryLockAcquired) {
        return Object.freeze({ tenantId, operationId, status: 'ACTIVE_OR_UNKNOWN', maintenanceState: maintenance?.state ?? null, preRestorePointId: point?.id ?? null });
      }

      const auditRows = returnedRows(await runner.query(
        `SELECT id::text, "newData"->>'operationId' AS operation_id,
                "newData"->>'preRestorePointId' AS pre_restore_point_id
           FROM audit_logs
          WHERE tenant_id = $1::uuid AND "entityName" = 'TenantRecoveryRestore'
            AND ("newData"->>'operationId' = $2 OR COALESCE(description, '') LIKE '%' || 'operation=' || $2 || ';%')`,
        [tenantId, operationId],
      )) as Array<{ id: string; operation_id: string | null; pre_restore_point_id: string | null }>;
      if (auditRows.length === 1 && point?.state === 'READY'
        && (!auditRows[0].pre_restore_point_id || auditRows[0].pre_restore_point_id === point.id)) {
        return Object.freeze({ tenantId, operationId, status: 'COMMITTED', maintenanceState: maintenance?.state ?? null, preRestorePointId: point.id });
      }
      if (auditRows.length === 0 && matchingMaintenance && maintenance.state === 'MAINTENANCE') {
        return Object.freeze({ tenantId, operationId, status: 'NOT_COMMITTED', maintenanceState: maintenance.state, preRestorePointId: point?.id ?? null });
      }
      return Object.freeze({ tenantId, operationId, status: 'UNKNOWN', maintenanceState: maintenance?.state ?? null, preRestorePointId: point?.id ?? null });
    } catch {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE);
    } finally {
      if (runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* Read-only inspection; release still follows. */ }
      }
      if (advisoryLockAcquired && !runner.isReleased) {
        try { await runner.query('SELECT pg_advisory_unlock($1::bigint)', [this.advisoryKey(tenantId)]); } catch { /* No durable state changes during inspection. */ }
      }
      if (!runner.isReleased) {
        try { await runner.release(); } catch { /* No durable state changes during inspection. */ }
      }
    }
  }

  async acquire(tenantId: string, operationId: string): Promise<TenantRecoveryMaintenanceFence> {
    const tenant = normalizeTenantRecoverySourceTenantId(tenantId);
    const operation = this.normalizeOperationId(operationId);
    const sessionKey = `${tenant}:${operation}`;
    const active = this.maintenanceSessions.get(sessionKey);
    if (active) {
      const rows = await active.runner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
             AND pid = pg_backend_pid() AND objsubid = 1
             AND ((classid::bigint << 32) | objid::bigint) = $1::bigint
         ) AS held`,
        [this.advisoryKey(tenant)],
      ) as Array<{ held: boolean }>;
      if (rows[0]?.held === true) return active.fence;
      this.maintenanceSessions.delete(sessionKey);
      try { await active.runner.release(); } catch { /* stale session is no longer trusted */ }
    }
    const pending = this.pendingMaintenance.get(sessionKey);
    if (pending) return pending;
    const acquisition = this.acquireExclusive(tenant, operation, sessionKey);
    this.pendingMaintenance.set(sessionKey, acquisition);
    try {
      return await acquisition;
    } finally {
      if (this.pendingMaintenance.get(sessionKey) === acquisition) this.pendingMaintenance.delete(sessionKey);
    }
  }

  private async acquireExclusive(
    tenant: string,
    operation: string,
    sessionKey: string,
  ): Promise<TenantRecoveryMaintenanceFence> {
    const runner = this.admissionQueryRunner();
    let transactionStarted = false;
    let advisoryLockHeld = false;
    try {
      await runner.connect();
      await runner.query("SELECT set_config('lock_timeout', '10s', false)");
      await runner.query('SELECT pg_advisory_lock($1::bigint)', [this.advisoryKey(tenant)]);
      advisoryLockHeld = true;
      await runner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant]);
      const acquiredRows = await runner.query(
        `INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
         VALUES ($1::uuid, $2::uuid, 1, 'MAINTENANCE')
         ON CONFLICT (tenant_id) DO UPDATE
           SET operation_id = EXCLUDED.operation_id,
               fencing_token = tenant_recovery_maintenance.fencing_token + 1,
               state = 'MAINTENANCE', updated_at = CURRENT_TIMESTAMP
           WHERE tenant_recovery_maintenance.state = 'OPEN'
             AND tenant_recovery_maintenance.operation_id <> EXCLUDED.operation_id
         RETURNING tenant_id::text, operation_id::text, fencing_token::text, state`,
        [tenant, operation],
      );

      const acquired = (acquiredRows as unknown as MaintenanceRow[])[0];
      let fence: TenantRecoveryMaintenanceFence;
      if (acquired) {
        fence = this.toFence(acquired);
      } else {
        const existingRows = await runner.query(
          `SELECT tenant_id::text, operation_id::text, fencing_token::text, state
             FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid`,
          [tenant],
        );
        const existing = (existingRows as unknown as MaintenanceRow[])[0];
        if (existing?.operation_id === operation && existing.state === 'MAINTENANCE') {
          fence = this.toFence(existing);
        } else if (existing?.operation_id === operation) {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
        } else {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
        }
      }

      await runner.commitTransaction();
      transactionStarted = false;
      this.maintenanceSessions.set(sessionKey, { runner, fence });
      return fence;
    } catch (error) {
      if (transactionStarted && runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* preserve primary error */ }
      }
      if (advisoryLockHeld) {
        try { await runner.query('SELECT pg_advisory_unlock($1::bigint)', [this.advisoryKey(tenant)]); } catch { /* connection release also drops its lock */ }
      }
      try { await runner.release(); } catch { /* preserve primary error */ }
      throw error;
    }
  }

  async acquireWriteAdmission(tenantId: string): Promise<TenantRecoveryWriteAdmissionLease> {
    const tenant = normalizeTenantRecoverySourceTenantId(tenantId);
    const runner = this.admissionQueryRunner();
    let transactionStarted = false;
    try {
      await runner.connect();
      await runner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await runner.query("SELECT set_config('lock_timeout', '10s', true)");
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant]);
      const lockRows = await runner.query(
        'SELECT pg_try_advisory_xact_lock_shared($1::bigint) AS acquired',
        [this.advisoryKey(tenant)],
      ) as Array<{ acquired: boolean }>;
      if (lockRows[0]?.acquired !== true) {
        throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
      }
      const rows = await runner.query(
        "SELECT state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid",
        [tenant],
      ) as Array<{ state: string }>;
      if (rows[0]?.state === 'MAINTENANCE') {
        throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
      }
      return Object.freeze({
        release: async () => {
          if (transactionStarted) {
            transactionStarted = false;
            try { await runner.rollbackTransaction(); } finally { await runner.release(); }
          }
        },
      });
    } catch (error) {
      if (transactionStarted && runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* rollback also releases transaction advisory locks */ }
      }
      try { await runner.release(); } catch { /* preserve primary error */ }
      if (error instanceof TenantRecoveryMaintenanceError) throw error;
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE);
    }
  }

  async acquireWriteAdmissionBatch(tenantIds: readonly string[]): Promise<TenantRecoveryBatchAdmissionLease> {
    if (!Array.isArray(tenantIds)) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION);
    }
    const tenants = [...new Set(tenantIds.map((id) => normalizeTenantRecoverySourceTenantId(id)))].sort();
    const runner = this.admissionQueryRunner();
    let transactionStarted = false;
    try {
      await runner.connect();
      await runner.startTransaction('SERIALIZABLE');
      transactionStarted = true;
      await runner.query("SELECT set_config('lock_timeout', '10s', true)");
      for (const tenantId of tenants) {
        await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
        const lockRows = await runner.query(
          'SELECT pg_try_advisory_xact_lock_shared($1::bigint) AS acquired',
          [this.advisoryKey(tenantId)],
        ) as Array<{ acquired: boolean }>;
        if (lockRows[0]?.acquired !== true) {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
        }
        const rows = await runner.query(
          'SELECT state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
          [tenantId],
        ) as Array<{ state: string }>;
        if (rows[0]?.state === 'MAINTENANCE') {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
        }
      }
      const manager = runner.manager;
      let settled = false;
      const release = async () => {
        if (settled) return;
        settled = true;
        try {
          if (runner.isTransactionActive) await runner.rollbackTransaction();
        } finally {
          await runner.release();
        }
      };
      return Object.freeze({
        manager,
        commit: async () => {
          if (settled) throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
          try {
            await runner.commitTransaction();
            settled = true;
          } finally {
            if (!settled && runner.isTransactionActive) {
              try { await runner.rollbackTransaction(); } finally { settled = true; }
            }
            await runner.release();
          }
        },
        release,
      });
    } catch (error) {
      if (transactionStarted && runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* rollback releases all batch xact locks */ }
      }
      try { await runner.release(); } catch { /* preserve primary error */ }
      if (error instanceof TenantRecoveryMaintenanceError) throw error;
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE);
    }
  }

  async assertCurrent(fence: TenantRecoveryMaintenanceFence): Promise<void> {
    const normalized = this.normalizeFence(fence);
    const session = this.maintenanceSessions.get(`${normalized.tenantId}:${normalized.operationId}`);
    if (!session || session.fence.fencingToken !== normalized.fencingToken) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    const lockRows = await session.runner.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
           AND pid = pg_backend_pid() AND objsubid = 1
           AND ((classid::bigint << 32) | objid::bigint) = $1::bigint
       ) AS held`,
      [this.advisoryKey(normalized.tenantId)],
    ) as Array<{ held: boolean }>;
    if (lockRows[0]?.held !== true) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    let transactionStarted = false;
    try {
      await session.runner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await session.runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalized.tenantId]);
      const rows = returnedRows(await session.runner.query(
        `SELECT EXISTS (
           SELECT 1 FROM tenant_recovery_maintenance
            WHERE tenant_id = $1::uuid AND operation_id = $2::uuid
              AND fencing_token = $3::bigint AND state = 'MAINTENANCE'
         ) AS current`,
        [normalized.tenantId, normalized.operationId, normalized.fencingToken],
      )) as Array<{ current: boolean }>;
      if (rows[0]?.current !== true) {
        throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
      }
    } finally {
      if (transactionStarted && session.runner.isTransactionActive) {
        await session.runner.rollbackTransaction();
      }
    }
  }

  /** Lock and verify the durable fence in the restore transaction itself. */
  async assertCurrentWithinTransaction(queryRunner: QueryRunner, fence: TenantRecoveryMaintenanceFence): Promise<void> {
    const normalized = this.normalizeFence(fence);
    if (!queryRunner.isTransactionActive) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION);
    }
    const contextRows = returnedRows(await queryRunner.query(
      "SELECT NULLIF(current_setting('app.current_tenant_id', true), '') AS tenant_id",
    )) as Array<{ tenant_id: string | null }>;
    const currentTenant = contextRows[0]?.tenant_id?.toLowerCase();
    if (currentTenant && currentTenant !== normalized.tenantId) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION);
    }
    await queryRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalized.tenantId]);
    const rows = returnedRows(await queryRunner.query(
      `SELECT operation_id::text, fencing_token::text, state
         FROM tenant_recovery_maintenance
        WHERE tenant_id = $1::uuid
        FOR UPDATE`,
      [normalized.tenantId],
    )) as unknown as MaintenanceRow[];
    const row = rows[0];
    if (!row || row.operation_id.toLowerCase() !== normalized.operationId
      || row.fencing_token !== normalized.fencingToken || row.state !== 'MAINTENANCE') {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    try {
      await this.assertCurrent(normalized);
    } catch {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
  }

  async release(fence: TenantRecoveryMaintenanceFence): Promise<void> {
    const normalized = this.normalizeFence(fence);
    const sessionKey = `${normalized.tenantId}:${normalized.operationId}`;
    const session = this.maintenanceSessions.get(sessionKey);
    if (!session || session.fence.fencingToken !== normalized.fencingToken) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    await session.runner.startTransaction('READ COMMITTED');
    try {
      await session.runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalized.tenantId]);
      const result = await session.runner.query(
        `UPDATE tenant_recovery_maintenance SET state = 'OPEN', updated_at = CURRENT_TIMESTAMP
          WHERE tenant_id = $1::uuid AND operation_id = $2::uuid
            AND fencing_token = $3::bigint AND state = 'MAINTENANCE'
          RETURNING tenant_id::text`,
        [normalized.tenantId, normalized.operationId, normalized.fencingToken],
      );
      if (returnedRows(result).length !== 1) {
        throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
      }
      await session.runner.commitTransaction();
    } catch (error) {
      if (session.runner.isTransactionActive) {
        try { await session.runner.rollbackTransaction(); } catch { /* preserve primary error */ }
      }
      throw error;
    }
    await session.runner.query('SELECT pg_advisory_unlock($1::bigint)', [this.advisoryKey(normalized.tenantId)]);
    this.maintenanceSessions.delete(sessionKey);
    await session.runner.release();
  }

  private advisoryKey(tenantId: string): string {
    const digest = createHash('sha256').update(`pubsystem:tenant-recovery-maintenance:v1\0${tenantId}`, 'utf8').digest();
    return digest.readBigInt64BE(0).toString(10);
  }

  private admissionQueryRunner(): QueryRunner {
    return (this.admissionPool?.getDataSource() ?? this.dataSource).createQueryRunner();
  }

  private normalizeOperationId(value: string): string {
    if (typeof value !== 'string' || value !== value.trim() || !UUID_PATTERN.test(value)) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION);
    }
    return value.toLowerCase();
  }

  private normalizeFence(fence: TenantRecoveryMaintenanceFence): TenantRecoveryMaintenanceFence {
    const tenantId = normalizeTenantRecoverySourceTenantId(fence.tenantId);
    const operationId = this.normalizeOperationId(fence.operationId);
    if (!/^[1-9][0-9]*$/.test(fence.fencingToken)) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    return { tenantId, operationId, fencingToken: fence.fencingToken };
  }

  private toFence(row: MaintenanceRow): TenantRecoveryMaintenanceFence {
    return Object.freeze({
      tenantId: row.tenant_id.toLowerCase(),
      operationId: row.operation_id.toLowerCase(),
      fencingToken: row.fencing_token,
    });
  }
}
