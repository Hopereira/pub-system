import { PassThrough } from 'stream';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { GcsStorageService } from './gcs-storage.service';

describe('GcsStorageService tenant upload fence', () => {
  const tenantId = 'tenant-uuid-123';

  const makeService = () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: tenantId }])
        .mockResolvedValueOnce([{ id: tenantId }]),
    };
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: any) => unknown) => callback(manager)),
    };
    const service = new GcsStorageService(
      { get: (key: string) => key === 'GCS_BUCKET_NAME' ? 'synthetic-bucket' : undefined } as ConfigService,
      dataSource as unknown as DataSource,
      { hasTenant: () => true, getTenantId: () => tenantId } as any,
    );
    const stream = new PassThrough();
    const blob = {
      name: `tenants/${tenantId}/produtos/object.bin`,
      createWriteStream: jest.fn(() => stream),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    const bucket = { file: jest.fn((path?: string) => ({ ...blob, name: path ?? blob.name })) };
    (service as any).storage = { bucket: jest.fn(() => bucket) };

    return { service, manager, dataSource, stream, bucket, blob };
  };

  it('holds the matching tenant lock until the GCS upload finishes', async () => {
    const { service, manager, dataSource, stream, bucket, blob } = makeService();
    const upload = service.uploadFile({
      originalname: 'image.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, 'produtos');

    await new Promise((resolve) => setImmediate(resolve));
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.query.mock.calls[0]).toEqual([
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [tenantId],
    ]);
    expect(manager.query.mock.calls[2]).toEqual([
      'SELECT id FROM tenants WHERE id = $1 FOR KEY SHARE',
      [tenantId],
    ]);
    expect(bucket.file).toHaveBeenCalledTimes(1);
    expect(blob.createWriteStream).toHaveBeenCalledTimes(1);

    await expect(upload).resolves.toContain(`tenants/${tenantId}/produtos/`);
    expect(stream.writableFinished).toBe(true);
    expect(manager.query).toHaveBeenCalledTimes(4);
  });

  it('does not write an object after the tenant has been removed', async () => {
    const { service, manager, bucket } = makeService();
    manager.query.mockReset();
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await expect(service.uploadFile({
      originalname: 'image.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, 'produtos')).rejects.toThrow('Tenant inexistente');
    expect(bucket.file).not.toHaveBeenCalled();
  });

  it('compensates a completed GCS write when the tenant fence is lost before commit', async () => {
    const { service, manager, bucket, blob } = makeService();
    manager.query.mockReset();
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: tenantId }])
      .mockResolvedValueOnce([]);

    await expect(service.uploadFile({
      originalname: 'image.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, 'produtos')).rejects.toThrow('Tenant inexistente');
    expect(blob.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    expect(bucket.file).toHaveBeenCalledTimes(2);
  });

  it('requires a custom support key to stay inside its tenant prefix', async () => {
    const { service, bucket, dataSource } = makeService();
    await expect(service.uploadFileWithKey({
      originalname: 'attachment.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, 'tenants/other/support/object.bin', tenantId)).rejects.toThrow(
      'Chave de storage não pertence ao tenant informado',
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(bucket.file).not.toHaveBeenCalled();
  });

  it('routes legacy tenant paths through the same fence and rejects an unbound tenant path', async () => {
    const { service, dataSource, manager, bucket, stream } = makeService();
    const upload = service.uploadFileLegacy({
      originalname: 'legacy.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, `tenants/${tenantId}/legacy`);

    await expect(upload).resolves.toContain(`tenants/${tenantId}/legacy/`);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.query.mock.calls[0]).toEqual([
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [tenantId],
    ]);
    expect(stream.writableFinished).toBe(true);

    await expect(service.uploadFileLegacy({
      originalname: 'legacy.bin',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('synthetic'),
    } as any, 'tenants/other/legacy')).rejects.toThrow('contexto do tenant correspondente');
    expect(bucket.file).toHaveBeenCalledTimes(1);
  });
});
