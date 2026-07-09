import { SuperAdminService } from '../services/super-admin.service';
import { FeatureGuard } from '../guards/feature.guard';

describe('SuperAdminService — invalidacao de cache ao trocar plano', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deve invalidar cache daquele tenant ao trocar plano', async () => {
    const tenant = {
      id: 'tenant-1',
      slug: 'pub-teste',
      plano: 'BASIC',
    };
    const tenantRepository = {
      findOne: jest.fn().mockResolvedValue(tenant),
      save: jest.fn(async (data) => data),
    };
    const auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };
    const timeline = {
      recordEvent: jest.fn(),
    };
    const invalidateSpy = jest.spyOn(FeatureGuard, 'invalidateCache').mockImplementation();

    const service = new SuperAdminService(
      timeline as any,
      tenantRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      auditService as any,
      {} as any,
    );

    await service.changeTenantPlan('tenant-1', 'PRO', 'upgrade manual');

    expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({ plano: 'PRO' }));
    expect(invalidateSpy).toHaveBeenCalledWith('tenant-1');
  });
});
