import { Injectable } from '@nestjs/common';
import type { DataSource, QueryRunner } from 'typeorm';

import { normalizeTenantRecoverySourceTenantId } from './tenant-recovery-idempotency';
import { deriveTenantRecoveryAdvisoryLockKey } from './tenant-recovery-advisory-lock';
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

export type TenantRecoveryWriteAdmissionLease = Readonly<{ release(): Promise<void> }>;
export type TenantRecoveryWriteAdmissionBatch = Readonly<{
  tenantIds: readonly string[];
  release(): Promise<void>;
}>;

async function releaseWriteAdmissionsInReverse(
  leases: readonly TenantRecoveryWriteAdmissionLease[],
  suppressFailures = false,
): Promise<void> {
  let firstFailure: unknown;
  for (let index = leases.length - 1; index >= 0; index--) {
    try {
      await leases[index].release();
    } catch (error) {
      firstFailure ??= error;
    }
  }
  if (!suppressFailures && firstFailure) throw firstFailure;
}

type MaintenanceRow = { tenant_id: string; operation_id: string; fencing_token: string; state: 'MAINTENANCE' | 'OPEN' };
type RestartOutcome = 'COMMITTED' | 'NOT_COMMITTED' | 'UNKNOWN';

export type TenantRecoveryRestartInspection = Readonly<{
  tenantId: string;
  operationId: string;
  status: 'ACTIVE_OR_UNKNOWN' | 'COMMITTED' | 'NOT_COMMITTED' | 'UNKNOWN';
  maintenanceState: 'MAINTENANCE' | 'OPEN' | null;
  preRestorePointId: string | null;
}>;

function returnedRows(result: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(result)) return [];
  const rows = Array.isArray(result[0]) ? result[0] : result;
  return rows as Array<Record<string, unknown>>;
}

function isTerminatedQueryRunnerError(error: unknown): boolean {
  const candidate = error as { name?: unknown; code?: unknown; driverError?: { code?: unknown } } | null;
  const code = candidate?.driverError?.code ?? candidate?.code;
  return candidate?.name === 'QueryRunnerAlreadyReleasedError'
    || ['57P01', '08003', '08006', 'ECONNRESET', 'EPIPE'].includes(String(code ?? ''));
}

/**
 * Durable per-tenant maintenance authority. This service only manages the
 * persisted fence and database admission drain. `acquire` queues the shared
 * tenant key used by the PostgreSQL row triggers: in-flight writes finish
 * first, and new writes wait behind the exclusive fence. The caller holds the
 * fence through every restore side effect.
 */
@Injectable()
export class TenantRecoveryMaintenanceCoordinator {
  private readonly maintenanceSessions = new Map<string, { runner: QueryRunner; fence: TenantRecoveryMaintenanceFence }>();
  private readonly pendingMaintenance = new Map<string, Promise<TenantRecoveryMaintenanceFence>>();

  constructor(
    private readonly admissionPool: TenantRecoveryAdmissionDataSource,
  ) {}

  private admissionDataSource(): DataSource {
    return this.admissionPool.getDataSource();
  }

  /**
   * Reads durable recovery state while holding the per-tenant advisory lock.
   * The lock is transient and is always released; this method never changes the
   * durable maintenance row or retries a restore.
   */
  async inspectRestartedRestore(tenantIdInput: string, operationIdInput: string): Promise<TenantRecoveryRestartInspection> {
    const tenantId = normalizeTenantRecoverySourceTenantId(tenantIdInput);
    const operationId = this.normalizeOperationId(operationIdInput);
    const runner = this.admissionDataSource().createQueryRunner();
    let advisoryLockAcquired = false;
    try {
      await runner.connect();
      await runner.startTransaction('REPEATABLE READ');
      await runner.query('SET TRANSACTION READ ONLY');
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const lockRows = returnedRows(await runner.query(
        'SELECT pg_try_advisory_lock(hashtextextended($1::text, 0)) AS acquired',
        [this.advisoryKeyMaterial(tenantId)],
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
      return await this.inspectRestoreOutcome(runner, tenantId, operationId, maintenance);
    } catch {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE);
    } finally {
      if (runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* Read-only inspection is complete; release still follows. */ }
      }
      if (advisoryLockAcquired && !runner.isReleased) {
        try { await runner.query('SELECT pg_advisory_unlock(hashtextextended($1::text, 0))', [this.advisoryKeyMaterial(tenantId)]); } catch { /* Never mutate durable state during inspection. */ }
      }
      if (!runner.isReleased) {
        try { await runner.release(); } catch { /* No durable state changed by inspection. */ }
      }
    }
  }

