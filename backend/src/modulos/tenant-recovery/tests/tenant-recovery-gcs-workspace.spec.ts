import { createHash } from 'crypto';
import { Writable } from 'stream';
import { GcsTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';

describe('GcsTenantRecoveryArtifactStore', () => {
  it('streams to a tenant and package bound prefix and verifies on finalize/read', async () => {
    const objects = new Map<string, Buffer>();
    const checksums = new Map<string, string>();
    const storage = {
      assertRecoveryStorageProtected: jest.fn().mockResolvedValue(undefined),
      createTenantRecoveryWriteStream: jest.fn((key: string) => new Writable({ write(chunk, _encoding, callback) { objects.set(key, Buffer.concat([objects.get(key) ?? Buffer.alloc(0), Buffer.from(chunk)])); callback(); } })),
      finalizeTenantRecoveryObject: jest.fn(async (key: string, checksum: string) => { checksums.set(key, checksum); }),
      getTenantRecoveryObjectSize: jest.fn(async (key: string) => objects.get(key)!.length),
      readTenantRecoveryObject: jest.fn(async (key: string) => { const value = objects.get(key)!; if (createHash('sha256').update(value).digest('hex') !== checksums.get(key)) throw new Error('checksum'); return value; }),
      listTenantRecoveryPrefix: jest.fn(async (prefix: string) => [...objects.keys()].filter((key) => key.startsWith(prefix))),
      deleteTenantRecoveryPrefix: jest.fn(async (prefix: string) => { for (const key of objects.keys()) if (key.startsWith(prefix)) objects.delete(key); }),
    };
    const tenantId = '11111111-1111-4111-8111-111111111111';
    const packageId = '22222222-2222-4222-8222-222222222222';
    const workspace = await new GcsTenantRecoveryArtifactStore(storage as any).createWorkspace(packageId, tenantId);
    const path = 'database/tenant.jsonl.gz';
    const stream = workspace.createWriteStream(path);
    stream.end(Buffer.from('synthetic encrypted-at-rest payload'));
    await new Promise<void>((resolve, reject) => { stream.once('finish', resolve); stream.once('error', reject); });
    const checksum = createHash('sha256').update(objects.get(`tenant-recovery/tenants/${tenantId}/recovery-points/${packageId}/${path}`)!).digest('hex');
    await workspace.finalize(path, checksum);
    expect(await workspace.read(path)).toEqual(Buffer.from('synthetic encrypted-at-rest payload'));
    expect(await workspace.size(path)).toBe(Buffer.byteLength('synthetic encrypted-at-rest payload'));
    expect(storage.createTenantRecoveryWriteStream).toHaveBeenCalledWith(`tenant-recovery/tenants/${tenantId}/recovery-points/${packageId}/${path}`);
    await workspace.dispose();
    expect(objects.size).toBe(1);
  });

  it('requires tenant identity before opening durable storage', async () => {
    const storage = { assertRecoveryStorageProtected: jest.fn() };
    await expect(new GcsTenantRecoveryArtifactStore(storage as any).createWorkspace('22222222-2222-4222-8222-222222222222')).rejects.toThrow('Tenant id is required');
    expect(storage.assertRecoveryStorageProtected).not.toHaveBeenCalled();
  });
});
