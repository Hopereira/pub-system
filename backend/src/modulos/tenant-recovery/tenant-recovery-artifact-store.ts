import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { basename, join, relative, resolve, sep } from 'path';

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
  createTempPath(relativePath: string): string;
  finalize(relativePath: string, temporaryPath: string): Promise<void>;
  filePath(relativePath: string): string;
}

export interface TenantRecoveryArtifactStore {
  createWorkspace(packageId: string): Promise<RecoveryWorkspace>;
}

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
  async finalize(relativePath: string, temporaryPath: string): Promise<void> {
    const finalPath = this.filePath(relativePath);
    if (!temporaryPath.startsWith(`${this.directory}${sep}`)) throw new Error('Temporary recovery artifact escaped workspace');
    await fs.mkdir(resolve(finalPath, '..'), { recursive: true });
    await fs.rename(temporaryPath, finalPath);
  }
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
}

/** Local-only test adapter. It never exposes URLs, buckets, or caller-controlled paths. */
export class LocalTenantRecoveryArtifactStore implements TenantRecoveryArtifactStore {
  async createWorkspace(packageId: string): Promise<RecoveryWorkspace> {
    if (!/^[a-zA-Z0-9-]{1,128}$/.test(packageId)) throw new Error('Invalid recovery package id');
    const directory = await fs.mkdtemp(join(tmpdir(), `pubsystem-recovery-${basename(packageId)}-`));
    return new LocalRecoveryWorkspace(packageId, directory);
  }
}