  /** Persist a monotonic fence after admitted DB writes for this tenant drain. */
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
             AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($1::text, 0)
         ) AS held`,
        [this.advisoryKeyMaterial(tenant)],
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
    const runner = this.admissionDataSource().createQueryRunner();
    let transactionStarted = false;
    let advisoryLockHeld = false;
    try {
      await runner.connect();
      await runner.query("SELECT set_config('lock_timeout', '10s', false)");
      await runner.query('SELECT pg_advisory_lock(hashtextextended($1::text, 0))', [this.advisoryKeyMaterial(tenant)]);
      advisoryLockHeld = true;
      await runner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant]);
      const priorRows = returnedRows(await runner.query(
        `SELECT tenant_id::text, operation_id::text, fencing_token::text, state
           FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid FOR UPDATE`,
        [tenant],
      )) as unknown as MaintenanceRow[];
      const prior = priorRows[0];
      if (prior?.state === 'MAINTENANCE') {
        const outcome = await this.inspectRestoreOutcome(runner, tenant, prior.operation_id, prior);
        if (outcome.status !== 'COMMITTED' && outcome.status !== 'NOT_COMMITTED') {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE);
        }
        const reopenedRows = returnedRows(await runner.query(
          `UPDATE tenant_recovery_maintenance SET state = 'OPEN', updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = $1::uuid AND operation_id = $2::uuid
              AND fencing_token = $3::bigint AND state = 'MAINTENANCE'
            RETURNING tenant_id::text`,
          [tenant, prior.operation_id, prior.fencing_token],
        ));
        if (reopenedRows.length !== 1) {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
        }
        if (prior.operation_id.toLowerCase() === operation) {
          throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
        }
      }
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
        try { await runner.query('SELECT pg_advisory_unlock(hashtextextended($1::text, 0))', [this.advisoryKeyMaterial(tenant)]); } catch { /* connection release also drops its lock */ }
      }
      try { await runner.release(); } catch { /* preserve primary error */ }
      throw error;
    }
  }

  private async inspectRestoreOutcome(
    runner: QueryRunner,
    tenantId: string,
    operationIdInput: string,
    maintenance?: MaintenanceRow,
  ): Promise<TenantRecoveryRestartInspection> {
    const operationId = this.normalizeOperationId(operationIdInput);
    const pointRows = returnedRows(await runner.query(
      `SELECT id::text, state FROM tenant_recovery_points
        WHERE tenant_id = $1::uuid AND operation_id = $2::uuid`,
      [tenantId, operationId],
    )) as Array<{ id: string; state: string }>;
    const point = pointRows.length === 1 ? pointRows[0] : undefined;
    const auditRows = returnedRows(await runner.query(
      `SELECT id::text, "newData"->>'operationId' AS operation_id,
              "newData"->>'preRestorePointId' AS pre_restore_point_id
         FROM audit_logs
        WHERE tenant_id = $1::uuid AND "entityName" = 'TenantRecoveryRestore'
          AND ("newData"->>'operationId' = $2 OR COALESCE(description, '') LIKE '%' || 'operation=' || $2 || ';%')`,
      [tenantId, operationId],
    )) as Array<{ id: string; operation_id: string | null; pre_restore_point_id: string | null }>;
    const matchingMaintenance = maintenance?.operation_id.toLowerCase() === operationId;
    let status: RestartOutcome = 'UNKNOWN';
    if (auditRows.length === 1 && point?.state === 'READY'
      && auditRows[0].operation_id === operationId
      && auditRows[0].pre_restore_point_id === point.id) {
      status = 'COMMITTED';
    } else if (auditRows.length === 0 && matchingMaintenance
      && maintenance?.state === 'MAINTENANCE' && point?.state === 'READY') {
      status = 'NOT_COMMITTED';
    }
    return Object.freeze({
      tenantId,
      operationId,
      status,
      maintenanceState: maintenance?.state ?? null,
      preRestorePointId: point?.id ?? null,
    });
  }

  async acquireWriteAdmission(tenantId: string): Promise<TenantRecoveryWriteAdmissionLease> {
    const tenant = normalizeTenantRecoverySourceTenantId(tenantId);
    const runner = this.admissionDataSource().createQueryRunner();
    let transactionStarted = false;
    try {
      await runner.connect();
      await runner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant]);
      await runner.query("SELECT set_config('lock_timeout', '10s', true)");
      const lockRows = await runner.query(
        'SELECT pg_try_advisory_xact_lock_shared(hashtextextended($1::text, 0)) AS acquired',
        [this.advisoryKeyMaterial(tenant)],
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

  /**
   * Acquires a deterministic tenant-scoped batch before a multi-tenant write
   * transaction. Partial acquisition fails closed and releases prior leases.
   */
  async acquireWriteAdmissions(tenantIds: readonly string[]): Promise<TenantRecoveryWriteAdmissionBatch> {
    const orderedTenantIds = [...new Set(tenantIds.map(normalizeTenantRecoverySourceTenantId))]
      .sort((a, b) => a.localeCompare(b));
    const leases: TenantRecoveryWriteAdmissionLease[] = [];
    try {
      for (const tenantId of orderedTenantIds) {
        leases.push(await this.acquireWriteAdmission(tenantId));
      }
    } catch (error) {
      await releaseWriteAdmissionsInReverse(leases, true);
      throw error;
    }

    let released = false;
    return Object.freeze({
      tenantIds: Object.freeze(orderedTenantIds),
      release: async () => {
        if (released) return;
        released = true;
        await releaseWriteAdmissionsInReverse(leases);
      },
    });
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
           AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($1::text, 0)
       ) AS held`,
      [this.advisoryKeyMaterial(normalized.tenantId)],
    ) as Array<{ held: boolean }>;
    if (lockRows[0]?.held !== true) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    const checkRunner = this.admissionDataSource().createQueryRunner();
    try {
      await checkRunner.connect();
      await checkRunner.startTransaction('READ COMMITTED');
      await checkRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalized.tenantId]);
      const rows = returnedRows(await checkRunner.query(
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
      await checkRunner.rollbackTransaction();
    } catch (error) {
      if (checkRunner.isTransactionActive) {
        try { await checkRunner.rollbackTransaction(); } catch { /* preserve primary error */ }
      }
      if (error instanceof TenantRecoveryMaintenanceError) throw error;
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_UNAVAILABLE);
    } finally {
      if (!checkRunner.isReleased) await checkRunner.release();
    }
  }

  /**
   * Starts restore DML on the very PostgreSQL backend that owns the exclusive
   * session fence. Row triggers may then acquire their shared transaction lock
   * reentrantly on that same session, while every other writer remains blocked.
   */
  async beginFencedTransaction(fence: TenantRecoveryMaintenanceFence): Promise<QueryRunner> {
    const normalized = this.normalizeFence(fence);
    const session = this.maintenanceSessions.get(`${normalized.tenantId}:${normalized.operationId}`);
    if (!session || session.fence.fencingToken !== normalized.fencingToken
      || session.runner.isReleased || session.runner.isTransactionActive) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    const rows = await session.runner.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
           AND pid = pg_backend_pid() AND objsubid = 1
           AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($1::text, 0)
       ) AS held`,
      [this.advisoryKeyMaterial(normalized.tenantId)],
    ) as Array<{ held: boolean }>;
    if (rows[0]?.held !== true) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_STALE_FENCE);
    }
    await session.runner.startTransaction('READ COMMITTED');
      // Restore writes still need ordinary tenant RLS scope. The write-fence
      // trigger authenticates the coordinator by session_user and lock ownership,
      // never by this caller-controlled tenant setting.
      await session.runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalized.tenantId]);
    return session.runner;
  }

  /**
   * Validates and row-locks the durable fence in the caller's write transaction.
   * The FOR UPDATE lock is held through commit, so another operation cannot
   * advance or reopen this tenant's fence between validation and commit.
   */
  async assertCurrentWithinTransaction(
    queryRunner: QueryRunner,
    fence: TenantRecoveryMaintenanceFence,
  ): Promise<void> {
    const normalized = this.normalizeFence(fence);
    if (!queryRunner.isTransactionActive) {
      throw new TenantRecoveryMaintenanceError(TENANT_RECOVERY_MAINTENANCE_INVALID_OPERATION);
    }
    await queryRunner.query(
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [normalized.tenantId],
    );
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
      // A lost coordinator session is a stale fence even if the durable row
      // still matches. The caller must roll back while holding the row lock.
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
    try {
      if (session.runner.isReleased) return;
      await session.runner.startTransaction('READ COMMITTED');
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
      await session.runner.query('SELECT pg_advisory_unlock(hashtextextended($1::text, 0))', [this.advisoryKeyMaterial(normalized.tenantId)]);
    } catch (error) {
      if (session.runner.isTransactionActive) {
        try { await session.runner.rollbackTransaction(); } catch { /* preserve primary error */ }
      }
      // The coordinator session may have been terminated to simulate lock loss.
      // Cleanup must not mask the caller's stale-fence assertion or retain a dead session.
      if (!session.runner.isReleased && !isTerminatedQueryRunnerError(error)) throw error;
    } finally {
      this.maintenanceSessions.delete(sessionKey);
      if (!session.runner.isReleased) {
        try { await session.runner.release(); } catch { /* a terminated backend is already released by PostgreSQL */ }
      }
    }
  }

  private advisoryKeyMaterial(tenantId: string): string {
    return deriveTenantRecoveryAdvisoryLockKey(tenantId);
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
