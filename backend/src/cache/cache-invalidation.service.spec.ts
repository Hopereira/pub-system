import { CacheInvalidationService } from './cache-invalidation.service';
import { RedisCacheResource } from './redis-cache-resource';

describe('CacheInvalidationService tenant epochs', () => {
  const cache = { del: jest.fn().mockResolvedValue(true) } as any;

  beforeEach(() => jest.clearAllMocks());

  it('includes tenant-scoped shared epochs in every generated key', async () => {
    const resource = {
      isRedisConfigured: () => true,
      getTenantCacheEpoch: jest.fn(async (tenantId: string) => tenantId === 'tenant-a' ? '4:7' : '4:2'),
    } as unknown as RedisCacheResource;
    const service = new CacheInvalidationService(cache, undefined, undefined, resource);

    const keyA = await service.generateCacheKey('produtos', 'all', 'tenant-a');
    const keyB = await service.generateCacheKey('produtos', 'all', 'tenant-b');

    expect(keyA).toBe('produtos:tenant-a:epoch:4:7:all');
    expect(keyB).toBe('produtos:tenant-b:epoch:4:2:all');
    expect(keyA).not.toBe(keyB);
  });

  it('fails closed when the shared epoch cannot be read', async () => {
    const resource = {
      isRedisConfigured: () => true,
      getTenantCacheEpoch: jest.fn().mockResolvedValue(null),
    } as unknown as RedisCacheResource;
    const service = new CacheInvalidationService(cache, undefined, undefined, resource);

    await expect(service.generateCacheKey('produtos', 'all', 'tenant-a')).resolves.toBeNull();
  });

  it('increments only the requested tenant epoch and changes only its future keys', async () => {
    const epochs = new Map([['tenant-a', 0], ['tenant-b', 0]]);
    const resource = {
      isRedisConfigured: () => true,
      getTenantCacheEpoch: jest.fn(async (tenantId: string) => `0:${epochs.get(tenantId)}`),
      incrementTenantCacheEpoch: jest.fn(async (tenantId: string) => {
        epochs.set(tenantId, (epochs.get(tenantId) ?? 0) + 1);
        return true;
      }),
    } as unknown as RedisCacheResource;
    const service = new CacheInvalidationService(cache, undefined, undefined, resource);
    const beforeA = await service.generateCacheKey('produtos', 'all', 'tenant-a');
    const beforeB = await service.generateCacheKey('produtos', 'all', 'tenant-b');

    await service.invalidateTenantCache('tenant-a');

    const afterA = await service.generateCacheKey('produtos', 'all', 'tenant-a');
    const afterB = await service.generateCacheKey('produtos', 'all', 'tenant-b');
    expect(resource.incrementTenantCacheEpoch).toHaveBeenCalledTimes(1);
    expect(resource.incrementTenantCacheEpoch).toHaveBeenCalledWith('tenant-a');
    expect(afterA).not.toBe(beforeA);
    expect(afterB).toBe(beforeB);
  });

  it('preserves the tenant delimiter when invalidating entity keys with overlapping tenant IDs', async () => {
    const tenantA = 'tenant-a';
    const tenantAB = 'tenant-ab';
    const service = new CacheInvalidationService(cache, undefined, undefined, undefined);
    const keyA = await service.generateCacheKey('produtos', 'all', tenantA);
    const keyAB = await service.generateCacheKey('produtos', 'all', tenantAB);
    if (!keyA || !keyAB) throw new Error('Expected tenant-scoped cache keys');
    CacheInvalidationService.trackKey(keyA);
    CacheInvalidationService.trackKey(keyAB);

    try {
      await expect(service.invalidatePattern(`produtos:${tenantA}:*`)).resolves.toBe(1);

      expect(cache.del).toHaveBeenCalledTimes(1);
      expect(cache.del).toHaveBeenCalledWith(keyA);
      expect(cache.del).not.toHaveBeenCalledWith(keyAB);
    } finally {
      CacheInvalidationService.removeKey(keyA);
      CacheInvalidationService.removeKey(keyAB);
    }
  });

  it('uses process-local epochs only when Redis is not configured', async () => {
    const tenantId = `local-${Date.now()}-${Math.random()}`;
    const service = new CacheInvalidationService(cache, undefined, undefined, undefined);
    const before = await service.generateCacheKey('produtos', 'all', tenantId);

    await service.invalidateTenantCache(tenantId);

    const after = await service.generateCacheKey('produtos', 'all', tenantId);
    expect(before).toContain(':epoch:local:0:');
    expect(after).toContain(':epoch:local:1:');
  });
});
