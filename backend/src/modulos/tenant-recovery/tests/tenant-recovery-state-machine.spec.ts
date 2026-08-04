import {
  assertTenantRecoveryPackageTransition,
  canTransitionTenantRecoveryPackage,
  isTenantRecoveryPackageStatusActive,
  TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES,
  TENANT_RECOVERY_INVALID_STATUS_TRANSITION,
  TENANT_RECOVERY_LIFECYCLE_TRANSITIONS,
  TenantRecoveryInvalidStatusTransitionError,
} from '../tenant-recovery-state-machine';
import { TenantRecoveryPackageStatus } from '../enums/tenant-recovery-package.enum';

const allStatuses = Object.values(TenantRecoveryPackageStatus);
const allowedPairs = new Set(
  TENANT_RECOVERY_LIFECYCLE_TRANSITIONS.map(({ from, to }) => `${from}->${to}`),
);

describe('Tenant recovery package state machine', () => {
  it('exports exactly the active statuses and freezes the collection', () => {
    expect(TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES).toEqual([
      TenantRecoveryPackageStatus.PENDING,
      TenantRecoveryPackageStatus.RUNNING,
      TenantRecoveryPackageStatus.VERIFYING,
    ]);
    expect(Object.isFrozen(TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES)).toBe(true);
    expect(new Set(TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES).size).toBe(3);
  });

  it('freezes every exported transition and exposes exactly three transitions', () => {
    expect(TENANT_RECOVERY_LIFECYCLE_TRANSITIONS).toHaveLength(3);
    expect(Object.isFrozen(TENANT_RECOVERY_LIFECYCLE_TRANSITIONS)).toBe(true);
    expect(TENANT_RECOVERY_LIFECYCLE_TRANSITIONS.every(Object.isFrozen)).toBe(true);
    expect(new Set(TENANT_RECOVERY_LIFECYCLE_TRANSITIONS.map(({ from, to }) => `${from}->${to}`)).size).toBe(3);
  });

  it('recognizes only active statuses', () => {
    expect(allStatuses.filter(isTenantRecoveryPackageStatusActive)).toEqual([
      TenantRecoveryPackageStatus.PENDING,
      TenantRecoveryPackageStatus.RUNNING,
      TenantRecoveryPackageStatus.VERIFYING,
    ]);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.COMPLETED)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.FAILED)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.VERIFIED)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.RESTORE_TEST_PENDING)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.RESTORE_TEST_PASSED)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.RESTORE_TEST_FAILED)).toBe(false);
    expect(isTenantRecoveryPackageStatusActive(TenantRecoveryPackageStatus.EXPIRED)).toBe(false);
  });

  it('accepts exactly the three lifecycle transitions', () => {
    for (const from of allStatuses) {
      for (const to of allStatuses) {
        expect(canTransitionTenantRecoveryPackage(from, to)).toBe(allowedPairs.has(`${from}->${to}`));
      }
    }
  });

  it('rejects identity transitions and keeps completed and failed terminal', () => {
    for (const status of allStatuses) {
      expect(canTransitionTenantRecoveryPackage(status, status)).toBe(false);
    }
    for (const status of allStatuses) {
      expect(canTransitionTenantRecoveryPackage(TenantRecoveryPackageStatus.COMPLETED, status)).toBe(false);
      expect(canTransitionTenantRecoveryPackage(TenantRecoveryPackageStatus.FAILED, status)).toBe(false);
    }
    expect(canTransitionTenantRecoveryPackage(TenantRecoveryPackageStatus.VERIFYING, TenantRecoveryPackageStatus.COMPLETED)).toBe(false);
  });

  it('throws a stable sanitized domain error for invalid transitions', () => {
    const error = (() => {
      try {
        assertTenantRecoveryPackageTransition(TenantRecoveryPackageStatus.FAILED, TenantRecoveryPackageStatus.RUNNING);
      } catch (caught) {
        return caught;
      }
      throw new Error('Expected transition assertion to fail');
    })();

    expect(error).toBeInstanceOf(TenantRecoveryInvalidStatusTransitionError);
    expect(error).toMatchObject({
      name: 'TenantRecoveryInvalidStatusTransitionError',
      code: TENANT_RECOVERY_INVALID_STATUS_TRANSITION,
      from: TenantRecoveryPackageStatus.FAILED,
      to: TenantRecoveryPackageStatus.RUNNING,
    });
    expect((error as Error).message).toBe('Tenant recovery package status transition is not allowed');
    expect((error as Error).message).not.toMatch(/package-uuid|select|sql|stack/i);
    expect((error as Error).message).not.toContain('550e8400-e29b-41d4-a716-446655440000');
  });
});
