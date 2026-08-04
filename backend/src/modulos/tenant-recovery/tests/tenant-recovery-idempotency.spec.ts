import {
  buildTenantRecoveryIdempotencyHash,
  normalizeTenantRecoveryIdempotencyKey,
  normalizeTenantRecoverySourceTenantId,
  TENANT_RECOVERY_IDEMPOTENCY_KEY_PATTERN,
  TENANT_RECOVERY_IDEMPOTENCY_MAX_KEY_LENGTH,
  TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY,
  TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID,
  TenantRecoveryIdempotencyValidationError,
} from '../tenant-recovery-idempotency';

const TENANT_ID = '550E8400-E29B-41D4-A716-446655440000';
const NORMALIZED_TENANT_ID = TENANT_ID.toLowerCase();

function expectValidationError(action: () => unknown, code: string): void {
  expect(action).toThrow(TenantRecoveryIdempotencyValidationError);
  try {
    action();
  } catch (error) {
    expect(error).toMatchObject({
      name: 'TenantRecoveryIdempotencyValidationError',
      code,
    });
    expect((error as Error).message).not.toContain(TENANT_ID);
    expect((error as Error).message).not.toMatch(/select|sql|stack|object/i);
  }
}

describe('Tenant recovery idempotency contract', () => {
  it('trims only external whitespace and preserves internal content and case', () => {
    expect(normalizeTenantRecoveryIdempotencyKey('  ABC._:-123  ')).toBe('ABC._:-123');
    expect(normalizeTenantRecoveryIdempotencyKey('ABC')).not.toBe(normalizeTenantRecoveryIdempotencyKey('abc'));
  });

  it('accepts the exact whitelist and maximum length', () => {
    expect(TENANT_RECOVERY_IDEMPOTENCY_KEY_PATTERN.test('A0._:-z')).toBe(true);
    expect(normalizeTenantRecoveryIdempotencyKey('a'.repeat(TENANT_RECOVERY_IDEMPOTENCY_MAX_KEY_LENGTH))).toHaveLength(128);
  });

  it.each(['', '   ', 'a'.repeat(129), 'a b', 'a/b', 'a\\b', 'cafe\u00e9', 'line\nfeed'])('rejects invalid key %j', (value) => {
    expectValidationError(() => normalizeTenantRecoveryIdempotencyKey(value), TENANT_RECOVERY_INVALID_IDEMPOTENCY_KEY);
  });

  it('validates and lowercases a hifenated RFC 4122 tenant UUID without trimming', () => {
    expect(normalizeTenantRecoverySourceTenantId(TENANT_ID)).toBe(NORMALIZED_TENANT_ID);
    expectValidationError(() => normalizeTenantRecoverySourceTenantId(` ${TENANT_ID}`), TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID);
    expectValidationError(() => normalizeTenantRecoverySourceTenantId('not-a-tenant'), TENANT_RECOVERY_INVALID_SOURCE_TENANT_ID);
  });

  it('produces the same hash for the same normalized inputs', () => {
    expect(buildTenantRecoveryIdempotencyHash(TENANT_ID, '  request-1  ')).toBe(
      buildTenantRecoveryIdempotencyHash(NORMALIZED_TENANT_ID, 'request-1'),
    );
  });

  it('separates tenants and preserves key case', () => {
    const otherTenant = '550e8400-e29b-41d4-a716-446655440001';
    expect(buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1')).not.toBe(
      buildTenantRecoveryIdempotencyHash(otherTenant, 'request-1'),
    );
    expect(buildTenantRecoveryIdempotencyHash(TENANT_ID, 'ABC')).not.toBe(
      buildTenantRecoveryIdempotencyHash(TENANT_ID, 'abc'),
    );
  });

  it('returns lowercase hexadecimal SHA-256 output', () => {
    const hash = buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('pins the canonical hash vector', () => {
    expect(buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1')).toBe(
      'c65f4b41004a63461a317945628d5b414e75567f834c219b0ca00401b4852235',
    );
  });

  it('does not retain mutable state between calls', () => {
    const first = buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1');
    const second = buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-2');
    const repeated = buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1');
    expect(first).toBe(repeated);
    expect(second).not.toBe(first);
  });
});
