import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { TenantRecoveryIntegrityVerifier } from '../tenant-recovery-integrity-verifier';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';
import { TENANT_RECOVERY_REGISTRY_VERSION } from '../tenant-recovery-manifest.contract';
import { TenantRecoveryPointError, TenantRecoveryPointService } from '../tenant-recovery-point.service';
import { TenantRecoveryPointObjectStorage } from '../tenant-recovery-point-storage';

const tenantA = '123e4567-e89b-42d3-a456-426614174000';
const tenantB = '123e4567-e89b-42d3-a456-426614174001';
const pointId = '123e4567-e89b-42d3-a456-426614174002';
const operationId = '123e4567-e89b-42d3-a456-426614174003';
const migrations = [
  { name: 'CreateTenantRecoveryMaintenance1795130000000', timestamp: 1795130000000 },
  { name: 'CreateTenantRecoveryPoints1795140000000', timestamp: 1795140000000 },
];

const sha256 = (value: Buffer) => createHash('sha256').update(value).digest('hex');

function recoveryPointFixture() {
  const schemaVersion = `typeorm:${TENANT_RECOVERY_REGISTRY_VERSION}:${sha256(Buffer.from(
    `registry:${TENANT_RECOVERY_REGISTRY_VERSION}\n${migrations.map(({ timestamp, name }) => `${timestamp}:${name}`).join('\n')}`,
  ))}`;
  const objectPrefix = `tenant-recovery/tenants/${tenantA}/recovery-points/${pointId}/`;
  const entities = TENANT_RECOVERY_ENTITY_REGISTRY
    .filter((entry) => entry.includePolicy !== 'EXCLUDE')
    .sort((left, right) => left.futureCaptureOrder - right.futureCaptureOrder);
  const artifactFiles = entities.map((entry) => {
    const path = `database/${entry.tableName}.jsonl.gz`;
    const contents = Buffer.from(`synthetic ${entry.entityName} data`);
    return { entry, path, contents, checksumSha256: sha256(contents) };
  });
  const manifest = {
    formatVersion: '1',
    packageId: 'fixture-package',
    sourceTenantId: tenantA.toUpperCase(),
    createdAt: '2026-12-23T12:00:00.000Z',
    registryVersion: TENANT_RECOVERY_REGISTRY_VERSION,
    redactionPolicyVersion: '1',
    schemaVersion,
    applicationVersion: 'synthetic-test',
    migrationVersion: schemaVersion,
    packageArtifactStorage: { stored: false },
    tenantBusinessFiles: { included: false },
    capabilities: { productionRestore: false, isolatedRestoreTest: false },
    checksums: { algorithm: 'sha256' },
    dataClassifications: [],
    exclusions: [],
    entities: artifactFiles.map(({ entry, path, contents, checksumSha256 }) => ({
      entityName: entry.entityName,
      tableName: entry.tableName,
      classification: entry.classification,
      path,
      count: 1,
      sizeBytes: contents.length,
      checksumSha256,
      futureCaptureOrder: entry.futureCaptureOrder,
      excludedFields: entry.excludedFields,
      scopeStrategy: entry.scopeStrategy,
      dependencies: entry.dependencies,
      dataClassification: entry.dataClassification,
      columnPolicies: [],
    })),
  };
  const files = new Map<string, Buffer>(artifactFiles.map(({ path, contents }) => [path, contents]));
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
  files.set('checksums.sha256', Buffer.from(
    `${artifactFiles.map(({ path, checksumSha256 }) => `${checksumSha256}  ${path}`).sort().join('\n')}\n`,
  ));
  const manifestSha256 = sha256(files.get('manifest.json')!);
  const metadata = {
    formatVersion: '1',
    id: pointId,
    tenantId: tenantA,
    operationId,
    schemaVersion,
    registryVersion: TENANT_RECOVERY_REGISTRY_VERSION,
    applicationVersion: manifest.applicationVersion,
    migrationVersion: manifest.migrationVersion,
    manifestSha256,
    immutableEntityNames: entities
      .filter((entry) => entry.dataClassification.some((classification) =>
        ['FINANCIAL', 'ACCOUNTING', 'COMMERCIAL', 'CONTRACTUAL'].includes(classification),
      ))
      .map((entry) => entry.entityName)
      .sort(),
    artifacts: [...files.entries()].map(([path, contents]) => ({ path, sha256: sha256(contents), sizeBytes: contents.length })),
  };
  const metadataBytes = Buffer.from(JSON.stringify(metadata));
  files.set('recovery-point.json', metadataBytes);
  const storedObjects = new Map([...files.entries()].map(([path, contents]) => [`${objectPrefix}${path}`, contents]));
  const row = {
    id: pointId,
    tenant_id: tenantA,
    operation_id: operationId,
    state: 'READY',
    object_prefix: objectPrefix,
    manifest_sha256: manifestSha256,
    metadata_sha256: sha256(metadataBytes),
    schema_version: schemaVersion,
    registry_version: TENANT_RECOVERY_REGISTRY_VERSION,
    object_count: files.size,
    size_bytes: [...files.values()].reduce((total, contents) => total + contents.length, 0),
  };
  const query = jest.fn(async (sql: string, parameters: unknown[] = []) => {
    if (sql.includes('FROM public."migrations"')) {
      return migrations.map(({ name, timestamp }, index) => ({ id: index + 1, name, timestamp }));
    }
    if (sql.includes('FROM tenant_recovery_points') && parameters[1] === tenantA) return [row];
    return [];
  });
  const source = Object.assign(Object.create(DataSource.prototype), {
    migrations: migrations.map(({ name }) => ({ name })),
    query,
    transaction: jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) =>
      work({ query }),
    ),
  }) as DataSource;
  const storage: TenantRecoveryPointObjectStorage = {
    prepare: jest.fn(async () => undefined),
    writeObject: jest.fn(async (key, contents) => { storedObjects.set(key, Buffer.from(contents)); }),
    readObject: jest.fn(async (key) => {
      const contents = storedObjects.get(key);
      if (!contents) throw new Error('synthetic object missing');
      return Buffer.from(contents);
    }),
    listPrefix: jest.fn(async (prefix) => [...storedObjects.keys()].filter((key) => key.startsWith(prefix)).sort()),
    deletePrefix: jest.fn(async (prefix) => {
      for (const key of storedObjects.keys()) if (key.startsWith(prefix)) storedObjects.delete(key);
    }),
  };
  return { source, storage, storedObjects, objectPrefix, schemaVersion, row };
}

