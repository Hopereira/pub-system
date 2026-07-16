import { TenantStatus } from '../entities/tenant.entity';
import { applyTenantStatusTransition } from './tenant-status-transition.util';

const END_DATE = new Date('2026-07-23T12:00:00.000Z');

function tenant(status: TenantStatus, trialEndsAt: Date | null = END_DATE) {
  return { status, trialEndsAt } as any;
}

describe('applyTenantStatusTransition', () => {
  it.each([TenantStatus.ATIVO, TenantStatus.INATIVO, TenantStatus.SUSPENSO])(
    'clears trialEndsAt when transitioning TRIAL to %s',
    (nextStatus) => {
      const subject = tenant(TenantStatus.TRIAL);

      const snapshot = applyTenantStatusTransition(subject, nextStatus);

      expect(subject).toMatchObject({ status: nextStatus, trialEndsAt: null });
      expect(snapshot).toMatchObject({
        previousStatus: TenantStatus.TRIAL,
        previousTrialEndsAt: END_DATE,
        trialEndDateCleared: true,
      });
    },
  );

  it.each([TenantStatus.ATIVO, TenantStatus.INATIVO])(
    'clears a residual end date when reactivating %s to ATIVO',
    (previousStatus) => {
      const subject = tenant(previousStatus);

      const snapshot = applyTenantStatusTransition(subject, TenantStatus.ATIVO);

      expect(subject.trialEndsAt).toBeNull();
      expect(snapshot.trialEndDateCleared).toBe(true);
    },
  );

  it('preserves the date for a TRIAL to TRIAL transition', () => {
    const subject = tenant(TenantStatus.TRIAL);

    const snapshot = applyTenantStatusTransition(subject, TenantStatus.TRIAL);

    expect(subject).toMatchObject({ status: TenantStatus.TRIAL, trialEndsAt: END_DATE });
    expect(snapshot.trialEndDateCleared).toBe(false);
  });

  it('does not invent a date when entering TRIAL', () => {
    const subject = tenant(TenantStatus.ATIVO, null);

    applyTenantStatusTransition(subject, TenantStatus.TRIAL);

    expect(subject).toMatchObject({ status: TenantStatus.TRIAL, trialEndsAt: null });
  });
});
