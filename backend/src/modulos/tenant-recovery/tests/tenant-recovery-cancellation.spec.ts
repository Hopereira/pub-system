import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from '../tenant-recovery-capture.service';
import { getTenantRecoveryColumnPolicies, TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
const runner = (records: Array<{ id: string }>) => {
  const pages = [records.map((record) => ({ recovery_id: record.id })), []]; const columns = [{ databaseName: 'id', propertyName: 'id' }]; const value: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { value.isTransactionActive = false; }), rollbackTransaction: jest.fn(async () => { value.isTransactionActive = false; }), release: jest.fn(async () => { value.isReleased = true; }), connection: { getMetadata: () => ({ columns, primaryColumns: [columns[0]], findColumnWithPropertyName: () => undefined }) }, manager: { createQueryBuilder: () => ({ where() { return this; }, andWhere() { return this; }, select() { return this; }, addSelect() { return this; }, orderBy() { return this; }, take() { return this; }, getRawMany: jest.fn(async () => pages.shift()) }) } }; return value;
};

describe('TenantRecoveryCaptureService cancellation', () => {
  const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
  beforeEach(() => (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { ...original[0], columnPolicies: getTenantRecoveryColumnPolicies('Tenant').filter((policy) => policy.propertyName === 'id') }));
  afterEach(() => (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original));

  it('aborts during gzip pipeline and removes partial artifacts', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let workspace: any;
    const store = new LocalTenantRecoveryArtifactStore(); const createWorkspace = store.createWorkspace.bind(store); (store as any).createWorkspace = async (id: string) => workspace = await createWorkspace(id);
    const capture = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([{ id: '00000000-0000-0000-0000-000000000001' }]) } as any, store);
    const pending = capture.capture({ sourceTenantId: 'tenant', packageId: 'pipeline-abort', signal: controller.signal, observer: { onPipelineChunk: async () => { started.resolve(); await release.promise; } } });
    const reason = new Error('pipeline aborted');
    await started.promise; controller.abort(reason); release.resolve(); await expect(pending).rejects.toBe(reason);
    expect(await workspace.list()).toEqual([]); await expect(workspace.read('manifest.json')).rejects.toThrow();
  });

  it('aborts before manifest write and removes the incomplete package', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let workspace: any;
    const store = new LocalTenantRecoveryArtifactStore(); const createWorkspace = store.createWorkspace.bind(store); (store as any).createWorkspace = async (id: string) => workspace = await createWorkspace(id);
    const pending = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([]) } as any, store).capture({ sourceTenantId: 'tenant', packageId: 'manifest-abort', signal: controller.signal, observer: { beforeManifestWrite: async () => { started.resolve(); await release.promise; } } });
    await started.promise; controller.abort(new Error('manifest aborted')); release.resolve(); await expect(pending).rejects.toThrow('manifest aborted');
    expect(await workspace.list()).toEqual([]); await expect(workspace.read('manifest.json')).rejects.toThrow();
  });
  it('does not replace an unrelated primary failure when the signal is also aborted', async () => {
    const controller = new AbortController(); const primary = new Error('primary query failure'); const reason = new Error('test abort');
    const pending = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([]) } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant', packageId: 'primary-failure', signal: controller.signal, observer: { onTransactionStarted: () => { controller.abort(reason); throw primary; } } });
    await expect(pending).rejects.toBe(primary);
  });
  it('does not expose a non-Error AbortSignal reason', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let received: unknown;
    const pending = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([{ id: '00000000-0000-0000-0000-000000000001' }]) } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant', packageId: 'non-error-abort', signal: controller.signal, observer: { onPipelineChunk: async () => { started.resolve(); await release.promise; } } });
    await started.promise; controller.abort({ secret: 'SENSITIVE_ABORT_REASON' }); release.resolve();
    try { await pending; } catch (error) { received = error; }
    expect(String((received as Error).message)).not.toContain('SENSITIVE_ABORT_REASON');
    expect(JSON.stringify(received, Object.getOwnPropertyNames(received))).not.toContain('SENSITIVE_ABORT_REASON');
  });
  it('keeps a generic AbortError when no Error reason is available', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let received: any;
    const pending = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([{ id: '00000000-0000-0000-0000-000000000001' }]) } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant', packageId: 'generic-abort', signal: controller.signal, observer: { onPipelineChunk: async () => { started.resolve(); await release.promise; } } });
    await started.promise; controller.abort(); release.resolve();
    try { await pending; } catch (error) { received = error; }
    expect([received?.name, received?.code]).toEqual(expect.arrayContaining([expect.stringMatching(/AbortError|ABORT_ERR/)]));
  });
});
