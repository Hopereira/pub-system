import { createHash } from 'crypto';
import { Writable } from 'stream';
import { GcsTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';

describe('GcsTenantRecoveryArtifactStore', () => {
  it('streams to a tenant and package bound prefix and verifies on finalize/read', async () => {
    const objects = new Map<string, Buffer>();
    const checksums = new Map<string, string>();
    const bucket = {
      getMetadata: jest.fn().mockResolvedValue([{ iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' }, encryption: { defaultKmsKeyName: 'projects/test/locations/global/keyRings/test/cryptoKeys/recovery' } }]),
      iam: { getPolicy: jest.fn().mockResolvedValue([{ bindings: [{ members: ['serviceAccount:synthetic@example.test'] }] }]) },
      file: jest.fn((key: string, fileOptions?: any) => ({
        createWriteStream: jest.fn(() => {
          const options = fileOptions;
          if (options?.preconditionOpts?.ifGenerationMatch === 0 && objects.has(key)) throw Object.assign(new Error('Object already exists'), { code: 412 });
          return new Writable({ write(chunk, _encoding, callback) { objects.set(key, Buffer.concat([objects.get(key) ?? Buffer.alloc(0), Buffer.from(chunk)])); callback(); } });
        }),
        setMetadata: jest.fn(async ({ metadata }: any) => { checksums.set(key, metadata.sha256); }),
        getMetadata: jest.fn(async () => [{ size: String(objects.get(key)?.length ?? 0), metadata: { sha256: checksums.get(key) } }]),
        download: jest.fn(async () => [objects.get(key)!]),
      })),
      getFiles: jest.fn(async ({ prefix }: { prefix: string }) => [[...objects.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name, delete: jest.fn(async () => { objects.delete(name); checksums.delete(name); }) }))]),
    };
    const storage = { bucket: jest.fn(() => bucket) };
    const tenantId = '11111111-1111-4111-8111-111111111111';
    const packageId = '22222222-2222-4222-8222-222222222222';
    const store = new GcsTenantRecoveryArtifactStore({ get: (key: string) => ({ TENANT_RECOVERY_GCS_BUCKET_NAME: 'private-recovery', TENANT_RECOVERY_GCS_KMS_KEY: 'projects/test/locations/global/keyRings/test/cryptoKeys/recovery' } as Record<string,string>)[key] } as any, { storage } as any);
    const workspace = await store.createWorkspace(packageId, tenantId);
    const path = 'database/tenant.jsonl.gz';
    const stream = workspace.createWriteStream(path);
    stream.end(Buffer.from('synthetic encrypted-at-rest payload'));
    await new Promise<void>((resolve, reject) => { stream.once('finish', resolve); stream.once('error', reject); });
    const checksum = createHash('sha256').update(objects.get(`tenant-recovery/tenants/${tenantId}/recovery-points/${packageId}/${path}`)!).digest('hex');
    await workspace.finalize(path, checksum);
    expect(await workspace.read(path)).toEqual(Buffer.from('synthetic encrypted-at-rest payload'));
    expect(await workspace.size(path)).toBe(Buffer.byteLength('synthetic encrypted-at-rest payload'));
    expect(storage.bucket).toHaveBeenCalledWith('private-recovery');
    expect(bucket.file).toHaveBeenCalledWith(`tenant-recovery/tenants/${tenantId}/recovery-points/${packageId}/${path}`, expect.objectContaining({ kmsKeyName: expect.any(String), preconditionOpts: { ifGenerationMatch: 0 } }));
    await expect(workspace.finalize(path, '0'.repeat(64))).rejects.toThrow('Persisted recovery artifact integrity verification failed');
    expect(() => workspace.createWriteStream(path)).toThrow();
    await workspace.abort();
    expect(objects.size).toBe(0);
    await workspace.dispose();
    expect(objects.size).toBe(0);
  });

  it('requires tenant identity before opening durable storage', async () => {
    const storage = { bucket: jest.fn() };
    const store = new GcsTenantRecoveryArtifactStore({ get: () => 'synthetic' } as any, { storage } as any);
    await expect(store.createWorkspace('22222222-2222-4222-8222-222222222222')).rejects.toThrow('Tenant id is required');
    expect(storage.bucket).not.toHaveBeenCalled();
  });

  it('rejects an unprotected private bucket before opening a workspace', async () => {
    const bucket = {
      getMetadata: jest.fn().mockResolvedValue([{ iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'inherited' }, encryption: { defaultKmsKeyName: 'wrong-key' } }]),
      iam: { getPolicy: jest.fn().mockResolvedValue([{ bindings: [] }]) },
      file: jest.fn(),
    };
    const storage = { bucket: jest.fn(() => bucket) };
    const config = { get: (key: string) => ({ TENANT_RECOVERY_GCS_BUCKET_NAME: 'private-recovery', TENANT_RECOVERY_GCS_KMS_KEY: 'expected-key' } as Record<string, string>)[key] };
    const store = new GcsTenantRecoveryArtifactStore(config as any, { storage } as any);
    await expect(store.createWorkspace('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111'))
      .rejects.toThrow('Tenant recovery GCS protection is not verified');
    expect(bucket.file).not.toHaveBeenCalled();
  });
});
