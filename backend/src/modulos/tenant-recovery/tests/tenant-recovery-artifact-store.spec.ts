import { createHash } from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';

describe('LocalTenantRecoveryArtifactStore', () => {
  const store = new LocalTenantRecoveryArtifactStore();
  const handles: Array<{ dispose(): Promise<void> }> = [];
  afterEach(async () => { await Promise.all(handles.splice(0).map((handle) => handle.dispose())); });

  it('rejects absolute, traversal, empty, and cross-workspace paths', async () => {
    const a = await store.createWorkspace('workspace-a'); const b = await store.createWorkspace('workspace-b'); handles.push(a, b);
    expect(() => a.filePath!('/absolute')).toThrow('Invalid'); expect(() => a.filePath!('../escape')).toThrow('Invalid'); expect(() => a.filePath!('database//file')).toThrow('Invalid');
    await pipeline(Readable.from([Buffer.from('b')]), b.createWriteStream('database/b'));
    await expect(a.finalize('database/a', createHash('sha256').update('b').digest('hex'))).rejects.toThrow('Temporary recovery artifact escaped workspace');
  });

  it('atomically finalizes temporary files and preserves them until idempotent dispose', async () => {
    const workspace = await store.createWorkspace('workspace-finalize'); handles.push(workspace);
    await pipeline(Readable.from([Buffer.from('bytes')]), workspace.createWriteStream('database/tenant.jsonl.gz'));
    await workspace.finalize('database/tenant.jsonl.gz', createHash('sha256').update('bytes').digest('hex'));
    expect(await workspace.list()).toEqual(['database/tenant.jsonl.gz']); expect(await workspace.read('database/tenant.jsonl.gz')).toEqual(Buffer.from('bytes'));
    await workspace.dispose(); await workspace.dispose(); await expect(workspace.read('database/tenant.jsonl.gz')).rejects.toThrow();
  });
});
