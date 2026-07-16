import { TrialExpirationTransitionService, TRIAL_EXPIRATION_TRANSITION_CONFIRMATION } from './trial-expiration-transition.service';
import { LifecycleType, TenantPlano, TenantStatus } from '../entities/tenant.entity';

describe('TrialExpirationTransitionService', () => {
  const expiredTenant: any = { id: '11111111-1111-4111-8111-111111111111', slug: 'expired', status: TenantStatus.TRIAL, plano: TenantPlano.PRO, lifecycleType: LifecycleType.NORMAL, trialEndsAt: new Date('2020-01-01') };
  const freePlan: any = { id: '22222222-2222-4222-8222-222222222222', code: TenantPlano.FREE, isActive: true };

  it('preview seleciona somente EXPIRE_TO_FREE sem mutar o tenant', async () => {
    const manager: any = { getRepository: (entity: any) => entity.name === 'Plan' ? { findOne: jest.fn().mockResolvedValue(freePlan) } : { find: jest.fn().mockResolvedValue([]) } };
    const tenants: any = { find: jest.fn().mockResolvedValue([expiredTenant]) };
    const service = new TrialExpirationTransitionService(tenants, { manager } as any);
    const result = await service.preview();
    expect(result.candidateCount).toBe(1);
    expect(result.candidates[0]).toEqual(expect.objectContaining({ trialPolicyDecision: 'EXPIRE_TO_FREE', recommendedPlan: TenantPlano.FREE }));
    expect(expiredTenant).toEqual(expect.objectContaining({ status: TenantStatus.TRIAL, plano: TenantPlano.PRO }));
  });

  it('rejeita execute sem confirmação literal', async () => {
    const service = new TrialExpirationTransitionService({} as any, {} as any);
    await expect(service.execute({ confirmation: 'nope', expectedCandidateCount: 0 }, {})).rejects.toThrow();
    await expect(service.execute({ confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION, expectedCandidateCount: -1 }, {})).rejects.toThrow();
  });
});
