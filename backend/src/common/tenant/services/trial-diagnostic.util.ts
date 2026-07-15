import { LifecycleType, TenantStatus } from '../entities/tenant.entity';

export enum TrialDiagnosticStatus {
  ACTIVE = 'ACTIVE',
  EXPIRED = 'EXPIRED',
  MISSING_END_DATE = 'MISSING_END_DATE',
  DATE_PRESENT_OUTSIDE_TRIAL = 'DATE_PRESENT_OUTSIDE_TRIAL',
  DEMO_WITH_RESIDUAL_TRIAL_DATE = 'DEMO_WITH_RESIDUAL_TRIAL_DATE',
  INVALID_DATE = 'INVALID_DATE',
  NOT_APPLICABLE = 'NOT_APPLICABLE',
}

export interface TrialDiagnostic {
  status: TrialDiagnosticStatus;
  trialEndsAt: Date | null;
  evaluatedAt: Date;
  daysRemaining: number | null;
  isActive: boolean;
  isExpired: boolean;
  requiresReview: boolean;
  reason: string;
}

export interface TrialDiagnosticTenant {
  status: TenantStatus | string;
  lifecycleType?: LifecycleType | string | null;
  trialEndsAt?: unknown;
}

// Date comparisons use UTC epoch milliseconds; this intentionally does not apply end-of-day semantics.
const DAY_MS = 24 * 60 * 60 * 1000;

function diagnostic(
  status: TrialDiagnosticStatus,
  trialEndsAt: Date | null,
  evaluatedAt: Date,
  reason: string,
  options: Partial<Pick<TrialDiagnostic, 'daysRemaining' | 'isActive' | 'isExpired' | 'requiresReview'>> = {},
): TrialDiagnostic {
  return {
    status,
    trialEndsAt,
    evaluatedAt: new Date(evaluatedAt.getTime()),
    daysRemaining: options.daysRemaining ?? null,
    isActive: options.isActive ?? false,
    isExpired: options.isExpired ?? false,
    requiresReview: options.requiresReview ?? false,
    reason,
  };
}

export function resolveTrialDiagnostic(
  tenant: TrialDiagnosticTenant,
  now: Date,
): TrialDiagnostic {
  const evaluatedAt = new Date(now.getTime());
  const rawEndsAt = tenant.trialEndsAt;
  const hasEndDate = rawEndsAt !== null && rawEndsAt !== undefined;
  const isValidEndDate = rawEndsAt instanceof Date && !Number.isNaN(rawEndsAt.getTime());

  if (hasEndDate && !isValidEndDate) {
    return diagnostic(TrialDiagnosticStatus.INVALID_DATE, null, evaluatedAt, 'TRIAL_END_DATE_INVALID', {
      requiresReview: true,
    });
  }

  const trialEndsAt = isValidEndDate ? new Date(rawEndsAt.getTime()) : null;

  // DEMO_INTERNAL always takes precedence over temporal trial classification.
  if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL && trialEndsAt) {
    return diagnostic(
      TrialDiagnosticStatus.DEMO_WITH_RESIDUAL_TRIAL_DATE,
      trialEndsAt,
      evaluatedAt,
      'DEMO_INTERNAL_WITH_RESIDUAL_TRIAL_END_DATE',
      { requiresReview: true },
    );
  }

  if (tenant.status === TenantStatus.TRIAL) {
    if (!trialEndsAt) {
      return diagnostic(TrialDiagnosticStatus.MISSING_END_DATE, null, evaluatedAt, 'TRIAL_END_DATE_MISSING', {
        requiresReview: true,
      });
    }

    if (trialEndsAt <= evaluatedAt) {
      return diagnostic(TrialDiagnosticStatus.EXPIRED, trialEndsAt, evaluatedAt, 'TRIAL_END_DATE_REACHED', {
        daysRemaining: 0,
        isExpired: true,
        requiresReview: true,
      });
    }

    return diagnostic(TrialDiagnosticStatus.ACTIVE, trialEndsAt, evaluatedAt, 'TRIAL_END_DATE_IN_FUTURE', {
      daysRemaining: Math.max(1, Math.ceil((trialEndsAt.getTime() - evaluatedAt.getTime()) / DAY_MS)),
      isActive: true,
    });
  }

  if (trialEndsAt) {
    return diagnostic(
      TrialDiagnosticStatus.DATE_PRESENT_OUTSIDE_TRIAL,
      trialEndsAt,
      evaluatedAt,
      'TRIAL_END_DATE_PRESENT_OUTSIDE_TRIAL_STATUS',
      { requiresReview: true },
    );
  }

  return diagnostic(TrialDiagnosticStatus.NOT_APPLICABLE, null, evaluatedAt, 'TRIAL_DIAGNOSTIC_NOT_APPLICABLE');
}
