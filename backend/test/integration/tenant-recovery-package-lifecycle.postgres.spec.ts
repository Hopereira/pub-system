import { randomUUID } from 'node:crypto';
import { In } from 'typeorm';
import type { DataSource } from 'typeorm';

import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { TenantRecoveryPackage } from '../../src/modulos/tenant-recovery/entities/tenant-recovery-package.entity';
import {
  TenantRecoveryComponentStatus,
  TenantRecoveryPackageStatus,
  TenantRecoveryPackageTrigger,
} from '../../src/modulos/tenant-recovery/enums/tenant-recovery-package.enum';
import {
  acquireTenantRecoveryAdvisoryLock,
} from '../../src/modulos/tenant-recovery/tenant-recovery-advisory-lock';
import {
  TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS,
  TENANT_RECOVERY_LOCK_TIMEOUT,
  TENANT_RECOVERY_OPERATION_FAILED,
  TENANT_RECOVERY_PACKAGE_UNAVAILABLE,
  TenantRecoveryPackageLifecycleService,
} from '../../src/modulos/tenant-recovery/tenant-recovery-package-lifecycle.service';
import {
  TENANT_RECOVERY_INVALID_STATUS_TRANSITION,
} from '../../src/modulos/tenant-recovery/tenant-recovery-state-machine';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

