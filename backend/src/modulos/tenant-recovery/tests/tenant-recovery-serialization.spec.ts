import { createGzip, gunzipSync } from 'zlib';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import { TenantRecoveryIntegrityErrorCode, TenantRecoveryIntegrityStage, TenantRecoveryIntegrityVerifier } from '../tenant-recovery-integrity-verifier';
import { LocalTenantRecoveryArtifactStore } from '../tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from '../tenant-recovery-capture.service';
import { getTenantRecoveryColumnPolicies, TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';
import { redactRecoveryRecord, Sha256Passthrough, stableStringify } from '../tenant-recovery-serialization';

describe('tenant recovery serialization', () => {
  const columnsFor = (entityName: string) => getTenantRecoveryColumnPolicies(entityName).map((policy) => ({ databaseName: policy.propertyName, propertyName: policy.propertyName }));
  const rawFor = (columns: Array<{ propertyName: string }>, values: Record<string, unknown>) => Object.fromEntries(columns.map((column) => [`recovery_${column.propertyName}`, values[column.propertyName] ?? null]));
  const policies = [
    { propertyName: 'id', policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'uuid' as const },
    { propertyName: 'token', policy: 'EXCLUDE' as const, dataClassification: 'SENSITIVE', justification: 'secret', nullBehavior: 'OMIT_IF_NULL' as const, normalizedType: 'string' as const },
  ];
  it('sorts object properties and redacts only explicitly classified columns', () => {
    expect(stableStringify({ z: 1, a: new Date('2025-01-01T00:00:00.000Z'), amount: BigInt(12) })).toBe('{"a":"2025-01-01T00:00:00.000Z","amount":"12","z":1}');
    expect(redactRecoveryRecord({ token: 'never', id: 'a' }, policies)).toEqual({ id: 'a' });
    expect(() => redactRecoveryRecord({ unknown: 'x' }, policies)).toThrow('Unclassified');
  });
  it('excludes transient checkout coordination and preserves financial identifiers by contract', () => {
    const byName = new Map(getTenantRecoveryColumnPolicies('PaymentTransaction').map((policy) => [policy.propertyName, policy]));
    expect(byName.get('checkoutCreationStartedAt')).toMatchObject({ policy: 'EXCLUDE' });
    expect(byName.get('checkoutCreationState')).toMatchObject({ policy: 'EXCLUDE' });
    expect(byName.get('checkoutCreationStartedAt')?.justification).toContain('restaurada');
    expect(byName.get('checkoutCreationState')?.justification).toContain('restaurada');
    expect(byName.get('externalPaymentId')).toMatchObject({ policy: 'CAPTURE' });
    expect(byName.get('externalTransactionId')).toMatchObject({ policy: 'CAPTURE' });
    expect(redactRecoveryRecord({ externalPaymentId: 'payment-1', checkoutCreationState: 'creating' }, [
      byName.get('externalPaymentId')!,
      byName.get('checkoutCreationState')!,
    ])).toEqual({ externalPaymentId: 'payment-1' });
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
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const tenantRoot = original.find((entry) => entry.entityName === 'Tenant');
    if (!tenantRoot) throw new Error('Tenant recovery root registry entry is required');
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, tenantRoot);
      const verifier = new TenantRecoveryIntegrityVerifier();
      const file = Buffer.from('artifact'); const checksum = require('crypto').createHash('sha256').update(file).digest('hex');
      const handle = { read: async (path: string) => ({ 'manifest.json': Buffer.from(JSON.stringify({ formatVersion: '1', packageId: 'package', sourceTenantId: 'tenant', createdAt: '2025-01-01T00:00:00.000Z', registryVersion: '1', redactionPolicyVersion: '1', schemaVersion: null, applicationVersion: null, migrationVersion: null, packageArtifactStorage: { stored: true }, tenantBusinessFiles: { included: false }, capabilities: { productionRestore: false, isolatedRestoreTest: false }, checksums: { algorithm: 'sha256' }, artifactMaterializedLocally: false, dataClassifications: [], exclusions: [], entities: [{ entityName: 'Tenant', tableName: 'tenants', classification: 'TENANT_ROOT', path: 'database/a.jsonl.gz', count: 1, sizeBytes: file.length, checksumSha256: checksum, futureCaptureOrder: 0, excludedFields: [], scopeStrategy: 'SOURCE_TENANT', dependencies: [], dataClassification: [], columnPolicies: [] }] })), 'checksums.sha256': Buffer.from(`${checksum}  database/a.jsonl.gz\n`), 'database/a.jsonl.gz': file } as Record<string, Buffer>)[path], list: async () => ['manifest.json', 'checksums.sha256', 'database/a.jsonl.gz'] };
      const result = await verifier.verifyHandle({ ...handle, read: async (path: string) => path === 'database/a.jsonl.gz' ? Buffer.from('changed') : handle.read(path) });
      expect(result).toMatchObject({ valid: false, code: TenantRecoveryIntegrityErrorCode.ARTIFACT_SIZE_MISMATCH, stage: TenantRecoveryIntegrityStage.INTEGRITY });
    } finally {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original);
    }
  });
  it('starts a dedicated repeatable-read transaction as read-only before capture', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = columnsFor('Tenant');
    const calls: string[] = []; const pages = [[rawFor(columns, { id: '00000000-0000-0000-0000-000000000001' })], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(async () => calls.push('connect')), startTransaction: jest.fn(async (level) => calls.push(`start:${level}`)), query: jest.fn(async (sql) => calls.push(sql)), commitTransaction: jest.fn(async () => { calls.push('commit'); runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [], findColumnWithPropertyName: jest.fn() })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(1);
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'package-1', timeoutMs: 5_000 });
      expect(calls.slice(0, 4)).toEqual(['connect', 'start:REPEATABLE READ', 'SET TRANSACTION READ ONLY', expect.stringContaining("set_config('statement_timeout'")]);
      expect(result.manifest.packageArtifactStorage.stored).toBe(true); expect(result.manifest.artifactMaterializedLocally).toBe(false);
      await result.handle.dispose();
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('serializes classified database columns without traversing hydrated relations', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = ['id', 'tenantId', 'subscriptionId'].map((propertyName) => ({ databaseName: propertyName, propertyName }));
    const pages = [[{ ...rawFor(columns, { id: 'payment-1', subscriptionId: 'subscription-1', tenantId: 'tenant-1' }), recovery_tenant: { marker: 'RELATION_MARKER' } }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'tenant' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class PaymentTransactionProjection {}, entityName: 'PaymentTransaction', tableName: 'payment_transactions', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Tenant', 'Subscription'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('PaymentTransaction').filter((policy) => ['id', 'tenantId', 'subscriptionId'].includes(policy.propertyName)) });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'projection-relations', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/payment_transactions.jsonl.gz')).toString('utf8').trim());
        expect(row).toMatchObject({ id: 'payment-1', tenantId: 'tenant-1', subscriptionId: 'subscription-1' });
        expect(row).not.toHaveProperty('tenant');
        expect(JSON.stringify(row)).not.toContain('RELATION_MARKER');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('fails closed for an unclassified persisted database column', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) };
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'unknown_column', propertyName: 'unknownColumn' }];
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [], findColumnWithPropertyName: jest.fn() })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(1);
      await expect(new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'unclassified-column', timeoutMs: 5_000 })).rejects.toThrow('Unclassified persisted recovery column: Tenant.unknownColumn');
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('does not treat TypeORM relation properties as recovery columns', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = columnsFor('Tenant');
    const pages = [[{ ...rawFor(columns, { id: 'tenant-1', nome: 'Tenant A', slug: 'tenant-a', status: 'ATIVO', plano: 'FREE' }), recovery_tenant: { marker: 'RELATION_MARKER' } }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'tenant' }], findColumnWithPropertyName: jest.fn() })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(1);
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'relation-not-column', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/tenants.jsonl.gz')).toString('utf8').trim());
        expect(row).not.toHaveProperty('tenant');
        expect(JSON.stringify(row)).not.toContain('RELATION_MARKER');
        expect(builder.addSelect.mock.calls.map((call: string[]) => call[0]).join(' ')).not.toContain('."tenant"');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('preserves classified scalar foreign keys without serializing relation objects', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = ['id', 'tenantId', 'subscriptionId'].map((propertyName) => ({ databaseName: propertyName, propertyName }));
    const pages = [[{ ...rawFor(columns, { id: 'payment-2', subscriptionId: 'subscription-2', tenantId: 'tenant-2' }), recovery_subscription: { marker: 'SUBSCRIPTION_RELATION' } }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'tenant' }, { propertyName: 'subscription' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class PaymentTransactionForeignKeys {}, entityName: 'PaymentTransaction', tableName: 'payment_transactions', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Tenant', 'Subscription'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('PaymentTransaction').filter((policy) => ['id', 'tenantId', 'subscriptionId'].includes(policy.propertyName)) });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-2', packageId: 'projection-fks', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/payment_transactions.jsonl.gz')).toString('utf8').trim());
        expect(row.tenantId).toBe('tenant-2');
        expect(row.subscriptionId).toBe('subscription-2');
        expect(row).not.toHaveProperty('tenant');
        expect(row).not.toHaveProperty('subscription');
        expect(JSON.stringify(row)).not.toContain('SUBSCRIPTION_RELATION');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('maps Produto ambiente join metadata to its canonical scalar recovery field', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [
      { databaseName: 'id', propertyName: 'id', propertyPath: 'id' },
      { databaseName: 'tenant_id', propertyName: 'tenantId', propertyPath: 'tenantId' },
      { databaseName: 'nome', propertyName: 'nome', propertyPath: 'nome' },
      { databaseName: 'descricao', propertyName: 'descricao', propertyPath: 'descricao' },
      { databaseName: 'preco', propertyName: 'preco', propertyPath: 'preco' },
      { databaseName: 'categoria', propertyName: 'categoria', propertyPath: 'categoria' },
      { databaseName: 'urlImagem', propertyName: 'urlImagem', propertyPath: 'urlImagem' },
      { databaseName: 'ativo', propertyName: 'ativo', propertyPath: 'ativo' },
      { databaseName: 'ambienteId', databaseNameWithoutPrefixes: 'ambienteId', givenDatabaseName: 'ambienteId', propertyName: 'ambiente', propertyPath: 'ambiente', relationMetadata: { propertyName: 'ambiente' }, referencedColumn: { propertyName: 'id' } },
    ];
    const pages = [[{ recovery_id: 'produto-1', recovery_tenantId: 'tenant-1', recovery_nome: 'Produto', recovery_descricao: null, recovery_preco: '10.50', recovery_categoria: 'bar', recovery_urlImagem: null, recovery_ativo: true, recovery_ambienteId: 'ambiente-1' }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'ambiente' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class ProdutoProjection {}, entityName: 'Produto', tableName: 'produtos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Ambiente'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Produto') });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'produto-ambiente-metadata', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/produtos.jsonl.gz')).toString('utf8').trim());
        expect(row.ambienteId).toBe('ambiente-1');
        expect(builder.addSelect).toHaveBeenCalledWith('recovery."ambienteId"', 'recovery_ambienteId');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('does not serialize the Produto ambiente relation object', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [
      { databaseName: 'id', propertyName: 'id' },
      { databaseName: 'tenant_id', propertyName: 'tenantId' },
      { databaseName: 'nome', propertyName: 'nome' },
      { databaseName: 'descricao', propertyName: 'descricao' },
      { databaseName: 'preco', propertyName: 'preco' },
      { databaseName: 'categoria', propertyName: 'categoria' },
      { databaseName: 'urlImagem', propertyName: 'urlImagem' },
      { databaseName: 'ativo', propertyName: 'ativo' },
      { databaseName: 'ambienteId', databaseNameWithoutPrefixes: 'ambienteId', givenDatabaseName: 'ambienteId', propertyName: 'ambiente', relationMetadata: { propertyName: 'ambiente' }, referencedColumn: { propertyName: 'id' } },
    ];
    const pages = [[{ recovery_id: 'produto-2', recovery_tenantId: 'tenant-1', recovery_nome: 'Produto', recovery_descricao: null, recovery_preco: '10.50', recovery_categoria: 'bar', recovery_urlImagem: null, recovery_ativo: true, recovery_ambienteId: 'ambiente-2', recovery_ambiente: { id: 'ambiente-2', nome: 'RELATION_MARKER' } }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'ambiente' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class ProdutoRelation {}, entityName: 'Produto', tableName: 'produtos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Ambiente'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Produto') });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'produto-relation-excluded', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/produtos.jsonl.gz')).toString('utf8').trim());
        expect(row).not.toHaveProperty('ambiente');
        expect(JSON.stringify(row)).not.toContain('RELATION_MARKER');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('preserves the classified Produto ambiente foreign key as a scalar value', async () => {
    const policy = getTenantRecoveryColumnPolicies('Produto').find((item) => item.propertyName === 'ambienteId');
    expect(policy).toMatchObject({ propertyName: 'ambienteId', policy: 'CAPTURE' });
  });
  it('still rejects an unclassified persisted Produto column', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'tenant_id', propertyName: 'tenantId' }, { databaseName: 'unexpected', propertyName: 'unexpectedProdutoColumn' }];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class ProdutoUnknownColumn {}, entityName: 'Produto', tableName: 'produtos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Ambiente'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Produto').filter((policy) => ['id', 'tenantId'].includes(policy.propertyName)) });
      await expect(new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'produto-unclassified', timeoutMs: 5_000 })).rejects.toThrow('Unclassified persisted recovery column: Produto.unexpectedProdutoColumn');
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('rejects ambiguous registry matches for a persisted join column', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'tenant_id', propertyName: 'tenantId' }, { databaseName: 'ambienteId', givenDatabaseName: 'ambienteId', propertyName: 'ambiente', relationMetadata: { propertyName: 'ambiente' } }];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'ambiente' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    const capturePolicy = { policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'uuid' as const };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class ProdutoAmbiguous {}, entityName: 'Produto', tableName: 'produtos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Ambiente'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: [{ propertyName: 'id', ...capturePolicy }, { propertyName: 'tenantId', ...capturePolicy }, { propertyName: 'ambiente', ...capturePolicy }, { propertyName: 'ambienteId', ...capturePolicy }] });
      await expect(new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'produto-ambiguous', timeoutMs: 5_000 })).rejects.toThrow('Ambiguous recovery column policy: Produto.ambiente');
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('maps Evento paginaEvento metadata to its canonical scalar recovery field', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [
      { databaseName: 'id', propertyName: 'id', propertyPath: 'id' },
      { databaseName: 'tenant_id', propertyName: 'tenantId', propertyPath: 'tenantId' },
      { databaseName: 'titulo', propertyName: 'titulo', propertyPath: 'titulo' },
      { databaseName: 'descricao', propertyName: 'descricao', propertyPath: 'descricao' },
      { databaseName: 'dataEvento', propertyName: 'dataEvento', propertyPath: 'dataEvento' },
      { databaseName: 'valor', propertyName: 'valor', propertyPath: 'valor' },
      { databaseName: 'urlImagem', propertyName: 'urlImagem', propertyPath: 'urlImagem' },
      { databaseName: 'ativo', propertyName: 'ativo', propertyPath: 'ativo' },
      { databaseName: 'criado_em', propertyName: 'criadoEm', propertyPath: 'criadoEm' },
      { databaseName: 'atualizado_em', propertyName: 'atualizadoEm', propertyPath: 'atualizadoEm' },
      { databaseName: 'paginaEventoId', databaseNameWithoutPrefixes: 'paginaEventoId', givenDatabaseName: 'paginaEventoId', propertyName: 'paginaEvento', propertyPath: 'paginaEvento.id', relationMetadata: { propertyName: 'paginaEvento' }, referencedColumn: { propertyName: 'id' } },
    ];
    const pages = [[{ recovery_id: 'evento-1', recovery_tenantId: 'tenant-1', recovery_titulo: 'Evento', recovery_descricao: null, recovery_dataEvento: new Date('2026-01-01T00:00:00.000Z'), recovery_valor: '20.00', recovery_urlImagem: null, recovery_ativo: true, recovery_criadoEm: new Date('2026-01-01T00:00:00.000Z'), recovery_atualizadoEm: new Date('2026-01-01T00:00:00.000Z'), recovery_paginaEventoId: 'pagina-1' }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'paginaEvento' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class EventoProjection {}, entityName: 'Evento', tableName: 'eventos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['PaginaEvento'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Evento') });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'evento-pagina-metadata', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/eventos.jsonl.gz')).toString('utf8').trim());
        expect(row.paginaEventoId).toBe('pagina-1');
        expect(row).not.toHaveProperty('paginaEvento');
        expect(builder.addSelect).toHaveBeenCalledWith('recovery."paginaEventoId"', 'recovery_paginaEventoId');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('does not serialize the Evento paginaEvento relation object', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'tenant_id', propertyName: 'tenantId' }, { databaseName: 'titulo', propertyName: 'titulo' }, { databaseName: 'paginaEventoId', databaseNameWithoutPrefixes: 'paginaEventoId', givenDatabaseName: 'paginaEventoId', propertyName: 'paginaEvento', relationMetadata: { propertyName: 'paginaEvento' } }];
    const pages = [[{ recovery_id: 'evento-2', recovery_tenantId: 'tenant-1', recovery_titulo: 'Evento', recovery_paginaEventoId: 'pagina-2', recovery_paginaEvento: { id: 'pagina-2', titulo: 'PAGINA_RELATION_MARKER' } }], []];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => pages.shift()) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'paginaEvento' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class EventoRelation {}, entityName: 'Evento', tableName: 'eventos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['PaginaEvento'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Evento').filter((policy) => ['id', 'tenantId', 'titulo', 'paginaEventoId'].includes(policy.propertyName)) });
      const result = await new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'evento-relation-excluded', timeoutMs: 5_000 });
      try {
        const row = JSON.parse(gunzipSync(await result.handle.read('database/eventos.jsonl.gz')).toString('utf8').trim());
        expect(row.paginaEventoId).toBe('pagina-2');
        expect(row).not.toHaveProperty('paginaEvento');
        expect(JSON.stringify(row)).not.toContain('PAGINA_RELATION_MARKER');
      } finally { await result.handle.dispose(); }
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('preserves the Evento paginaEvento foreign key as a scalar value', () => {
    expect(getTenantRecoveryColumnPolicies('Evento').find((item) => item.propertyName === 'paginaEventoId')).toMatchObject({ propertyName: 'paginaEventoId', policy: 'CAPTURE' });
  });
  it('rejects ambiguous policy matches for Evento paginaEvento', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'tenant_id', propertyName: 'tenantId' }, { databaseName: 'paginaEventoId', givenDatabaseName: 'paginaEventoId', propertyName: 'paginaEvento', relationMetadata: { propertyName: 'paginaEvento' } }];
    const capturePolicy = { policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'uuid' as const };
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [{ propertyName: 'paginaEvento' }], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class EventoAmbiguous {}, entityName: 'Evento', tableName: 'eventos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['PaginaEvento'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: [{ propertyName: 'id', ...capturePolicy }, { propertyName: 'tenantId', ...capturePolicy }, { propertyName: 'paginaEvento', ...capturePolicy }, { propertyName: 'paginaEventoId', ...capturePolicy }] });
      await expect(new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'evento-ambiguous', timeoutMs: 5_000 })).rejects.toThrow('Ambiguous recovery column policy: Evento.paginaEvento');
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
  it('rejects an unclassified persisted Evento column', async () => {
    const original = [...TENANT_RECOVERY_ENTITY_REGISTRY] as any[];
    const columns = [{ databaseName: 'id', propertyName: 'id' }, { databaseName: 'tenant_id', propertyName: 'tenantId' }, { databaseName: 'unexpectedEventoColumn', propertyName: 'unexpectedEventoColumn' }];
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) };
    const runner: any = { isReleased: false, isTransactionActive: true, connect: jest.fn(), startTransaction: jest.fn(), query: jest.fn(), rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }), release: jest.fn(async () => { runner.isReleased = true; }), manager: { createQueryBuilder: jest.fn(() => builder) }, connection: { getMetadata: jest.fn(() => ({ columns, primaryColumns: [columns[0]], relations: [], findColumnWithPropertyName: jest.fn((name) => columns.find((column) => column.propertyName === name)) })) } };
    try {
      (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, { entityClass: class EventoUnknownColumn {}, entityName: 'Evento', tableName: 'eventos', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['PaginaEvento'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'ALLOW_LIST', dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: 1, justification: 'test', columnPolicies: getTenantRecoveryColumnPolicies('Evento').filter((policy) => ['id', 'tenantId'].includes(policy.propertyName)) });
      await expect(new TenantRecoveryCaptureService({ createQueryRunner: () => runner } as any, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: 'tenant-1', packageId: 'evento-unclassified', timeoutMs: 5_000 })).rejects.toThrow('Unclassified persisted recovery column: Evento.unexpectedEventoColumn');
    } finally { (TENANT_RECOVERY_ENTITY_REGISTRY as any).splice(0, TENANT_RECOVERY_ENTITY_REGISTRY.length, ...original); }
  });
});
