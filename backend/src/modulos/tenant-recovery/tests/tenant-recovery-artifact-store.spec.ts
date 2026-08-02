import { promises as fs } from 'fs';
import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';

describe('LocalTenantRecoveryArtifactStore', () => {
  const store = new LocalTenantRecoveryArtifactStore();
  const handles: Array<{ dispose(): Promise<void> }> = [];
  afterEach(async () => { await Promise.all(handles.splice(0).map((handle) => handle.dispose())); });

  it('rejects absolute, traversal, empty, and cross-workspace paths', async () => {
    const a = await store.createWorkspace('workspace-a'); const b = await store.createWorkspace('workspace-b'); handles.push(a, b);
    expect(() => a.filePath('/absolute')).toThrow('Invalid'); expect(() => a.filePath('../escape')).toThrow('Invalid'); expect(() => a.filePath('database//file')).toThrow('Invalid');
    await expect(a.finalize('database/a', b.createTempPath('database/b'))).rejects.toThrow('escaped workspace');
  });

  it('atomically finalizes temporary files and preserves them until idempotent dispose', async () => {
    const workspace = await store.createWorkspace('workspace-finalize'); handles.push(workspace);
    const temporary = workspace.createTempPath('database/tenant.jsonl.gz'); await fs.mkdir(require('path').dirname(temporary), { recursive: true }); await fs.writeFile(temporary, 'bytes');
    await workspace.finalize('database/tenant.jsonl.gz', temporary);
    expect(await workspace.list()).toEqual(['database/tenant.jsonl.gz']); expect(await workspace.read('database/tenant.jsonl.gz')).toEqual(Buffer.from('bytes'));
    await workspace.dispose(); await workspace.dispose(); await expect(workspace.read('database/tenant.jsonl.gz')).rejects.toThrow();
  });
});
