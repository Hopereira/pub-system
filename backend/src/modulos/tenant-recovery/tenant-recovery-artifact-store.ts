import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { basename, join, relative, resolve, sep } from 'path';
import { createWriteStream } from 'fs';
import { createHash } from 'crypto';
import { Writable } from 'stream';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';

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
    return new LocalRecoveryWorkspace(packageId, directory);
  }
}

/** Durable production workspace. Package bytes stream directly to the encrypted GCS object. */
class GcsRecoveryWorkspace implements RecoveryWorkspace {
  readonly prefix: string;
  constructor(readonly packageId: string, private readonly tenantId: string, private readonly storage: GcsStorageService) {
    if (!/^[0-9a-f-]{36}$/i.test(tenantId) || !/^[0-9a-f-]{36}$/i.test(packageId)) throw new Error('Invalid recovery tenant or package id');
    this.prefix = `tenant-recovery/tenants/${tenantId.toLowerCase()}/recovery-points/${packageId.toLowerCase()}/`;
  }
  private key(relativePath: string): string { assertRelativePath(relativePath); return `${this.prefix}${relativePath}`; }
  createWriteStream(relativePath: string): Writable { return this.storage.createTenantRecoveryWriteStream(this.key(relativePath)); }
  async finalize(relativePath: string, checksumSha256: string): Promise<void> { await this.storage.finalizeTenantRecoveryObject(this.key(relativePath), checksumSha256); }
  size(relativePath: string): Promise<number> { return this.storage.getTenantRecoveryObjectSize(this.key(relativePath)); }
  read(relativePath: string): Promise<Buffer> { return this.storage.readTenantRecoveryObject(this.key(relativePath)); }
  async list(): Promise<string[]> { return (await this.storage.listTenantRecoveryPrefix(this.prefix)).map((key) => key.slice(this.prefix.length)); }
  async dispose(): Promise<void> { /* Persisted candidate cleanup is owned by the WRITING package lifecycle. */ }
  async abort(): Promise<void> { await this.storage.deleteTenantRecoveryPrefix(this.prefix); }
}

export class GcsTenantRecoveryArtifactStore implements TenantRecoveryArtifactStore {
  constructor(private readonly storage: GcsStorageService) {}
  async createWorkspace(packageId: string, tenantId?: string): Promise<RecoveryWorkspace> {
    if (!tenantId) throw new Error('Tenant id is required for durable recovery storage');
    await this.storage.assertRecoveryStorageProtected();
    return new GcsRecoveryWorkspace(packageId, tenantId, this.storage);
  }
}
