import { TenantRecoveryPackageStatus } from './enums/tenant-recovery-package.enum';

export const TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES = Object.freeze([
  TenantRecoveryPackageStatus.PENDING,
  TenantRecoveryPackageStatus.RUNNING,
  TenantRecoveryPackageStatus.VERIFYING,
] as const);

type TenantRecoveryStatusTransition = Readonly<{
  from: TenantRecoveryPackageStatus;
  to: TenantRecoveryPackageStatus;
}>;

const transition = (
  from: TenantRecoveryPackageStatus,
  to: TenantRecoveryPackageStatus,
): TenantRecoveryStatusTransition => Object.freeze({ from, to });

export const TENANT_RECOVERY_LIFECYCLE_TRANSITIONS = Object.freeze([
  transition(TenantRecoveryPackageStatus.PENDING, TenantRecoveryPackageStatus.RUNNING),
  transition(TenantRecoveryPackageStatus.RUNNING, TenantRecoveryPackageStatus.COMPLETED),
  transition(TenantRecoveryPackageStatus.RUNNING, TenantRecoveryPackageStatus.FAILED),
]) as readonly TenantRecoveryStatusTransition[];

const ACTIVE_STATUS_SET = new Set<TenantRecoveryPackageStatus>(TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES);
const TRANSITION_KEYS = new Set(
  TENANT_RECOVERY_LIFECYCLE_TRANSITIONS.map(({ from, to }) => `${from}->${to}`),
);

export const TENANT_RECOVERY_INVALID_STATUS_TRANSITION =
  'TENANT_RECOVERY_INVALID_STATUS_TRANSITION' as const;

export class TenantRecoveryInvalidStatusTransitionError extends Error {
  readonly name = 'TenantRecoveryInvalidStatusTransitionError';
  readonly code = TENANT_RECOVERY_INVALID_STATUS_TRANSITION;

  constructor(
    readonly from: TenantRecoveryPackageStatus,
    readonly to: TenantRecoveryPackageStatus,
  ) {
    super('Tenant recovery package status transition is not allowed');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isTenantRecoveryPackageStatusActive(status: TenantRecoveryPackageStatus): boolean {
  return ACTIVE_STATUS_SET.has(status);
}

export function canTransitionTenantRecoveryPackage(
  from: TenantRecoveryPackageStatus,
  to: TenantRecoveryPackageStatus,
): boolean {
  return TRANSITION_KEYS.has(`${from}->${to}`);
}

export function assertTenantRecoveryPackageTransition(
  from: TenantRecoveryPackageStatus,
  to: TenantRecoveryPackageStatus,
): void {
  if (!canTransitionTenantRecoveryPackage(from, to)) {
    throw new TenantRecoveryInvalidStatusTransitionError(from, to);
  }
}
