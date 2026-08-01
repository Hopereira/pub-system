import { createGzip } from 'zlib';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import { TenantRecoveryIntegrityErrorCode, TenantRecoveryIntegrityStage, TenantRecoveryIntegrityVerifier } from '../tenant-recovery-integrity-verifier';
import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from '../tenant-recovery-capture.service';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';
import { redactRecoveryRecord, Sha256Passthrough, stableStringify } from '../tenant-recovery-serialization';

describe('tenant recovery serialization', () => {
  const policies = [
    { propertyName: 'id', policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'uuid' as const },
    { propertyName: 'token', policy: 'EXCLUDE' as const, dataClassification: 'SENSITIVE', justification: 'secret', nullBehavior: 'OMIT_IF_NULL' as const, normalizedType: 'string' as const },
  ];
  it('sorts object properties and redacts only explicitly classified columns', () => {
    expect(stableStringify({ z: 1, a: new Date('2025-01-01T00:00:00.000Z'), amount: BigInt(12) })).toBe('{"a":"2025-01-01T00:00:00.000Z","amount":"12","z":1}');
    expect(redactRecoveryRecord({ token: 'never', id: 'a' }, policies)).toEqual({ id: 'a' });
    expect(() => redactRecoveryRecord({ unknown: 'x' }, policies)).toThrow('Unclassified');
  });
  it('hashes the compressed bytes without retaining the source payload', async () => {
    const hash = new Sha256Passthrough(); const chunks: Buffer[] = [];
    await pipeline(Readable.from([Buffer.from('line\n')]), createGzip({ mtime: 0 } as never), hash, async function* (source) { for await (const chunk of source) { chunks.push(chunk as Buffer); yield chunk; } });
    expect(hash.digest()).toMatch(/^[a-f0-9]{64}$/); expect(Buffer.concat(chunks).length).toBeGreaterThan(0);
  });
  it('uses an isolated local workspace with idempotent disposal', async () => {
    const workspace = await new LocalTenantRecoveryArtifactStore().createWorkspace('package-1');
    expect(() => workspace.filePath('../escape')).toThrow('Invalid');
    await workspace.dispose(); await workspace.dispose(); expect(await workspace.list()).toEqual([]);
  });
  it('rejects an altered or undeclared artifact', async () => {
    const verifier = new TenantRecoveryIntegrityVerifier();
    const file = Buffer.from('artifact'); const checksum = require('crypto').createHash('sha256').update(file).digest('hex');
    const handle = { read: async (path: string) => ({ 'manifest.json': Buffer.from(JSON.stringify({ formatVersion: '1', packageId: 'package', sourceTenantId: 'tenant', createdAt: '2025-01-01T00:00:00.000Z', registryVersion: '1', redactionPolicyVersion: '1', schemaVersion: null, applicationVersion: null, migrationVersion: null, packageArtifactStorage: { stored: false }, tenantBusinessFiles: { included: false }, capabilities: { productionRestore: false, isolatedRestoreTest: false }, checksums: { algorithm: 'sha256' }, dataClassifications: [], exclusions: [], entities: [{ entityName: 'Tenant', tableName: 'tenants', classification: 'TENANT_ROOT', path: 'database/a.jsonl.gz', count: 1, sizeBytes: file.length, checksumSha256: checksum, futureCaptureOrder: 0, excludedFields: [], scopeStrategy: 'SOURCE_TENANT', dependencies: [], dataClassification: [], columnPolicies: [] }] })), 'checksums.sha256': Buffer.from(`${checksum}  database/a.jsonl.gz\n`), 'database/a.jsonl.gz': file } as Record<string, Buffer>)[path], list: async () => ['manifest.json', 'checksums.sha256', 'database/a.jsonl.gz'] };
    const result = await verifier.verifyHandle({ ...handle, read: async (path: string) => path === 'database/a.jsonl.gz' ? Buffer.from('changed') : handle.read(path) });
    expect(result).toMatchObject({ valid: false, code: TenantRecoveryIntegrityErrorCode.ARTIFACT_SIZE_MISMATCH, stage: TenantRecoveryIntegrityStage.INTEGRITY });
  });
  it('starts a dedicated repeatable-read transaction as read-only before capture', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const calls: string[] = []; const pages = [[{ id: '00000000-0000-0000-0000-000000000001' }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(async () => calls.push('connect')), startTransaction: jest.fn(async (level) => calls.push(`start:${level}`)), query: jest.fn(async (sql) => calls.push(sql)), commitTransaction: jest.fn(async () => { calls.push('commit'); runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ primaryColumns: [{ databaseName: 'id', propertyName: 'id' }], findColumnWithPropertyName: jest.fn() })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(1);
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'package-1', timeoutMs: 5_000 });
      expect(calls.slice(0, 4)).toEqual(['connect', 'start:REPEATABLE READ', 'SET TRANSACTION READ ONLY', expect.stringContaining("set_config('statement_timeout'")]);
      expect(result.manifest.packageArtifactStorage.stored).toBe(false); expect(result.manifest.artifactMaterializedLocally).toBe(true);
      await result.handle.dispose();
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
});
