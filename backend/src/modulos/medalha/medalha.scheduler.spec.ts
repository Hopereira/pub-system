import { MedalhaScheduler } from './medalha.scheduler';
import { Cargo } from '../funcionario/enums/cargo.enum';

describe('MedalhaScheduler tenant forwarding', () => {
  it('passes each current tenant id with its employee to the service', async () => {
    const tenantRepository = { find: jest.fn().mockResolvedValue([{ id: 'tenant-a' }, { id: 'tenant-b' }]) };
    const funcionarioRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([{ id: 'employee-a', tenantId: 'tenant-a', nome: 'A' }])
        .mockResolvedValueOnce([{ id: 'employee-b', tenantId: 'tenant-b', nome: 'B' }]),
    };
    const medalhaService = { verificarNovasMedalhas: jest.fn().mockResolvedValue([]) };
    const scheduler = new MedalhaScheduler(funcionarioRepository as any, tenantRepository as any, medalhaService as any);

    await scheduler.verificarMedalhasGarcons();

    expect(funcionarioRepository.find).toHaveBeenNthCalledWith(1, { where: { cargo: Cargo.GARCOM, tenantId: 'tenant-a' } });
    expect(funcionarioRepository.find).toHaveBeenNthCalledWith(2, { where: { cargo: Cargo.GARCOM, tenantId: 'tenant-b' } });
    expect(medalhaService.verificarNovasMedalhas).toHaveBeenNthCalledWith(1, 'employee-a', 'tenant-a');
    expect(medalhaService.verificarNovasMedalhas).toHaveBeenNthCalledWith(2, 'employee-b', 'tenant-b');
  });
});
