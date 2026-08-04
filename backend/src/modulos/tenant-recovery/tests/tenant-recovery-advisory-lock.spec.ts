import type { QueryRunner } from 'typeorm';

import {
  acquireTenantRecoveryAdvisoryLock,
  deriveTenantRecoveryAdvisoryLockKey,
  TENANT_RECOVERY_ADVISORY_LOCK_NAMESPACE,
  TENANT_RECOVERY_ADVISORY_LOCK_TIMEOUT_MS,
  TENANT_RECOVERY_LOCK_TIMEOUT,
  TenantRecoveryAdvisoryLockError,
} from '../tenant-recovery-advisory-lock';

const TENANT_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_TENANT_ID = '11111111-2222-4333-8444-555555555556';
const EXPECTED_KEY = '-8641562098780745777';

function makeQueryRunner(): { queryRunner: QueryRunner; query: jest.Mock } {
  const query = jest.fn().mockResolvedValue(undefined);
  return {
    queryRunner: { query } as unknown as QueryRunner,
    query,
  };
}

describe('Tenant Recovery advisory lock', () => {
  describe('key derivation', () => {
    it('matches the fixed signed bigint vector', () => {
      expect(deriveTenantRecoveryAdvisoryLockKey(TENANT_ID)).toBe(EXPECTED_KEY);
    });

    it('normalizes uppercase UUIDs and rejects external whitespace', () => {
      expect(deriveTenantRecoveryAdvisoryLockKey(TENANT_ID.toUpperCase())).toBe(EXPECTED_KEY);
      expect(() => deriveTenantRecoveryAdvisoryLockKey(` ${TENANT_ID}`)).toThrow();
    });

    it('produces decimal signed bigint strings for distinct tenants', () => {
      const key = deriveTenantRecoveryAdvisoryLockKey(TENANT_ID);
      const otherKey = deriveTenantRecoveryAdvisoryLockKey(OTHER_TENANT_ID);

      expect(key).toMatch(/^-?\d+$/);
      expect(otherKey).toMatch(/^-?\d+$/);
      expect(key).not.toBe(otherKey);
      expect(BigInt(key)).toBeGreaterThanOrEqual(-9223372036854775808n);
      expect(BigInt(key)).toBeLessThanOrEqual(9223372036854775807n);
    });

    it('uses a versioned namespace and has no mutable derivation state', () => {
      expect(TENANT_RECOVERY_ADVISORY_LOCK_NAMESPACE).toContain(':v1');
      expect(deriveTenantRecoveryAdvisoryLockKey(TENANT_ID)).toBe(
        deriveTenantRecoveryAdvisoryLockKey(TENANT_ID),
      );
    });
  });

  describe('transaction-local SQL', () => {
    it('configures the local timeout before acquiring the transaction lock', async () => {
      const { queryRunner, query } = makeQueryRunner();

      await expect(acquireTenantRecoveryAdvisoryLock(queryRunner, TENANT_ID)).resolves.toBeUndefined();

      expect(query).toHaveBeenNthCalledWith(1, "SELECT set_config('lock_timeout', $1, true)", [`${TENANT_RECOVERY_ADVISORY_LOCK_TIMEOUT_MS}ms`]);
      expect(query).toHaveBeenNthCalledWith(2, 'SELECT pg_advisory_xact_lock($1::bigint)', [EXPECTED_KEY]);
      expect(query.mock.calls.flat()).not.toContain(TENANT_ID);
    });

    it.each(['55P03', '57014'])('sanitizes PostgreSQL lock timeout %s', async (code) => {
      const { queryRunner, query } = makeQueryRunner();
      query.mockResolvedValueOnce(undefined).mockRejectedValueOnce({
        code,
        message: 'driver timeout with tenant and SQL details',
        stack: 'secret stack',
      });

      await expect(acquireTenantRecoveryAdvisoryLock(queryRunner, TENANT_ID)).rejects.toMatchObject({
        name: 'TenantRecoveryAdvisoryLockError',
        code: TENANT_RECOVERY_LOCK_TIMEOUT,
        message: 'Tenant recovery package lock could not be acquired in time',
      });
      expect(query.mock.calls[1]).toEqual(['SELECT pg_advisory_xact_lock($1::bigint)', [EXPECTED_KEY]]);
    });

    it('does not classify set_config failures as lock timeouts', async () => {
      const { queryRunner, query } = makeQueryRunner();
      query.mockRejectedValueOnce({ code: '55P03', message: 'set_config failure' });

      await expect(acquireTenantRecoveryAdvisoryLock(queryRunner, TENANT_ID)).rejects.toMatchObject({ code: '55P03' });
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('passes through non-timeout acquisition errors', async () => {
      const { queryRunner, query } = makeQueryRunner();
      query.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ code: 'XX000', message: 'driver detail' });

      await expect(acquireTenantRecoveryAdvisoryLock(queryRunner, TENANT_ID)).rejects.toMatchObject({ code: 'XX000' });
    });

    it('does not expose lock error details', () => {
      const error = new TenantRecoveryAdvisoryLockError(TENANT_RECOVERY_LOCK_TIMEOUT);

      expect(error.message).not.toContain(TENANT_ID);
      expect(error.message).not.toContain(EXPECTED_KEY);
      expect(error.message).not.toContain('SQL');
    });
  });
});
