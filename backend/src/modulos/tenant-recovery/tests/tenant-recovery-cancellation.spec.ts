import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from '../tenant-recovery-capture.service';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
const runner = (records: Array<{ id: string }>) => {
  const pages = [records, []]; const value: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { value.isTransactionActive = false; }), rollbackTransaction: jest.fn(async () => { value.isTransactionActive = false; }), release: jest.fn(async () => { value.isReleased = true; }), connection: { getMetadata: () => ({ primaryColumns: [{ databaseName: 'id', propertyName: 'id' }], findColumnWithPropertyName: () => undefined }) }, manager: { createQueryBuilder: () => ({ where() { return this; }, andWhere() { return this; }, orderBy() { return this; }, take() { return this; }, getMany: jest.fn(async () => pages.shift()) }) } }; return value;
};

describe('TenantRecoveryCaptureService cancellation', () => {
  const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
  beforeEach(() => (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(1));
  afterEach(() => (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original));

  it('aborts during gzip pipeline and removes partial artifacts', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let workspace: any;
    const store = new LocalTenantRecoveryArtifactStore(); const createWorkspace = store.createWorkspace.bind(store); (store as any).createWorkspace = async (id: string) => workspace = await createWorkspace(id);
    const capture = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([{ id: '00000000-0000-0000-0000-000000000001' }]) } as any, store);
    const pending = capture.capture({ sourceTenantId: 'tenant', packageId: 'pipeline-abort', signal: controller.signal, observer: { onPipelineChunk: async () => { started.resolve(); await release.promise; } } });
    await started.promise; controller.abort(new Error('pipeline aborted')); release.resolve(); await expect(pending).rejects.toThrow(/aborted/i);
    expect(await workspace.list()).toEqual([]); await expect(workspace.read('manifest.json')).rejects.toThrow();
  });

  it('aborts before manifest write and removes the incomplete package', async () => {
    const started = deferred(); const release = deferred(); const controller = new AbortController(); let workspace: any;
    const store = new LocalTenantRecoveryArtifactStore(); const createWorkspace = store.createWorkspace.bind(store); (store as any).createWorkspace = async (id: string) => workspace = await createWorkspace(id);
    const pending = new TenantRecoveryCaptureService({ createQueryRunner: () => runner([]) } as any, store).capture({ sourceTenantId: 'tenant', packageId: 'manifest-abort', signal: controller.signal, observer: { beforeManifestWrite: async () => { started.resolve(); await release.promise; } } });
    await started.promise; controller.abort(new Error('manifest aborted')); release.resolve(); await expect(pending).rejects.toThrow('manifest aborted');
    expect(await workspace.list()).toEqual([]); await expect(workspace.read('manifest.json')).rejects.toThrow();
  });
});
