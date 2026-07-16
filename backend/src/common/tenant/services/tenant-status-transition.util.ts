import { Tenant, TenantStatus } from '../entities/tenant.entity';

export interface TenantStatusTransitionSnapshot {
  previousStatus: TenantStatus;
  previousTrialEndsAt: Date | null;
  trialEndDateCleared: boolean;
}

/**
 * Keeps trialEndsAt scoped to the current trial only. Callers persist the
 * resulting tenant in their existing single save/update operation.
 */
export function applyTenantStatusTransition(
  tenant: Pick<Tenant, 'status' | 'trialEndsAt'>,
  nextStatus: TenantStatus,
): TenantStatusTransitionSnapshot {
  const previousStatus = tenant.status;
  const previousTrialEndsAt = tenant.trialEndsAt ? new Date(tenant.trialEndsAt) : null;

  tenant.status = nextStatus;
  const trialEndDateCleared = nextStatus !== TenantStatus.TRIAL && tenant.trialEndsAt !== null;
  if (nextStatus !== TenantStatus.TRIAL) {
    tenant.trialEndsAt = null;
  }

  return { previousStatus, previousTrialEndsAt, trialEndDateCleared };
}
