import { createHash } from 'node:crypto';
import type { QueryRunner } from 'typeorm';

import { normalizeTenantRecoverySourceTenantId } from './tenant-recovery-idempotency';

export const TENANT_RECOVERY_ADVISORY_LOCK_NAMESPACE = 'pubsystem:tenant-recovery-package-lifecycle:v1' as const;
export const TENANT_RECOVERY_ADVISORY_LOCK_TIMEOUT_MS = 5000 as const;

export const TENANT_RECOVERY_LOCK_TIMEOUT = 'TENANT_RECOVERY_LOCK_TIMEOUT' as const;

export class TenantRecoveryAdvisoryLockError extends Error {
  readonly name = 'TenantRecoveryAdvisoryLockError';

  constructor(readonly code: typeof TENANT_RECOVERY_LOCK_TIMEOUT) {
    super('Tenant recovery package lock could not be acquired in time');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function deriveTenantRecoveryAdvisoryLockKey(sourceTenantId: string): string {
  const normalizedTenantId = normalizeTenantRecoverySourceTenantId(sourceTenantId);
  const material = `${TENANT_RECOVERY_ADVISORY_LOCK_NAMESPACE}\0${normalizedTenantId}`;
  const digest = createHash('sha256').update(material, 'utf8').digest();

  return digest.readBigInt64BE(0).toString(10);
}

export async function acquireTenantRecoveryAdvisoryLock(
  queryRunner: QueryRunner,
  sourceTenantId: string,
): Promise<void> {
  const lockKey = deriveTenantRecoveryAdvisoryLockKey(sourceTenantId);

  await queryRunner.query(
    "SELECT set_config('lock_timeout', $1, true)",
    [`${TENANT_RECOVERY_ADVISORY_LOCK_TIMEOUT_MS}ms`],
  );

  try {
    await queryRunner.query(
      'SELECT pg_advisory_xact_lock($1::bigint)',
      [lockKey],
    );
  } catch (error) {
    if (isLockTimeoutError(error)) {
      throw new TenantRecoveryAdvisoryLockError(TENANT_RECOVERY_LOCK_TIMEOUT);
    }

    throw error;
  }
}

function isLockTimeoutError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const code = error.code;
  return code === '55P03' || code === '57014';
}
