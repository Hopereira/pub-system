import { MedalhaScheduler } from './medalha.scheduler';
import { MedalhaService } from './medalha.service';
import { Tenant } from '../../common/tenant/entities/tenant.entity';

describe('MedalhaScheduler tenant admission boundary', () => {
  it('processes active tenants in deterministic order and isolates a denied tenant batch', async () => {
    const tenantA = { id: 'tenant-a' } as Tenant;
    const tenantB = { id: 'tenant-b' } as Tenant;
    const tenantRepository: any = {
      find: jest.fn().mockResolvedValue([tenantA, tenantB]),
    };
    const medalhaService: any = {
      verificarNovasMedalhasTenant: jest.fn()
        .mockResolvedValueOnce([{ garcomId: 'g-a', nome: 'A', medalhas: [{ id: 'm-a' }] }])
        .mockRejectedValueOnce(new Error('maintenance active')),
    };
    const scheduler = new MedalhaScheduler(tenantRepository, medalhaService as MedalhaService);

    await scheduler.verificarMedalhasGarcons();

    expect(tenantRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'ATIVO' },
      select: ['id'],
      order: { id: 'ASC' },
    }));
    expect(medalhaService.verificarNovasMedalhasTenant).toHaveBeenNthCalledWith(1, 'tenant-a');
    expect(medalhaService.verificarNovasMedalhasTenant).toHaveBeenNthCalledWith(2, 'tenant-b');
    expect(medalhaService.verificarNovasMedalhasTenant).toHaveBeenCalledTimes(2);
  });
});
