import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { LocalTenantRecoveryArtifactStore, RecoveryWorkspace } from '../../src/modulos/tenant-recovery/tenant-recovery-artifact-store';
import { TenantRecoveryIntegrityVerifier } from '../../src/modulos/tenant-recovery/tenant-recovery-integrity-verifier';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../../src/modulos/tenant-recovery/tenant-recovery-entity.registry';
import { TENANT_RECOVERY_REGISTRY_VERSION } from '../../src/modulos/tenant-recovery/tenant-recovery-manifest.contract';
import { TenantRecoveryPointError, TenantRecoveryPointService } from '../../src/modulos/tenant-recovery/tenant-recovery-point.service';
import { TenantRecoveryPointObjectStorage } from '../../src/modulos/tenant-recovery/tenant-recovery-point-storage';
import { createIsolatedRecoveryPostgresContext } from '../helpers/isolated-recovery-postgres-context';

const sha256 = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const tenantA = randomUUID();
const tenantB = randomUUID();

class TempFilesystemRecoveryPointStorage implements TenantRecoveryPointObjectStorage {
  readonly root: string;
  writes = 0;
  failOnWrite: number | null = null;

  private constructor(root: string) { this.root = root; }

  static async create(): Promise<TempFilesystemRecoveryPointStorage> {
    return new TempFilesystemRecoveryPointStorage(await fs.mkdtemp(join(tmpdir(), 'pubsystem-recovery-point-')));
  }

  async prepare(): Promise<void> { await fs.mkdir(this.root, { recursive: true, mode: 0o700 }); }

  private pathFor(key: string): string {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/(?:manifest\.json|checksums\.sha256|recovery-point\.json|database\/.+)$/i.test(key)
      || key.includes('\\') || key.includes('\0') || key.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid recovery object path');
    }
    const result = resolve(this.root, ...key.split('/'));
    if (!result.startsWith(`${this.root}${sep}`)) throw new Error('Recovery object path escaped root');
    return result;
  }

  async writeObject(key: string, contents: Buffer, _checksumSha256: string): Promise<void> {
    this.writes++;
    if (this.failOnWrite === this.writes) throw new Error('synthetic object write failure');
    const path = this.pathFor(key);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, contents, { flag: 'wx', mode: 0o600 });
  }

  readObject(key: string): Promise<Buffer> { return fs.readFile(this.pathFor(key)); }

  tamperObject(key: string, contents: Buffer): Promise<void> {
    return fs.writeFile(this.pathFor(key), contents, { mode: 0o600 });
  }

  async deletePrefix(prefix: string): Promise<void> {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/$/i.test(prefix)) {
      throw new Error('Invalid recovery prefix');
    }
    const path = resolve(this.root, ...prefix.slice(0, -1).split('/'));
    if (!path.startsWith(`${this.root}${sep}`)) throw new Error('Recovery prefix escaped root');
    await fs.rm(path, { recursive: true, force: true });
  }

  async listPrefix(prefix: string): Promise<string[]> {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/$/i.test(prefix)) {
      throw new Error('Invalid recovery prefix');
    }
    return (await this.listObjects()).filter((objectKey) => objectKey.startsWith(prefix));
  }

  async listObjects(): Promise<string[]> {
    const result: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile()) result.push(relative(this.root, path).split(sep).join('/'));
      }
    };
    await visit(this.root);
    return result.sort();
  }

  async dispose(): Promise<void> { await fs.rm(this.root, { recursive: true, force: true }); }
}

async function createPackage(tenantId: string, schemaVersion: string) {
  const packageId = randomUUID();
  const workspace = await new LocalTenantRecoveryArtifactStore().createWorkspace(packageId);
  const entries = TENANT_RECOVERY_ENTITY_REGISTRY
    .filter((entry) => entry.includePolicy !== 'EXCLUDE')
    .sort((a, b) => a.futureCaptureOrder - b.futureCaptureOrder);
  const artifacts = entries.map((entry) => {
    const path = `database/${entry.tableName}.jsonl.gz`;
    const contents = Buffer.from(`synthetic recovery content ${entry.entityName}`, 'utf8');
    return { entry, path, contents, checksum: sha256(contents) };
  });
  const manifest = {
    formatVersion: '1', packageId, sourceTenantId: tenantId, createdAt: new Date().toISOString(),
    registryVersion: TENANT_RECOVERY_REGISTRY_VERSION, redactionPolicyVersion: '1',
    schemaVersion, applicationVersion: 'app-test-1', migrationVersion: 'migration-test-1',
    packageArtifactStorage: { stored: false }, tenantBusinessFiles: { included: false },
    capabilities: { productionRestore: false, isolatedRestoreTest: false }, checksums: { algorithm: 'sha256' },
    dataClassifications: [], exclusions: [],
    entities: artifacts.map(({ entry, path, contents, checksum }) => ({
      entityName: entry.entityName, tableName: entry.tableName, classification: entry.classification,
      path, count: 1, sizeBytes: contents.length, checksumSha256: checksum,
      futureCaptureOrder: entry.futureCaptureOrder, excludedFields: entry.excludedFields,
      scopeStrategy: entry.scopeStrategy, dependencies: entry.dependencies,
      dataClassification: entry.dataClassification, columnPolicies: [],
    })),
  };
  const checksums = `${artifacts.map(({ path, checksum }) => `${checksum}  ${path}`).sort().join('\n')}\n`;
  const files: Array<[string, Buffer]> = [
    ...artifacts.map(({ path, contents }) => [path, contents] as [string, Buffer]),
    ['checksums.sha256', Buffer.from(checksums, 'utf8')],
    ['manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8')],
  ];
  for (const [path, contents] of files) {
    await pipeline(Readable.from([contents]), workspace.createWriteStream(path));
    await workspace.finalize(path, sha256(contents));
  }
  const manifestBytes = await workspace.read('manifest.json');
  return { handle: workspace as RecoveryWorkspace, manifest, manifestSha256: sha256(manifestBytes), artifacts };
}

