import { Test } from '@nestjs/testing';
import { EventEmitter } from 'events';
import { RedisCacheResource } from './redis-cache-resource';

function clientMock(overrides: Partial<Record<'isOpen' | 'isReady', boolean>> = {}) {
  return {
    isOpen: true,
    isReady: true,
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn().mockResolvedValue(null),
    incr: jest.fn().mockResolvedValue(1),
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

  it('invalidates old generations after observing an unavailable client without an error event', async () => {
    const values = new Map<string, number>();
    const client = Object.assign(new EventEmitter(), clientMock(), {
      get: jest.fn(async (key: string) => values.has(key) ? String(values.get(key)) : null),
      incr: jest.fn(async (key: string) => {
        const next = (values.get(key) ?? 0) + 1;
        values.set(key, next);
        return next;
      }),
    });
    const resource = RedisCacheResource.forTest(client, undefined, true);

    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBe('0:0');
    client.isReady = false;
    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBeNull();
    await expect(resource.incrementTenantCacheEpoch('tenant-a')).resolves.toBe(false);

    client.isReady = true;
    client.emit('ready');
    await new Promise((resolve) => setImmediate(resolve));

    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBe('1:0');
    expect(client.incr).toHaveBeenCalledWith('pubsystem:cache-epoch:v1:global');
    expect(client.incr).not.toHaveBeenCalledWith('pubsystem:cache-epoch:v1:tenant:tenant-a');
  });

  it('reconnects a closed configured client and bumps the shared epoch before returning a tenant epoch', async () => {
    const values = new Map<string, number>();
    const client = Object.assign(
      new EventEmitter(),
      clientMock({ isOpen: false, isReady: false }),
    );
    client.connect = jest.fn(async () => {
      client.isOpen = true;
      client.isReady = true;
    });
    client.get = jest.fn(async (key: string) => values.has(key) ? String(values.get(key)) : null);
    client.incr = jest.fn(async (key: string) => {
      const next = (values.get(key) ?? 0) + 1;
      values.set(key, next);
      return next;
    });
    const resource = RedisCacheResource.forTest(client, undefined, true);

    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBe('1:0');

    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.incr).toHaveBeenCalledWith('pubsystem:cache-epoch:v1:global');
  });

  it('keeps cache keys unavailable when recovery epoch bumps fail, then retries safely', async () => {
    jest.useFakeTimers();
    const values = new Map<string, number>();
    let failGlobalBumps = 2;
    const client = Object.assign(new EventEmitter(), clientMock(), {
      get: jest.fn(async (key: string) => values.has(key) ? String(values.get(key)) : null),
      incr: jest.fn(async (key: string) => {
        if (key === 'pubsystem:cache-epoch:v1:global' && failGlobalBumps > 0) {
          failGlobalBumps -= 1;
          throw new Error('synthetic Redis recovery failure');
        }
        const next = (values.get(key) ?? 0) + 1;
        values.set(key, next);
        return next;
      }),
    });
    const resource = RedisCacheResource.forTest(client, undefined, true);

    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBe('0:0');
    client.isReady = false;
    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBeNull();
    client.isReady = true;
    client.emit('ready');
    await Promise.resolve();

    // The ready-event bump failed, and a direct retry also fails. No old cache namespace is returned.
    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBeNull();
    jest.advanceTimersByTime(1000);

    await expect(resource.getTenantCacheEpoch('tenant-a')).resolves.toBe('1:0');
    expect(client.incr).toHaveBeenCalledTimes(3);
    jest.useRealTimers();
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
