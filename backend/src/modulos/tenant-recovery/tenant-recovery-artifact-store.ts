import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { basename, join, relative, resolve, sep } from 'path';
import { createWriteStream } from 'fs';
import { Writable } from 'stream';
import { Storage } from '@google-cloud/storage';
import { ConfigService } from '@nestjs/config';
import { Injectable } from '@nestjs/common';
import { GcsClientProvider } from '../../shared/storage/gcs-client.provider';
import type { TenantRecoveryPointObjectStorage } from './tenant-recovery-point-storage';

const assertRelativePath = (value: string): void => {
  if (!value || value.includes('\\') || value.startsWith('/') || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('Invalid recovery artifact path');
  }
};

export interface RecoveryPackageHandle {
  readonly packageId: string;
  read(relativePath: string): Promise<Buffer>;
  list(): Promise<string[]>;
  dispose(): Promise<void>;
  /** Removes an unpublished capture candidate after a final recovery point is durable. */
  abort?(): Promise<void>;
}

export interface RecoveryWorkspace extends RecoveryPackageHandle {
  createWriteStream(relativePath: string): Writable;
  finalize(relativePath: string, checksumSha256: string): Promise<void>;
  size(relativePath: string): Promise<number>;
  abort(): Promise<void>;
  /** Test adapter compatibility only; production durable workspaces do not expose local paths. */
  filePath?(relativePath: string): string;
}

export interface TenantRecoveryArtifactStore {
  createWorkspace(packageId: string, tenantId?: string): Promise<RecoveryWorkspace>;
}
export const TENANT_RECOVERY_ARTIFACT_STORE = Symbol('TENANT_RECOVERY_ARTIFACT_STORE');

class LocalRecoveryWorkspace implements RecoveryWorkspace {
  private disposed = false;
  constructor(readonly packageId: string, private readonly directory: string) {}

  filePath(relativePath: string): string {
    assertRelativePath(relativePath);
    const target = resolve(this.directory, ...relativePath.split('/'));
    if (!target.startsWith(`${this.directory}${sep}`)) throw new Error('Recovery artifact path escaped workspace');
    return target;
  }
  createTempPath(relativePath: string): string { return `${this.filePath(relativePath)}.${randomUUID()}.tmp`; }
  createWriteStream(relativePath: string): Writable {
    const temporaryPath = this.createTempPath(relativePath);
    this.pending.set(relativePath, temporaryPath);
    return createWriteStream(temporaryPath, { flags: 'wx' });
  }
  private readonly pending = new Map<string, string>();
  async finalize(relativePath: string, checksumSha256: string): Promise<void> {
    const temporaryPath = this.pending.get(relativePath);
    const finalPath = this.filePath(relativePath);
    if (!temporaryPath || !temporaryPath.startsWith(`${this.directory}${sep}`)) throw new Error('Temporary recovery artifact escaped workspace');
    await fs.mkdir(resolve(finalPath, '..'), { recursive: true });
    await fs.rename(temporaryPath, finalPath);
    this.pending.delete(relativePath);
    const contents = await fs.readFile(finalPath);
    if (createHash('sha256').update(contents).digest('hex') !== checksumSha256) throw new Error('Recovery artifact checksum mismatch');
  }
  async size(relativePath: string): Promise<number> { return (await fs.stat(this.filePath(relativePath))).size; }
  async read(relativePath: string): Promise<Buffer> { return fs.readFile(this.filePath(relativePath)); }
  async list(): Promise<string[]> {
    const paths: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) await visit(fullPath);
        else if (entry.isFile()) paths.push(relative(this.directory, fullPath).split(sep).join('/'));
      }
    };
    if (!this.disposed) await visit(this.directory);
    return paths.sort();
  }
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await fs.rm(this.directory, { recursive: true, force: true });
  }
  async abort(): Promise<void> { await this.dispose(); }
}

/** Local-only test adapter. It never exposes URLs, buckets, or caller-controlled paths. */
export class LocalTenantRecoveryArtifactStore implements TenantRecoveryArtifactStore {
  async createWorkspace(packageId: string): Promise<RecoveryWorkspace> {
    if (!/^[a-zA-Z0-9-]{1,128}$/.test(packageId)) throw new Error('Invalid recovery package id');
    const directory = await fs.mkdtemp(join(tmpdir(), `pubsystem-recovery-${basename(packageId)}-`));
    await fs.mkdir(join(directory, 'database'), { recursive: true });
    return new LocalRecoveryWorkspace(packageId, directory);
  }
}

