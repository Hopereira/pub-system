import { GcsStorageService } from './gcs-storage.service';

const tenantId = '123e4567-e89b-42d3-a456-426614174000';
const pointId = '123e4567-e89b-42d3-a456-426614174001';
const prefix = `tenant-recovery/tenants/${tenantId}/recovery-points/${pointId}/`;
const artifactKey = `${prefix}database/tenants.jsonl.gz`;

function serviceFor(bucket: Record<string, any>) {
  const service = Object.create(GcsStorageService.prototype) as GcsStorageService;
  Object.assign(service as any, {
    bucket: 'synthetic-bucket',
    storage: { bucket: jest.fn().mockReturnValue(bucket) },
    configService: { get: jest.fn().mockReturnValue('projects/test/locations/global/keyRings/test/cryptoKeys/recovery') },
    logger: { warn: jest.fn(), log: jest.fn(), error: jest.fn() },
  });
  return service;
}

describe('GcsStorageService tenant recovery storage', () => {
  it('verifies bucket-level public access prevention without changing policy', async () => {
    const bucket = {
      getMetadata: jest.fn().mockResolvedValue([{
        iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' },
        encryption: { defaultKmsKeyName: 'projects/test/locations/global/keyRings/test/cryptoKeys/recovery' },
      }]),
      iam: { getPolicy: jest.fn().mockResolvedValue([{ bindings: [{ members: ['serviceAccount:synthetic@example.test'] }] }]) },
    };
    const service = serviceFor(bucket);

    await expect(service.assertRecoveryStorageProtected()).resolves.toBeUndefined();

    expect(bucket.iam.getPolicy).toHaveBeenCalledWith({ requestedPolicyVersion: 3 });
  });

  it.each([
    ['public access prevention is missing', { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'inherited' }, []],
    ['uniform bucket-level access is missing', { uniformBucketLevelAccess: { enabled: false }, publicAccessPrevention: 'enforced' }, []],
    ['bucket policy grants public access', { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' }, [{ members: ['allUsers'] }]],
  ])('fails closed when %s', async (_label, iamConfiguration, bindings) => {
    const bucket = {
      getMetadata: jest.fn().mockResolvedValue([{ iamConfiguration, encryption: { defaultKmsKeyName: 'projects/test/locations/global/keyRings/test/cryptoKeys/recovery' } }]),
      iam: { getPolicy: jest.fn().mockResolvedValue([{ bindings }]) },
    };
    const service = serviceFor(bucket);

    await expect(service.assertRecoveryStorageProtected()).rejects.toThrow(
      'Recovery storage protection could not be verified',
    );
  });

  it('fails closed when the bucket default CMEK differs from the configured key', async () => {
    const bucket = {
      getMetadata: jest.fn().mockResolvedValue([{
        iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' },
        encryption: { defaultKmsKeyName: 'projects/test/locations/global/keyRings/other/cryptoKeys/key' },
      }]),
      iam: { getPolicy: jest.fn().mockResolvedValue([{ bindings: [] }]) },
    };
    const service = serviceFor(bucket);

    await expect(service.assertRecoveryStorageProtected()).rejects.toThrow(
      'Recovery storage protection could not be verified',
    );
  });

  it('fails closed before GCS writes when CMEK configuration is absent', async () => {
    const bucket = { file: jest.fn() };
    const service = serviceFor(bucket);
    (service as any).configService.get.mockReturnValue(undefined);
    const contents = Buffer.from('synthetic recovery artifact');
    const checksum = require('node:crypto').createHash('sha256').update(contents).digest('hex');

    await expect(service.writeTenantRecoveryObject(artifactKey, contents, checksum)).rejects.toThrow(
      'Recovery storage protection could not be verified',
    );
    expect(bucket.file).not.toHaveBeenCalled();
  });

  it('limits writes to the tenant and point prefix and creates objects once', async () => {
    const file = { save: jest.fn().mockResolvedValue(undefined) };
    const bucket = { file: jest.fn().mockReturnValue(file) };
    const service = serviceFor(bucket);
    const contents = Buffer.from('synthetic recovery artifact');
    const checksum = require('node:crypto').createHash('sha256').update(contents).digest('hex');

    await service.writeTenantRecoveryObject(artifactKey, contents, checksum);

    expect(file.save).toHaveBeenCalledWith(contents, expect.objectContaining({
      resumable: false,
      contentType: 'application/octet-stream',
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { cacheControl: 'private, no-store', metadata: { purpose: 'tenant-recovery-point', sha256: checksum } },
    }));
    await expect(service.writeTenantRecoveryObject(`${prefix}database/../other`, contents, checksum)).rejects.toThrow(
      'Invalid tenant recovery object key',
    );
    await expect(service.writeTenantRecoveryObject(artifactKey, contents, 'bad')).rejects.toThrow(
      'Invalid recovery artifact checksum',
    );
    expect(file.save).toHaveBeenCalledTimes(1);
  });

  it('reads and lists only a validated point prefix', async () => {
    const contents = Buffer.from('synthetic');
    const checksum = require('node:crypto').createHash('sha256').update(contents).digest('hex');
    const file = { download: jest.fn().mockResolvedValue([contents]), getMetadata: jest.fn().mockResolvedValue([{ metadata: { sha256: checksum } }]) };
    const bucket = {
      file: jest.fn().mockReturnValue(file),
      getFiles: jest.fn().mockResolvedValue([[{ name: `${prefix}recovery-point.json` }, { name: artifactKey }]]),
    };
    const service = serviceFor(bucket);

    await expect(service.readTenantRecoveryObject(`${prefix}recovery-point.json`)).resolves.toEqual(Buffer.from('synthetic'));
    await expect(service.listTenantRecoveryPrefix(prefix)).resolves.toEqual([
      artifactKey,
      `${prefix}recovery-point.json`,
    ]);
    expect(bucket.getFiles).toHaveBeenCalledWith({ prefix });
    await expect(service.listTenantRecoveryPrefix(prefix.slice(0, -1))).rejects.toThrow(
      'Invalid tenant recovery object key',
    );
    await expect(service.deleteTenantRecoveryPrefix(`${prefix}database/`)).rejects.toThrow(
      'Invalid tenant recovery object key',
    );
    await expect(service.readTenantRecoveryObject(`${prefix}database/../other`)).rejects.toThrow(
      'Invalid tenant recovery object key',
    );
  });

  it('rejects persisted bytes whose SHA-256 differs from the stored manifest metadata', async () => {
    const file = {
      download: jest.fn().mockResolvedValue([Buffer.from('tampered')]),
      getMetadata: jest.fn().mockResolvedValue([{ metadata: {
        sha256: require('node:crypto').createHash('sha256').update('original').digest('hex'),
      } }]),
    };
    const service = serviceFor({ file: jest.fn().mockReturnValue(file) });

    await expect(service.readTenantRecoveryObject(artifactKey)).rejects.toThrow(
      'Persisted recovery artifact integrity verification failed',
    );
  });

  it('publishes a streamed artifact only after attaching its SHA-256 and verifying readback', async () => {
    const contents = Buffer.from('synthetic streamed artifact');
    const checksum = require('node:crypto').createHash('sha256').update(contents).digest('hex');
    const file = {
      setMetadata: jest.fn().mockResolvedValue(undefined),
      download: jest.fn().mockResolvedValue([contents]),
      getMetadata: jest.fn().mockResolvedValue([{ metadata: { sha256: checksum } }]),
    };
    const service = serviceFor({ file: jest.fn().mockReturnValue(file) });

    await expect(service.finalizeTenantRecoveryObject(artifactKey, checksum)).resolves.toBeUndefined();

    expect(file.setMetadata).toHaveBeenCalledWith({
      metadata: { purpose: 'tenant-recovery-point', sha256: checksum },
    });
    expect(file.download).toHaveBeenCalledTimes(1);
    expect(file.getMetadata).toHaveBeenCalledTimes(1);
  });

  it('makes prefix cleanup idempotent while surfacing non-404 failures', async () => {
    const missingFile = { delete: jest.fn().mockResolvedValue([]) };
    const bucket = { getFiles: jest.fn().mockResolvedValue([[missingFile]]) };
    const service = serviceFor(bucket);

    await expect(service.deleteTenantRecoveryPrefix(prefix)).resolves.toBeUndefined();
    expect(missingFile.delete).toHaveBeenCalledWith({ ignoreNotFound: true });

    bucket.getFiles.mockResolvedValue([[{ delete: jest.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { code: 403 })) }]]);
    await expect(service.deleteTenantRecoveryPrefix(prefix)).rejects.toThrow('Recovery artifact cleanup failed');
  });

  it('counts concurrently removed tenant files as cleaned but preserves other errors', async () => {
    const metadataMissing = {
      name: `tenants/${tenantId}/produtos/metadata-gone.jpg`,
      getMetadata: jest.fn().mockRejectedValue(Object.assign(new Error('Not found'), { code: 404 })),
      delete: jest.fn(),
    };
    const deleteMissing = {
      name: `tenants/${tenantId}/produtos/delete-gone.jpg`,
      getMetadata: jest.fn().mockResolvedValue([{ size: '4' }]),
      delete: jest.fn().mockRejectedValue(Object.assign(new Error('Not found'), { code: 404 })),
    };
    const forbidden = {
      name: `tenants/${tenantId}/produtos/forbidden.jpg`,
      getMetadata: jest.fn().mockResolvedValue([{ size: '5' }]),
      delete: jest.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { code: 403 })),
    };
    const bucket = { getFiles: jest.fn().mockResolvedValue([[metadataMissing, deleteMissing, forbidden]]) };
    const service = serviceFor(bucket);

    await expect(service.deleteAllTenantFiles(tenantId)).resolves.toMatchObject({
      objectCount: 3,
      deleted: 2,
      errors: 1,
    });
    expect(deleteMissing.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    expect(metadataMissing.delete).not.toHaveBeenCalled();
  });
});
