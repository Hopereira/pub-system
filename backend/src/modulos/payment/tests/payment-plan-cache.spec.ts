import { PaymentService } from '../payment.service';
import { FeatureGuard } from '../../../common/tenant/guards/feature.guard';

describe('PaymentService — invalidacao de cache ao ativar plano', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deve invalidar cache do tenant quando pagamento ativa plano', async () => {
    const tenant = {
      id: 'tenant-1',
      nome: 'Pub Teste',
      plano: 'BASIC',
    };
    const tenantRepository = {
      findOne: jest.fn().mockResolvedValue(tenant),
      save: jest.fn(async (data) => data),
    };
    const invalidateSpy = jest.spyOn(FeatureGuard, 'invalidateCache').mockImplementation();

    const service = new PaymentService(
      {} as any,
      {} as any,
      {} as any,
      tenantRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await (service as any).activatePlan('tenant-1', 'PRO');

    expect(tenantRepository.save).toHaveBeenCalledWith(expect.objectContaining({ plano: 'PRO' }));
    expect(invalidateSpy).toHaveBeenCalledWith('tenant-1');
  });
});
