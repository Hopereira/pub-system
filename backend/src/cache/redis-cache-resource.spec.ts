import { Test } from '@nestjs/testing';
import { RedisCacheResource } from './redis-cache-resource';

function clientMock(overrides: Partial<Record<'isOpen' | 'isReady', boolean>> = {}) {
  return {
    isOpen: true,
    isReady: true,
    connect: jest.fn().mockResolvedValue(undefined),
    quit: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('RedisCacheResource', () => {
  it('closes an open client once and is idempotent', async () => {
    const client = clientMock();
    const resource = RedisCacheResource.forTest(client);

    await resource.close();
    await resource.close();

    expect(client.quit).toHaveBeenCalledTimes(1);
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('is closed by the Nest module lifecycle', async () => {
    const client = clientMock();
    const resource = RedisCacheResource.forTest(client);
    const moduleRef = await Test.createTestingModule({
      providers: [{ provide: RedisCacheResource, useValue: resource }],
    }).compile();

    await moduleRef.close();

    expect(client.quit).toHaveBeenCalledTimes(1);
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('does nothing for an already closed client', async () => {
    const client = clientMock({ isOpen: false, isReady: false });
    const resource = RedisCacheResource.forTest(client);

    await resource.onModuleDestroy();

    expect(client.quit).not.toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('does nothing when Redis is not configured', async () => {
    const resource = RedisCacheResource.forTest();

    await resource.onModuleDestroy();

    expect(resource.getStore()).toBeUndefined();
  });

  it('falls back to disconnect when graceful quit fails', async () => {
    const client = clientMock();
    client.quit.mockRejectedValueOnce(new Error('quit failed'));
    const resource = RedisCacheResource.forTest(client);

    await resource.close();

    expect(client.quit).toHaveBeenCalledTimes(1);
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });
});