describe('Tenant Recovery Package Lifecycle PostgreSQL integration', () => {
  let context: PostgresIntegrationContext;
  const tenantIds: string[] = [];

  const createTenant = async (): Promise<Tenant> => {
    const unique = randomUUID();
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: `Recovery integration ${unique}`,
      slug: `recovery-integration-${unique}`,
      status: TenantStatus.ATIVO,
      plano: TenantPlano.FREE,
    });
    tenantIds.push(tenant.id);
    return tenant;
  };

  const createInput = (tenantId: string, idempotencyKey = `key-${randomUUID()}`) => ({
    sourceTenantId: tenantId,
    idempotencyKey,
    createdById: null,
    tenantSnapshot: { name: 'integration-fixture' },
  });

  const packagesFor = (tenantId: string) => context.observer.getRepository(TenantRecoveryPackage).find({
    where: { sourceTenantId: tenantId },
    order: { createdAt: 'ASC' },
  });

  const assertPoolUsable = async (): Promise<void> => {
    expect(await context.dataSourceA.query('SELECT 1 AS value')).toEqual([{ value: 1 }]);
    expect(await context.dataSourceB.query('SELECT 1 AS value')).toEqual([{ value: 1 }]);
    expect(await context.observer.query('SELECT 1 AS value')).toEqual([{ value: 1 }]);
  };

  const normalizePgTextArray = (value: unknown): string[] => {
    if (Array.isArray(value)) {
      return value.map((item) => String(item));
    }

    if (typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
      const innerValue = value.slice(1, -1);
      return innerValue.length === 0 ? [] : innerValue.split(',').map((item) => item.replace(/^"|"$/g, ''));
    }

    throw new Error('Unexpected PostgreSQL index column metadata');
  };

  const releaseRunner = async (runner: ReturnType<DataSource['createQueryRunner']>): Promise<void> => {
    try {
      if (runner.isTransactionActive) {
        await runner.rollbackTransaction();
      }
    } finally {
      if (!runner.isReleased) {
        await runner.release();
      }
    }
  };

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });

  afterAll(async () => {
    if (!context) return;

    try {
      if (tenantIds.length > 0) {
        await context.observer.getRepository(TenantRecoveryPackage).delete({ sourceTenantId: In(tenantIds) });
        await context.observer.getRepository(Tenant).delete({ id: In(tenantIds) });
      }
    } finally {
      await context.cleanup();
    }
  });

  it('confirms the package table and partial active-package index', async () => {
    const table = await context.observer.query(
      "SELECT to_regclass('public.tenant_recovery_packages') AS table_name",
    );
    expect(table).toEqual([{ table_name: 'tenant_recovery_packages' }]);

    const columns = await context.observer.query(
      'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = ANY($3::text[])',
      ['public', 'tenant_recovery_packages', ['source_tenant_id', 'idempotency_key_hash']],
    );
    expect(columns.map((row: { column_name: string }) => row.column_name).sort()).toEqual([
      'idempotency_key_hash',
      'source_tenant_id',
    ]);

    const indexes = await context.observer.query(
      `SELECT
        index_class.relname AS index_name,
        index_info.indisunique AS is_unique,
        array_agg(attribute.attname ORDER BY key_position.ordinality) AS columns,
        pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate
      FROM pg_index index_info
      JOIN pg_class table_class ON table_class.oid = index_info.indrelid
      JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
      JOIN pg_class index_class ON index_class.oid = index_info.indexrelid
      JOIN unnest(index_info.indkey) WITH ORDINALITY AS key_position(attnum, ordinality) ON TRUE
      JOIN pg_attribute attribute ON attribute.attrelid = table_class.oid AND attribute.attnum = key_position.attnum
      WHERE namespace.nspname = $1 AND table_class.relname = $2 AND index_class.relname = $3
      GROUP BY index_class.relname, index_info.indisunique, index_info.indpred, index_info.indrelid`,
      ['public', 'tenant_recovery_packages', 'ux_trp_one_active_per_tenant'],
    );
    expect(indexes).toHaveLength(1);
    expect(indexes[0].index_name).toBe('ux_trp_one_active_per_tenant');
    expect(indexes[0].is_unique).toBe(true);
    expect(normalizePgTextArray(indexes[0].columns)).toEqual(['source_tenant_id']);
    expect(indexes[0].predicate).toContain('PENDING');
    expect(indexes[0].predicate).toContain('RUNNING');
    expect(indexes[0].predicate).toContain('VERIFYING');
    expect(indexes[0].predicate).not.toContain('COMPLETED');
    expect(indexes[0].predicate).not.toContain('FAILED');
  });

  it('persists a real PENDING package and returns the restricted DTO', async () => {
    const tenant = await createTenant();
    const view = await new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(createInput(tenant.id));
    const rows = await packagesFor(tenant.id);

    expect(view).toMatchObject({
      id: expect.any(String),
      sourceTenantId: tenant.id,
      status: TenantRecoveryPackageStatus.PENDING,
      trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      startedAt: null,
      completedAt: null,
      errorCode: null,
      sanitizedError: null,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(view).not.toHaveProperty('tenantSnapshot');
    expect(view).not.toHaveProperty('manifestObjectKey');
    expect(view).not.toHaveProperty('packageObjectPrefix');
    expect(view).not.toHaveProperty('createdById');
    expect(rows).toHaveLength(1);
    expect(rows[0].tenantRelationId).toBe(tenant.id);
    expect(rows[0].idempotencyKeyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is idempotent sequentially without storing the raw key', async () => {
    const tenant = await createTenant();
    const input = createInput(tenant.id, 'sequential-key');
    const first = await new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(input);
    const second = await new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(input);
    const rows = await packagesFor(tenant.id);

    expect(second.id).toBe(first.id);
    expect(second.status).toBe(TenantRecoveryPackageStatus.PENDING);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain(input.idempotencyKey);
  });

  it('is idempotent under concurrent creation for the same tenant and key', async () => {
    const tenant = await createTenant();
    const input = createInput(tenant.id, 'concurrent-idempotency');
    const [first, second] = await Promise.all([
      new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(input),
      new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(input),
    ]);

    expect(first.id).toBe(second.id);
    expect(await packagesFor(tenant.id)).toHaveLength(1);
  });

  it('allows exactly one active package under concurrent distinct requests', async () => {
    const tenant = await createTenant();
    const results = await Promise.allSettled([
      new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(createInput(tenant.id, 'active-a')),
      new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(createInput(tenant.id, 'active-b')),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS,
    });
    expect(await packagesFor(tenant.id)).toHaveLength(1);
  });

  it('processes different tenants independently', async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const [first, second] = await Promise.all([
      new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(createInput(tenantA.id, 'tenant-a')),
      new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(createInput(tenantB.id, 'tenant-b')),
    ]);

    expect(first.id).not.toBe(second.id);
    expect(first.sourceTenantId).toBe(tenantA.id);
    expect(second.sourceTenantId).toBe(tenantB.id);
  });

  it('does not block a different tenant while one tenant lock is held', async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const holder = context.dataSourceA.createQueryRunner();

    await holder.connect();
    await holder.startTransaction('READ COMMITTED');
    try {
      await acquireTenantRecoveryAdvisoryLock(holder, tenantA.id);
      const result = await Promise.race([
        new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(createInput(tenantB.id, 'independent-tenant')),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('different tenant lock did not complete')), 3000)),
      ]);
      expect(result.sourceTenantId).toBe(tenantB.id);
    } finally {
      await releaseRunner(holder);
    }
  });

  it('times out on a held same-tenant lock and reuses the pool afterward', async () => {
    const tenant = await createTenant();
    const holder = context.dataSourceA.createQueryRunner();

    await holder.connect();
    await holder.startTransaction('READ COMMITTED');
    try {
      await acquireTenantRecoveryAdvisoryLock(holder, tenant.id);
      await expect(
        new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(createInput(tenant.id, 'blocked-key')),
      ).rejects.toMatchObject({ code: TENANT_RECOVERY_LOCK_TIMEOUT });
      expect(await packagesFor(tenant.id)).toHaveLength(0);
    } finally {
      await releaseRunner(holder);
    }

    const recovered = await new TenantRecoveryPackageLifecycleService(context.dataSourceB).createPendingPackage(createInput(tenant.id, 'recovered-key'));
    expect(recovered.status).toBe(TenantRecoveryPackageStatus.PENDING);
    await assertPoolUsable();
  }, 20000);

  it('keeps lock_timeout local to the transaction', async () => {
    const runner = context.dataSourceA.createQueryRunner();
    await runner.connect();
    try {
      const before = await runner.query('SHOW lock_timeout');
      await runner.startTransaction('READ COMMITTED');
      await acquireTenantRecoveryAdvisoryLock(runner, randomUUID());
      const inside = await runner.query('SHOW lock_timeout');
      expect(String(inside[0].lock_timeout)).toMatch(/5s|5000ms/);
      await runner.commitTransaction();
      const after = await runner.query('SHOW lock_timeout');
      expect(after[0].lock_timeout).toBe(before[0].lock_timeout);
    } finally {
      await releaseRunner(runner);
    }
  });

  it('allows exactly one concurrent claim of a PENDING package', async () => {
    const tenant = await createTenant();
    const created = await new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(createInput(tenant.id, 'claim-key'));
    const results = await Promise.allSettled([
      new TenantRecoveryPackageLifecycleService(context.dataSourceA).claimPackage({ sourceTenantId: tenant.id, packageId: created.id }),
      new TenantRecoveryPackageLifecycleService(context.dataSourceB).claimPackage({ sourceTenantId: tenant.id, packageId: created.id }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const row = (await packagesFor(tenant.id))[0];
    expect(row.status).toBe(TenantRecoveryPackageStatus.RUNNING);
    expect(row.startedAt).not.toBeNull();
  });

  it('persists COMPLETED metadata and keeps the DTO restricted', async () => {
    const tenant = await createTenant();
    const service = new TenantRecoveryPackageLifecycleService(context.dataSourceA);
    const created = await service.createPendingPackage(createInput(tenant.id, 'complete-key'));
    await service.claimPackage({ sourceTenantId: tenant.id, packageId: created.id });
    const completed = await service.markCompleted({
      sourceTenantId: tenant.id,
      packageId: created.id,
      checksumSha256: 'b'.repeat(64),
      manifestObjectKey: 'private/manifest.json',
      packageObjectPrefix: 'private/package',
      databaseRowCount: 12,
      storageObjectCount: 4,
      sizeBytes: 4096,
      databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
      packageArtifactStorageStatus: TenantRecoveryComponentStatus.COMPLETED,
      tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    });
    const row = (await packagesFor(tenant.id))[0];

    expect(completed.status).toBe(TenantRecoveryPackageStatus.COMPLETED);
    expect(completed.completedAt).not.toBeNull();
    expect(typeof completed.databaseRowCount).toBe('number');
    expect(completed.databaseRowCount).toBe(12);
    expect(typeof completed.storageObjectCount).toBe('number');
    expect(completed.storageObjectCount).toBe(4);
    expect(typeof completed.sizeBytes).toBe('number');
    expect(completed.sizeBytes).toBe(4096);
    expect(completed).not.toHaveProperty('manifestObjectKey');
    expect(completed).not.toHaveProperty('packageObjectPrefix');
    expect(typeof row.databaseRowCount).toBe('number');
    expect(typeof row.storageObjectCount).toBe('number');
    expect(typeof row.sizeBytes).toBe('number');
    expect(row).toMatchObject({
      status: TenantRecoveryPackageStatus.COMPLETED,
      checksumSha256: 'b'.repeat(64),
      manifestObjectKey: 'private/manifest.json',
      packageObjectPrefix: 'private/package',
      databaseRowCount: 12,
      storageObjectCount: 4,
      sizeBytes: 4096,
      errorCode: null,
      sanitizedError: null,
    });
    await expect(service.claimPackage({ sourceTenantId: tenant.id, packageId: created.id })).rejects.toMatchObject({
      code: TENANT_RECOVERY_INVALID_STATUS_TRANSITION,
    });
  });

  it('persists FAILED with a fixed sanitized message', async () => {
    const tenant = await createTenant();
    const service = new TenantRecoveryPackageLifecycleService(context.dataSourceA);
    const created = await service.createPendingPackage(createInput(tenant.id, 'failure-key'));
    await service.claimPackage({ sourceTenantId: tenant.id, packageId: created.id });
    const marker = 'SECRET_FAILURE_MARKER';
    await service.markFailed({
      sourceTenantId: tenant.id,
      packageId: created.id,
      error: Object.assign(new Error(`${tenant.id} ${created.id} SELECT ${marker} /tmp/secret`), {
        stack: marker,
        cause: marker,
      }),
    });
    const row = (await packagesFor(tenant.id))[0];

    expect(row.status).toBe(TenantRecoveryPackageStatus.FAILED);
    expect(row.completedAt).not.toBeNull();
    expect(row.errorCode).toBe(TENANT_RECOVERY_OPERATION_FAILED);
    expect(row.sanitizedError).toBe('Tenant recovery package operation failed');
    expect(JSON.stringify(row)).not.toContain(marker);
    expect(JSON.stringify(row)).not.toContain('SELECT');
    await expect(service.markFailed({ sourceTenantId: tenant.id, packageId: created.id, error: new Error('retry') })).rejects.toMatchObject({
      code: TENANT_RECOVERY_INVALID_STATUS_TRANSITION,
    });
  });

  it('rejects a package id from another tenant without revealing it', async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const created = await new TenantRecoveryPackageLifecycleService(context.dataSourceA).createPendingPackage(createInput(tenantA.id, 'cross-tenant'));
    const before = await packagesFor(tenantA.id);

    await expect(
      new TenantRecoveryPackageLifecycleService(context.dataSourceB).claimPackage({ sourceTenantId: tenantB.id, packageId: created.id }),
    ).rejects.toMatchObject({ code: TENANT_RECOVERY_PACKAGE_UNAVAILABLE });
    expect(await packagesFor(tenantA.id)).toEqual(before);
    expect(await packagesFor(tenantB.id)).toHaveLength(0);
  });

  it('enforces and then releases the partial active-package constraint', async () => {
    const tenant = await createTenant();
    const repository = context.observer.getRepository(TenantRecoveryPackage);
    const first = await repository.save({
      sourceTenantId: tenant.id,
      tenantRelationId: tenant.id,
      tenantSnapshot: null,
      status: TenantRecoveryPackageStatus.PENDING,
      trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      idempotencyKeyHash: 'c'.repeat(64),
    });

    await expect(repository.save({
      sourceTenantId: tenant.id,
      tenantRelationId: tenant.id,
      tenantSnapshot: null,
      status: TenantRecoveryPackageStatus.PENDING,
      trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      idempotencyKeyHash: 'd'.repeat(64),
    })).rejects.toMatchObject({ code: '23505', constraint: 'ux_trp_one_active_per_tenant' });

    await repository.update({ id: first.id }, { status: TenantRecoveryPackageStatus.COMPLETED });
    await expect(repository.save({
      sourceTenantId: tenant.id,
      tenantRelationId: tenant.id,
      tenantSnapshot: null,
      status: TenantRecoveryPackageStatus.PENDING,
      trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      idempotencyKeyHash: 'e'.repeat(64),
    })).resolves.toBeDefined();
    await assertPoolUsable();
  });

  it('releases the same transaction lock on rollback and commit', async () => {
    for (const finish of ['rollback', 'commit'] as const) {
      const lockTenantId = randomUUID();
      const runnerA = context.dataSourceA.createQueryRunner();
      const runnerB = context.dataSourceB.createQueryRunner();
      await runnerA.connect();
      await runnerB.connect();
      try {
        await runnerA.startTransaction('READ COMMITTED');
        await acquireTenantRecoveryAdvisoryLock(runnerA, lockTenantId);
        if (finish === 'rollback') {
          await runnerA.rollbackTransaction();
        } else {
          await runnerA.commitTransaction();
        }
        await runnerB.startTransaction('READ COMMITTED');
        await acquireTenantRecoveryAdvisoryLock(runnerB, lockTenantId);
        await runnerB.rollbackTransaction();
      } finally {
        await releaseRunner(runnerA);
        await releaseRunner(runnerB);
      }
    }
  });

  it('holds distinct tenant locks concurrently', async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const runnerA = context.dataSourceA.createQueryRunner();
    const runnerB = context.dataSourceB.createQueryRunner();
    await runnerA.connect();
    await runnerB.connect();
    try {
      await runnerA.startTransaction('READ COMMITTED');
      await acquireTenantRecoveryAdvisoryLock(runnerA, tenantA.id);
      await runnerB.startTransaction('READ COMMITTED');
      await expect(acquireTenantRecoveryAdvisoryLock(runnerB, tenantB.id)).resolves.toBeUndefined();
    } finally {
      await releaseRunner(runnerA);
      await releaseRunner(runnerB);
    }
  });

  it('does not write domain tables during lifecycle operations', async () => {
    const before = await context.observer.query(
      'SELECT (SELECT COUNT(*)::int FROM clientes) AS clientes, (SELECT COUNT(*)::int FROM produtos) AS produtos, (SELECT COUNT(*)::int FROM pedidos) AS pedidos, (SELECT COUNT(*)::int FROM payment_transactions) AS payments',
    );
    const tenant = await createTenant();
    const service = new TenantRecoveryPackageLifecycleService(context.dataSourceA);
    const created = await service.createPendingPackage(createInput(tenant.id, 'domain-counts'));
    await service.claimPackage({ sourceTenantId: tenant.id, packageId: created.id });
    await service.markCompleted({
      sourceTenantId: tenant.id,
      packageId: created.id,
      checksumSha256: 'f'.repeat(64),
      manifestObjectKey: 'manifest',
      packageObjectPrefix: 'package',
      databaseRowCount: 0,
      storageObjectCount: 0,
      sizeBytes: 0,
      databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
      packageArtifactStorageStatus: TenantRecoveryComponentStatus.COMPLETED,
      tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    });
    const after = await context.observer.query(
      'SELECT (SELECT COUNT(*)::int FROM clientes) AS clientes, (SELECT COUNT(*)::int FROM produtos) AS produtos, (SELECT COUNT(*)::int FROM pedidos) AS pedidos, (SELECT COUNT(*)::int FROM payment_transactions) AS payments',
    );
    expect(after).toEqual(before);
  });
});
