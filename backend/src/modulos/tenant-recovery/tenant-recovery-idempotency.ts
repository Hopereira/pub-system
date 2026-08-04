import { createHash } from 'node:crypto';

import { TenantRecoveryPackageTrigger } from './enums/tenant-recovery-package.enum';

export const TENANT_RECOVERY_IDEMPOTENCY_VERSION = '1' as const;
export const TENANT_RECOVERY_IDEMPOTENCY_OPERATION = 'TENANT_RECOVERY_PACKAGE_CREATE' as const;
export const TENANT_RECOVERY_IDEMPOTENCY_MAX_KEY_LENGTH = 128 as const;
export const TENANT_RECOVERY_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;

export const TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY = 'TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY' as const;
export const TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID = 'TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID' as const;

export class TenantRecoveryIdempotencyValidationError extends Error {
  readonly name = 'TenantRecoveryIdempotencyValidationError';

  constructor(readonly code: typeof TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY | typeof TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID) {
    super(
      code === TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY
        ? 'Invalid tenant recovery idempotency key'
        : 'Invalid tenant recovery source tenant identifier',
    );
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const SOURCE_TENANT_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeTenantRecoveryIdempotencyKey(value: string): string {
  if (typeof value !== 'string') {
    throw new TenantRecoveryIdempotencyValidationError(TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY);
  }

  const normalized = value.trim();
  if (
    normalized.length === 0 ||
    normalized.length > TENANT_RECOVERY_IDEMPOTENCY_MAX_KEY_LENGTH ||
    !TENANT_RECOVERY_IDEMPOTENCY_KEY_PATTERN.test(normalized)
  ) {
    throw new TenantRecoveryIdempotencyValidationError(TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY);
  }

  return normalized;
}

export function normalizeTenantRecoverySourceTenantId(value: string): string {
  if (typeof value !== 'string' || value !== value.trim() || !SOURCE_TENANT_UUID_PATTERN.test(value)) {
    throw new TenantRecoveryIdempotencyValidationError(TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID);
  }

  return value.toLowerCase();
}

function buildCanonicalMaterial(sourceTenantId: string, idempotencyKey: string): string {
  const material = {
    idempotencyKey,
    operation: TENANT_RECOVERY_IDEMPOTENCY_OPERATION,
    sourceTenantId,
    trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
    version: TENANT_RECOVERY_IDEMPOTENCY_VERSION,
  };

  return JSON.stringify(material);
}

export function buildTenantRecoveryIdempotencyHash(sourceTenantId: string, idempotencyKey: string): string {
  const normalizedTenantId = normalizeTenantRecoverySourceTenantId(sourceTenantId);
  const normalizedKey = normalizeTenantRecoveryIdempotencyKey(idempotencyKey);

  return createHash('sha256').update(buildCanonicalMaterial(normalizedTenantId, normalizedKey), 'utf8').digest('hex');
}