describe('TenantRecoveryPointService', () => {
  it('reconciles a READY point after restart and opens a read-only handle', async () => {
    const fixture = recoveryPointFixture();
    const service = new TenantRecoveryPointService(
      fixture.source,
      fixture.storage,
      new TenantRecoveryIntegrityVerifier(),
    );

    const receipt = await service.verifyReadyPoint(tenantA, pointId, fixture.schemaVersion);
    expect(receipt).toMatchObject({ id: pointId, tenantId: tenantA });
    const opened = await service.openReadyPoint(tenantA, pointId, fixture.schemaVersion);
    expect(opened.receipt).toEqual(receipt);
    const paths = await opened.handle.list();
    expect(paths).toContain('manifest.json');
    expect(paths).toContain('checksums.sha256');
    const firstArtifact = paths.find((path) => path.startsWith('database/'))!;
    await expect(opened.handle.read(firstArtifact)).resolves.toBeInstanceOf(Buffer);

    fixture.storedObjects.set(`${fixture.objectPrefix}${firstArtifact}`, Buffer.from('tampered after restart'));
    await expect(opened.handle.read(firstArtifact)).rejects.toMatchObject({
      code: 'POINT_INTEGRITY_FAILED',
    });
  });

  it('rejects a cross-tenant point lookup and never enumerates the other tenant prefix', async () => {
    const fixture = recoveryPointFixture();
    const service = new TenantRecoveryPointService(
      fixture.source,
      fixture.storage,
      new TenantRecoveryIntegrityVerifier(),
    );

    await expect(service.verifyReadyPoint(tenantB, pointId, fixture.schemaVersion)).rejects.toMatchObject({
      code: 'POINT_NOT_FOUND',
    } satisfies Partial<TenantRecoveryPointError>);
    expect(fixture.source.query).toHaveBeenCalledWith(expect.stringContaining('tenant_id = $2::uuid'), [pointId, tenantB]);
    const contextCall = fixture.source.query.mock.calls.findIndex(([sql]) =>
      String(sql).includes("set_config('app.current_tenant_id'"));
    const pointCall = fixture.source.query.mock.calls.findIndex(([sql]) =>
      String(sql).includes('FROM tenant_recovery_points'));
    expect(contextCall).toBeGreaterThanOrEqual(0);
    expect(contextCall).toBeLessThan(pointCall);
    expect(fixture.source.query.mock.calls[contextCall]).toEqual([
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [tenantB],
    ]);
    expect(fixture.storage.listPrefix).not.toHaveBeenCalled();
  });

  it('rejects an unexpected extra object in the recovery point prefix', async () => {
    const fixture = recoveryPointFixture();
    fixture.storedObjects.set(`${fixture.objectPrefix}unexpected.bin`, Buffer.from('synthetic'));
    const service = new TenantRecoveryPointService(
      fixture.source,
      fixture.storage,
      new TenantRecoveryIntegrityVerifier(),
    );

    await expect(service.verifyReadyPoint(tenantA, pointId, fixture.schemaVersion)).rejects.toMatchObject({
      code: 'POINT_INTEGRITY_FAILED',
    });
  });
});
