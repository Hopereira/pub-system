import { createHash } from 'node:crypto';
import { GcsStorageService } from './gcs-storage.service';

describe('GcsStorageService tenant recovery objects', () => {
  const tenant = '11111111-1111-4111-8111-111111111111';
  const prefix = `tenant-recovery/tenants/${tenant}/recovery-points/point-a/`;
  const key = `${prefix}manifest.json`;
  const bytes = Buffer.from('{"tenant":"a"}');
  const sha = createHash('sha256').update(bytes).digest('hex');
  let stored: Buffer | undefined;
  let metadata: Record<string, unknown> = {};
  const save = jest.fn(async (content: Buffer, options: any) => { stored = Buffer.from(content); metadata = options.metadata.metadata; });
  const download = jest.fn(async () => [stored!]);
  const getMetadata = jest.fn(async () => [{ metadata }]);
  const file = { save, download, getMetadata, delete: jest.fn() };
  const bucket = { file: jest.fn(() => file), getFiles: jest.fn(async () => [[{ name: key }]]), getMetadata: jest.fn(async () => [{}]) };
  const storage = { bucket: jest.fn(() => bucket) };
  const config = { get: (name: string) => ({ TENANT_RECOVERY_GCS_BUCKET: 'synthetic-bucket', TENANT_RECOVERY_GCS_KMS_KEY: 'projects/test/locations/global/keyRings/test/cryptoKeys/recovery' } as Record<string,string>)[name] };
  const service = new GcsStorageService(config as any, undefined);

  beforeEach(() => { stored = undefined; metadata = {}; save.mockClear(); download.mockClear(); getMetadata.mockClear(); (service as any).storage = storage; });

  it('writes immutably with configured KMS key and verifies bytes on read-back', async () => {
    await service.writeTenantRecoveryObject(key, bytes, sha);
    expect(save).toHaveBeenCalledWith(bytes, expect.objectContaining({ kmsKeyName: expect.any(String), preconditionOpts: { ifGenerationMatch: 0 } }));
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('rejects a key outside the tenant recovery prefix before storage access', async () => {
    await expect(service.readTenantRecoveryObject(`tenant-recovery/tenants/22222222-2222-4222-8222-222222222222/recovery-points/point-a/manifest.json`)).rejects.toThrow('Invalid tenant recovery object key');
  });

  it('fails closed when persisted content does not match its checksum metadata', async () => {
    stored = Buffer.from('tampered'); metadata = { objectScope: 'tenant-recovery', sha256: sha };
    await expect(service.readTenantRecoveryObject(key)).rejects.toThrow('integrity verification failed');
  });
});
