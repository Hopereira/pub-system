import { GcsStorageService } from './gcs-storage.service';

describe('GcsStorageService.deleteAllTenantFiles', () => {
  const tenantId = '123e4567-e89b-42d3-a456-426614174000';

  function buildService(files: any[]) {
    const service = Object.create(GcsStorageService.prototype) as GcsStorageService;
    const bucket = { getFiles: jest.fn().mockResolvedValue([files]) };
    Object.assign(service as any, {
      bucket: 'synthetic-bucket',
      storage: { bucket: jest.fn().mockReturnValue(bucket) },
      logger: { warn: jest.fn(), log: jest.fn(), error: jest.fn() },
    });
    return { service, bucket };
  }

  it('counts a concurrently missing object as already cleaned when metadata returns 404', async () => {
    const file = {
      name: `tenants/${tenantId}/produtos/item.jpg`,
      getMetadata: jest.fn().mockRejectedValue(Object.assign(new Error('Not Found'), { code: 404 })),
      delete: jest.fn(),
    };
    const { service } = buildService([file]);

    const result = await service.deleteAllTenantFiles(tenantId);

    expect(file.delete).not.toHaveBeenCalled();
    expect(result).toMatchObject({ objectCount: 1, deleted: 1, errors: 0 });
  });

  it('asks GCS to ignore objects concurrently removed after metadata was read', async () => {
    const file = {
      name: `tenants/${tenantId}/produtos/item.jpg`,
      getMetadata: jest.fn().mockResolvedValue([{ size: '10' }]),
      delete: jest.fn().mockResolvedValue([]),
    };
    const { service } = buildService([file]);

    const result = await service.deleteAllTenantFiles(tenantId);

    expect(file.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    expect(result).toMatchObject({ objectCount: 1, deleted: 1, errors: 0 });
  });

  it('still reports non-404 object failures as incomplete cleanup', async () => {
    const file = {
      name: `tenants/${tenantId}/produtos/item.jpg`,
      getMetadata: jest.fn().mockResolvedValue([{ size: '10' }]),
      delete: jest.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { code: 403 })),
    };
    const { service } = buildService([file]);

    const result = await service.deleteAllTenantFiles(tenantId);

    expect(result).toMatchObject({ objectCount: 1, deleted: 0, errors: 1 });
  });
});
