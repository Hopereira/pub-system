import { BadRequestException } from '@nestjs/common';
import { TenantSettingsService } from './tenant-settings.service';

describe('TenantSettingsService', () => {
  const createService = () =>
    new TenantSettingsService(
      {} as any,
      { log: jest.fn() } as any,
      {} as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
      { find: jest.fn() } as any,
    );

  it('rejeita type invalido em chamadas internas ao service', async () => {
    const service = createService();

    await expect(
      service.exportTenantData('invalid' as any, 'tenant-1'),
    ).rejects.toThrow(BadRequestException);
  });
});