describe('TenantRecoveryPointService PostgreSQL + temp filesystem integration', () => {
  let context: Awaited<ReturnType<typeof createIsolatedRecoveryPostgresContext>>;
  let source: Awaited<ReturnType<typeof createIsolatedRecoveryPostgresContext>>['observer'];
  let storage: TempFilesystemRecoveryPointStorage;
  let service: TenantRecoveryPointService;
  let schemaVersion: string;
  const handles: RecoveryWorkspace[] = [];

  beforeAll(async () => {
    context = await createIsolatedRecoveryPostgresContext();
    source = context.observer;
    await source.query('DELETE FROM tenant_recovery_points WHERE tenant_id = ANY($1::uuid[])', [[tenantA, tenantB]]);
    storage = await TempFilesystemRecoveryPointStorage.create();
    service = new TenantRecoveryPointService(source, storage, new TenantRecoveryIntegrityVerifier());
    schemaVersion = await service.getCurrentSchemaVersion();
  });

  afterAll(async () => {
    if (source?.isInitialized) {
      await source.query('DELETE FROM tenant_recovery_points WHERE tenant_id = ANY($1::uuid[])', [[tenantA, tenantB]]);
    }
    await Promise.all(handles.map((handle) => handle.dispose()));
    if (storage) await storage.dispose();
    if (context) await context.cleanup();
  });

  it('persists a verified point for A only, with readback hashes and immutable finance markers', async () => {
    const pkg = await createPackage(tenantA, schemaVersion); handles.push(pkg.handle);
    const receipt = await service.createPreRestorePoint({
      tenantId: tenantA,
      operationId: randomUUID(),
      handle: pkg.handle,
      expectedManifestSha256: pkg.manifestSha256,
      expectedSchemaVersion: schemaVersion,
    });

    const rows = await source.query(
      'SELECT tenant_id::text, state, manifest_sha256, metadata_sha256, schema_version, registry_version, object_count, size_bytes FROM tenant_recovery_points WHERE id = $1::uuid',
      [receipt.id],
    ) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: tenantA, state: 'READY', manifest_sha256: pkg.manifestSha256, schema_version: schemaVersion });
    expect(rows[0].registry_version).toBe(TENANT_RECOVERY_REGISTRY_VERSION);
    expect(receipt.immutableEntityNames).toContain('PaymentTransaction');
    expect(receipt.immutableEntityNames).toContain('Subscription');
    expect(receipt.objectCount).toBe(pkg.artifacts.length + 3);
    expect(await storage.listPrefix(receipt.objectPrefix)).toEqual([
      ...pkg.artifacts.map(({ path }) => `${receipt.objectPrefix}${path}`),
      `${receipt.objectPrefix}checksums.sha256`,
      `${receipt.objectPrefix}manifest.json`,
      `${receipt.objectPrefix}recovery-point.json`,
    ].sort());
    expect(await source.query('SELECT id FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantB])).toHaveLength(0);

    const afterRestart = new TenantRecoveryPointService(source, storage, new TenantRecoveryIntegrityVerifier());
    await expect(afterRestart.verifyReadyPoint(tenantA, receipt.id, schemaVersion)).resolves.toMatchObject(receipt);
    const opened = await afterRestart.openReadyPoint(tenantA, receipt.id, schemaVersion);
    expect(opened.receipt).toMatchObject(receipt);
    const originalObject = await storage.readObject(`${receipt.objectPrefix}${pkg.artifacts[0].path}`);
    await storage.tamperObject(`${receipt.objectPrefix}${pkg.artifacts[0].path}`, Buffer.from('tampered after restart'));
    await expect(opened.handle.read(pkg.artifacts[0].path))
      .rejects.toMatchObject({ code: 'POINT_INTEGRITY_FAILED' });
    await expect(afterRestart.verifyReadyPoint(tenantA, receipt.id, schemaVersion))
      .rejects.toMatchObject({ code: 'POINT_INTEGRITY_FAILED' });
    await storage.tamperObject(`${receipt.objectPrefix}${pkg.artifacts[0].path}`, originalObject);
    await expect(opened.handle.read(pkg.artifacts[0].path)).resolves.toEqual(originalObject);
  });

  it('rejects wrong tenant, schema, registry and tampered package before writing storage', async () => {
    const validForB = await createPackage(tenantB, schemaVersion); handles.push(validForB.handle);
    const objectsBefore = await storage.listObjects();
    await expect(service.createPreRestorePoint({
      tenantId: tenantA, operationId: randomUUID(), handle: validForB.handle,
      expectedManifestSha256: validForB.manifestSha256, expectedSchemaVersion: schemaVersion,
    })).rejects.toMatchObject({ code: 'PACKAGE_TENANT_MISMATCH' });
    await expect(service.createPreRestorePoint({
      tenantId: tenantB, operationId: randomUUID(), handle: validForB.handle,
      expectedManifestSha256: validForB.manifestSha256, expectedSchemaVersion: 'schema-wrong',
    })).rejects.toMatchObject({ code: 'SCHEMA_VERSION_MISMATCH' });

    const invalidRegistry = await createPackage(tenantB, schemaVersion); handles.push(invalidRegistry.handle);
    (invalidRegistry.manifest as { registryVersion: string }).registryVersion = 'unsupported';
    const changedManifest = Buffer.from(JSON.stringify(invalidRegistry.manifest));
    await pipeline(Readable.from([changedManifest]), invalidRegistry.handle.createWriteStream('manifest.json'));
    await invalidRegistry.handle.finalize('manifest.json', sha256(changedManifest));
    const changedManifestHash = sha256(await invalidRegistry.handle.read('manifest.json'));
    await expect(service.createPreRestorePoint({
      tenantId: tenantB, operationId: randomUUID(), handle: invalidRegistry.handle,
      expectedManifestSha256: changedManifestHash, expectedSchemaVersion: schemaVersion,
    })).rejects.toMatchObject({ code: 'REGISTRY_VERSION_MISMATCH' });

    const tampered = await createPackage(tenantB, schemaVersion); handles.push(tampered.handle);
    const path = tampered.artifacts[0].path;
    const tamperedBytes = Buffer.from('tampered content');
    await pipeline(Readable.from([tamperedBytes]), tampered.handle.createWriteStream(path));
    await tampered.handle.finalize(path, sha256(tamperedBytes));
    await expect(service.createPreRestorePoint({
      tenantId: tenantB, operationId: randomUUID(), handle: tampered.handle,
      expectedManifestSha256: tampered.manifestSha256, expectedSchemaVersion: schemaVersion,
    })).rejects.toMatchObject({ code: 'PACKAGE_INTEGRITY_FAILED' });
    expect(await storage.listObjects()).toEqual(objectsBefore);
    expect(await source.query('SELECT id FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantB])).toHaveLength(0);
  });

  it('accepts only canonical trailing-slash point prefixes for inventory', async () => {
    const pkg = await createPackage(tenantA, schemaVersion); handles.push(pkg.handle);
    const receipt = await service.createPreRestorePoint({
      tenantId: tenantA,
      operationId: randomUUID(),
      handle: pkg.handle,
      expectedManifestSha256: pkg.manifestSha256,
      expectedSchemaVersion: schemaVersion,
    });
    await expect(storage.listPrefix(receipt.objectPrefix)).resolves.toHaveLength(pkg.artifacts.length + 3);
    await expect(storage.listPrefix(receipt.objectPrefix.slice(0, -1)))
      .rejects.toThrow('Invalid recovery prefix');
    await expect(storage.listPrefix(`${receipt.objectPrefix}../`))
      .rejects.toThrow('Invalid recovery prefix');
    await expect(storage.listPrefix(`/${receipt.objectPrefix}`))
      .rejects.toThrow('Invalid recovery prefix');
  });

  it('cleans partial objects and the WRITING row after storage failure', async () => {
    const pkg = await createPackage(tenantB, schemaVersion); handles.push(pkg.handle);
    const objectsBefore = await storage.listObjects();
    storage.failOnWrite = storage.writes + 3;
    await expect(service.createPreRestorePoint({
      tenantId: tenantB, operationId: randomUUID(), handle: pkg.handle,
      expectedManifestSha256: pkg.manifestSha256, expectedSchemaVersion: schemaVersion,
    })).rejects.toBeInstanceOf(TenantRecoveryPointError);
    storage.failOnWrite = null;
    expect(await source.query('SELECT id FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantB])).toHaveLength(0);
    expect(await storage.listObjects()).toEqual(objectsBefore);
  });
});
