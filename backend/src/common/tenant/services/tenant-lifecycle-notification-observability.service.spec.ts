import { TenantLifecycleNotificationObservabilityService } from './tenant-lifecycle-notification-observability.service';
import { LifecycleType, TenantPlano, TenantStatus } from '../entities/tenant.entity';

const tenant = { id: '11111111-1111-4111-8111-111111111111', slug: 'safe', lifecycleType: LifecycleType.NORMAL, status: TenantStatus.TRIAL, plano: TenantPlano.BASIC, trialEndsAt: new Date(Date.now() + 3 * 86400000) };
describe('TenantLifecycleNotificationObservabilityService', () => {
  it('uses two batched reads, sanitizes timeline metadata and keeps summary math closed', async () => {
    const tenants = { find: jest.fn().mockResolvedValue([tenant]) };
    const timeline = { find: jest.fn().mockResolvedValue([{ id: 'event-1', tenantId: tenant.id, type: 'paid_subscription_activated', createdAt: new Date(), metadata: { email: 'owner@example.com', accessToken: 'secret' } }]) };
    const result = await new TenantLifecycleNotificationObservabilityService(tenants as any, timeline as any).preview();
    expect(tenants.find).toHaveBeenCalledTimes(1); expect(timeline.find).toHaveBeenCalledTimes(1);
    expect(result.summaryScope).toBe('PAGE');
    expect(Object.values(result.summary.byDomain).reduce((a:number,b:number)=>a+b,0)).toBe(result.items.length);
    expect(Object.values(result.summary.byType).reduce((a:number,b:number)=>a+b,0)).toBe(result.items.length);
    expect(result.summary.existingCommunicationCount + result.summary.missingCommunicationCount).toBe(result.items.length);
    expect(JSON.stringify(result)).not.toContain('owner@example.com'); expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('rejects invalid filters and returns an empty page safely', async () => {
    const service = new TenantLifecycleNotificationObservabilityService({ find: jest.fn().mockResolvedValue([]) } as any, { find: jest.fn() } as any);
    await expect(service.preview({ domain: 'BAD' as any })).rejects.toThrow('domain invalid');
    await expect(service.preview({ eligible: 'abc' })).rejects.toThrow('Boolean filter invalid');
    expect((await service.preview()).items).toEqual([]);
  });
});