/** Durable production workspace. Package bytes stream directly to the encrypted GCS object. */
class GcsRecoveryWorkspace implements RecoveryWorkspace {
  readonly prefix: string;
  constructor(readonly packageId: string, private readonly tenantId: string, private readonly storage: GcsTenantRecoveryArtifactStore) {
    if (!/^[0-9a-f-]{36}$/i.test(tenantId) || !/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error('Invalid recovery tenant or package id');
    this.prefix = `tenant-recovery/tenants/${tenantId.toLowerCase()}/recovery-points/${packageId.toLowerCase()}/`;
  }
  private key(relativePath: string): string { assertRelativePath(relativePath); return `${this.prefix}${relativePath}`; }
  createWriteStream(relativePath: string): Writable { return this.storage.createWriteStream(this.key(relativePath)); }
  async finalize(relativePath: string, checksumSha256: string): Promise<void> { await this.storage.finalize(this.key(relativePath), checksumSha256); }
  size(relativePath: string): Promise<number> { return this.storage.size(this.key(relativePath)); }
  read(relativePath: string): Promise<Buffer> { return this.storage.read(this.key(relativePath)); }
  async list(): Promise<string[]> { return (await this.storage.list(this.prefix)).map((key) => key.slice(this.prefix.length)); }
  async dispose(): Promise<void> { /* Persisted candidate cleanup is owned by the WRITING package lifecycle. */ }
  async abort(): Promise<void> { await this.storage.deletePrefix(this.prefix); }
}

@Injectable()
export class GcsTenantRecoveryArtifactStore implements TenantRecoveryArtifactStore, TenantRecoveryPointObjectStorage {
  private readonly storage: Storage;
  private readonly bucket: string;
  private readonly kmsKey: string;
  constructor(config: ConfigService, client: GcsClientProvider) {
    this.storage = client.storage;
    this.bucket = config.get<string>('TENANT_RECOVERY_GCS_BUCKET_NAME') ?? '';
    this.kmsKey = config.get<string>('TENANT_RECOVERY_GCS_KMS_KEY') ?? '';
  }
  private async assertProtected(): Promise<void> {
    if (!this.bucket || !this.kmsKey) throw new Error('Tenant recovery GCS bucket and CMEK must be configured');
    const bucket = this.storage.bucket(this.bucket);
    const [metadata] = await bucket.getMetadata();
    if (metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled !== true || metadata.iamConfiguration?.publicAccessPrevention !== 'enforced' || metadata.encryption?.defaultKmsKeyName !== this.kmsKey) throw new Error('Tenant recovery GCS protection is not verified');
    const [policy] = await bucket.iam.getPolicy({ requestedPolicyVersion: 3 });
    if (policy.bindings.some((binding) => binding.members.some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers'))) throw new Error('Tenant recovery GCS protection is not verified');
  }
  async prepare(): Promise<void> { await this.assertProtected(); }
  async writeObject(key: string, contents: Buffer, checksumSha256: string): Promise<void> {
    await this.assertProtected();
    this.assertObjectKey(key);
    if (createHash('sha256').update(contents).digest('hex') !== checksumSha256) throw new Error('Recovery artifact checksum mismatch');
    const kmsKeyName = this.kmsKey;
    if (!this.bucket || !kmsKeyName) throw new Error('Tenant recovery GCS bucket and CMEK must be configured');
    await this.storage.bucket(this.bucket).file(key, { kmsKeyName, preconditionOpts: { ifGenerationMatch: 0 } }).save(contents, { resumable: false, contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store', metadata: { purpose: 'tenant-recovery-point', sha256: checksumSha256 } } });
    await this.readObject(key);
  }
  async readObject(key: string): Promise<Buffer> { return this.read(key); }
  async listPrefix(prefix: string): Promise<string[]> { return this.list(prefix); }
  async deletePrefix(prefix: string): Promise<void> { await this.deleteCandidatePrefix(prefix); }
  createWriteStream(key: string): Writable {
    this.assertObjectKey(key);
    if (!this.bucket || !this.kmsKey) throw new Error('Tenant recovery GCS bucket and CMEK must be configured');
    return this.storage.bucket(this.bucket).file(key, { kmsKeyName: this.kmsKey, preconditionOpts: { ifGenerationMatch: 0 } }).createWriteStream({ resumable: true, contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store', metadata: { purpose: 'tenant-recovery-point' } } });
  }
  async finalize(key: string, checksum: string): Promise<void> {
    this.assertObjectKey(key);
    if (!/^[a-f0-9]{64}$/.test(checksum)) throw new Error('Invalid recovery artifact checksum');
    await this.storage.bucket(this.bucket).file(key).setMetadata({ metadata: { purpose: 'tenant-recovery-point', sha256: checksum } });
    await this.read(key);
  }
  async size(key: string): Promise<number> { this.assertObjectKey(key); const [metadata] = await this.storage.bucket(this.bucket).file(key).getMetadata(); const size = Number(metadata.size); if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid recovery artifact size'); return size; }
  async read(key: string): Promise<Buffer> { this.assertObjectKey(key); const file = this.storage.bucket(this.bucket).file(key); const [contents] = await file.download(); const [metadata] = await file.getMetadata(); const checksum = typeof metadata.metadata?.sha256 === 'string' ? metadata.metadata.sha256 : ''; if (!/^[a-f0-9]{64}$/.test(checksum) || createHash('sha256').update(contents).digest('hex') !== checksum) throw new Error('Persisted recovery artifact integrity verification failed'); return contents; }
  async list(prefix: string): Promise<string[]> { this.assertPrefix(prefix); const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix }); return files.map((file) => file.name).sort(); }
  async deleteCandidatePrefix(prefix: string): Promise<void> { this.assertPrefix(prefix); const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix }); const results = await Promise.allSettled(files.map((file) => file.delete({ ignoreNotFound: true }))); if (results.some((result) => result.status === 'rejected')) throw new Error('Tenant recovery candidate cleanup failed'); }
  private assertPrefix(prefix: string): void { if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/$/i.test(prefix)) throw new Error('Invalid tenant recovery prefix'); }
  private assertObjectKey(key: string): void { if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/(?:manifest\.json|checksums\.sha256|recovery-point\.json|database\/.+)$/i.test(key) || key.includes('..') || key.includes('\\') || key.split('/').some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid tenant recovery object key'); }
  async createWorkspace(packageId: string, tenantId?: string): Promise<RecoveryWorkspace> {
    if (!tenantId) throw new Error('Tenant id is required for durable recovery storage');
    await this.assertProtected();
    return new GcsRecoveryWorkspace(packageId, tenantId, this);
  }
}
