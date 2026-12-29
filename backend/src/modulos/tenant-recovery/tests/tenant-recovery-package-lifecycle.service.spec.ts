import type { DataSource, QueryRunner, Repository, UpdateResult } from 'typeorm';

import {
  TenantRecoveryComponentStatus,
  TenantRecoveryPackageStatus,
  TenantRecoveryPackageTrigger,
} from '../enums/tenant-recovery-package.enum';
import { TenantRecoveryPackage } from '../entities/tenant-recovery-package.entity';
import { buildTenantRecoveryIdempotencyHash } from '../tenant-recovery-idempotency';
import { deriveTenantRecoveryAdvisoryLockKey } from '../tenant-recovery-advisory-lock';
import {
  TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS,
  TENANT_RECOVERY_INVALID_COMPLETION_METADATA,
  TENANT_RECOVERY_INVALID_CREATED_BY_ID,
  TENANT_RECOVERY_INVALID_PACKAGE_ID,
  TENANT_RECOVERY_PACKAGE_STATE_CHANGED,
  TENANT_RECOVERY_PACKAGE_UNAVAILABLE,
  TENANT_RECOVERY_OPERATION_FAILED,
  TENANT_RECOVERY_PERSISTENCE_FAILED,
  TENANT_RECOVERY_LOCK_TIMEOUT,
  TenantRecoveryPackageLifecycleService,
} from '../tenant-recovery-package-lifecycle.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
const PACKAGE_ID = '660e8400-e29b-41d4-a716-446655440000';
const CREATOR_ID = '770e8400-e29b-41d4-a716-446655440000';
const HASH = 'a'.repeat(64);
const IDEMPOTENCY_HASH = buildTenantRecoveryIdempotencyHash(TENANT_ID, 'request-1');
const NOW = new Date('2026-08-02T12:00:00.000Z');
const STARTED_AT = new Date('2026-08-02T12:01:00.000Z');
const COMPLETED_AT = new Date('2026-08-02T12:02:00.000Z');

type TypeOrmRepositoryMock = Pick<
  jest.Mocked<Repository<TenantRecoveryPackage>>,
  'find' | 'findOne' | 'create' | 'save' | 'update'
>;

type Harness = {
  dataSource: DataSource;
  dataSourceCreateQueryRunner: jest.Mock;
  queryRunner: QueryRunner;
  queryRunnerControls: {
    connect: jest.Mock;
    startTransaction: jest.Mock;
    commitTransaction: jest.Mock;
    rollbackTransaction: jest.Mock;
    release: jest.Mock;
    query: jest.Mock;
  };
  typeOrmRepository: TypeOrmRepositoryMock;
  service: TenantRecoveryPackageLifecycleService;
};

function updateResult(affected: number | null | undefined): UpdateResult {
  return { affected, generatedMaps: [], raw: undefined };
}

function makeEntity(status: TenantRecoveryPackageStatus): TenantRecoveryPackage {
  return {
    id: PACKAGE_ID,
    sourceTenantId: TENANT_ID,
    tenantRelationId: TENANT_ID,
    tenantRelation: null,
    tenantSnapshot: { secret: 'excluded' },
    status,
    trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
    formatVersion: '1',
    schemaVersion: 'schema',
    applicationVersion: 'application',
    migrationVersion: 'migration',
    databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
    packageArtifactStorageStatus: TenantRecoveryComponentStatus.COMPLETED,
    tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    verificationStatus: TenantRecoveryComponentStatus.NOT_STARTED,
    restoreTestStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    manifestObjectKey: 'private/manifest.json',
    packageObjectPrefix: 'private/package',
    checksumSha256: HASH,
    databaseRowCount: 10,
    storageObjectCount: 2,
    sizeBytes: 100,
    idempotencyKeyHash: IDEMPOTENCY_HASH,
    startedAt: STARTED_AT,
    completedAt: status === TenantRecoveryPackageStatus.PENDING ? null : COMPLETED_AT,
    verifiedAt: null,
    restoreTestedAt: null,
    expiresAt: null,
    createdById: CREATOR_ID,
    errorCode: status === TenantRecoveryPackageStatus.FAILED ? 'SAFE_ERROR' : null,
    sanitizedError: status === TenantRecoveryPackageStatus.FAILED ? 'Tenant recovery package operation failed' : null,
    createdAt: new Date('2026-08-02T11:00:00.000Z'),
    updatedAt: new Date('2026-08-02T11:00:00.000Z'),
  };
}

function makeHarness(clock: () => Date = () => new Date(NOW.getTime())): Harness {
  let transactionActive = false;
  const typeOrmRepository: TypeOrmRepositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
  const manager = {
    getRepository: jest.fn().mockReturnValue(typeOrmRepository),
  };
  const connect = jest.fn().mockResolvedValue(undefined);
  const startTransaction = jest.fn().mockImplementation(() => {
      transactionActive = true;
    });
  const commitTransaction = jest.fn().mockImplementation(() => {
      transactionActive = false;
    });
  const rollbackTransaction = jest.fn().mockImplementation(() => {
      transactionActive = false;
    });
  const release = jest.fn().mockResolvedValue(undefined);
  const query = jest.fn().mockResolvedValue(undefined);
  const queryRunner = {
    connect,
    startTransaction,
    commitTransaction,
    rollbackTransaction,
    release,
    query,
    manager,
  } as unknown as QueryRunner;
  Object.defineProperty(queryRunner, 'isTransactionActive', {
    configurable: true,
    get: () => transactionActive,
  });
  const dataSourceCreateQueryRunner = jest.fn().mockReturnValue(queryRunner);
  const dataSource = { createQueryRunner: dataSourceCreateQueryRunner } as unknown as DataSource;

  return {
    dataSource,
    dataSourceCreateQueryRunner,
    queryRunner,
    queryRunnerControls: { connect, startTransaction, commitTransaction, rollbackTransaction, release, query },
    typeOrmRepository,
    service: new TenantRecoveryPackageLifecycleService(dataSource, clock),
  };
}

function validCreateInput(): Readonly<Record<string, unknown>> {
  return Object.freeze({
    sourceTenantId: TENANT_ID.toUpperCase(),
    idempotencyKey: '  request-1  ',
    createdById: CREATOR_ID.toUpperCase(),
    tenantSnapshot: Object.freeze({ displayName: 'Tenant' }),
    schemaVersion: 'schema-1',
    applicationVersion: 'application-1',
    migrationVersion: 'migration-1',
  });
}

function validCompletionInput(): Readonly<Record<string, unknown>> {
  return {
    sourceTenantId: TENANT_ID,
    packageId: PACKAGE_ID,
    checksumSha256: HASH,
    manifestObjectKey: 'private/manifest.json',
    packageObjectPrefix: 'private/package',
    databaseRowCount: 10,
    storageObjectCount: 2,
    sizeBytes: 100,
    databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
    packageArtifactStorageStatus: TenantRecoveryComponentStatus.COMPLETED,
    tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
  };
}

function expectLifecycleError(action: () => Promise<unknown>, code: string): Promise<void> {
  return expect(action()).rejects.toMatchObject({
    name: 'TenantRecoveryPackageLifecycleError',
    code,
  });
}

describe('TenantRecoveryPackageLifecycleService', () => {
  describe('transaction coordination', () => {
    it('uses a dedicated QueryRunner, READ COMMITTED, commit and one release', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockResolvedValue(entity);

      await harness.service.createPendingPackage(validCreateInput() as never);

      expect(harness.dataSourceCreateQueryRunner).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.connect.mock.invocationCallOrder[0]).toBeLessThan(
        harness.queryRunnerControls.startTransaction.mock.invocationCallOrder[0],
      );
      expect(harness.queryRunnerControls.startTransaction).toHaveBeenCalledWith('READ COMMITTED');
      expect(harness.queryRunner.manager.getRepository).toHaveBeenCalledWith(TenantRecoveryPackage);
      expect(harness.queryRunnerControls.commitTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.rollbackTransaction).not.toHaveBeenCalled();
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
    });

    it('acquires the tenant lock before repository access', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockResolvedValue(entity);

      await harness.service.createPendingPackage(validCreateInput() as never);

      expect(harness.queryRunnerControls.query).toHaveBeenNthCalledWith(1, "SELECT set_config('lock_timeout', $1, true)", ['5000ms']);
      expect(harness.queryRunnerControls.query).toHaveBeenNthCalledWith(2, 'SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [deriveTenantRecoveryAdvisoryLockKey(TENANT_ID)]);
      expect(harness.queryRunnerControls.query.mock.invocationCallOrder[1]).toBeLessThan(
        (harness.queryRunner.manager.getRepository as jest.Mock).mock.invocationCallOrder[0],
      );
    });

    it('preserves lock timeout, rolls back, releases and never reaches the repository', async () => {
      const harness = makeHarness();
      harness.queryRunnerControls.query.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ code: '55P03', message: 'driver lock timeout' });

      await expect(harness.service.createPendingPackage(validCreateInput() as never)).rejects.toMatchObject({
        name: 'TenantRecoveryAdvisoryLockError',
        code: TENANT_RECOVERY_LOCK_TIMEOUT,
      });
      expect(harness.queryRunnerControls.commitTransaction).not.toHaveBeenCalled();
      expect(harness.queryRunnerControls.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
      expect(harness.queryRunner.manager.getRepository).not.toHaveBeenCalled();
      expect(harness.typeOrmRepository.find).not.toHaveBeenCalled();
    });

    it('maps non-timeout lock errors to persistence failure', async () => {
      const harness = makeHarness();
      harness.queryRunnerControls.query.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ code: 'XX000', message: 'driver detail' });

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
      expect(harness.queryRunnerControls.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunner.manager.getRepository).not.toHaveBeenCalled();
    });

    it('rolls back and releases after an unknown operation error without leaking driver details', async () => {
      const harness = makeHarness();
      const driverError = new Error('SELECT secret FROM tenant_recovery_packages');
      harness.typeOrmRepository.find.mockRejectedValue(driverError);

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
      expect(harness.queryRunnerControls.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
      await expect(harness.service.createPendingPackage(validCreateInput() as never)).rejects.not.toThrow(driverError.message);
    });

    it('does not rollback when connect fails and still releases once', async () => {
      const harness = makeHarness();
      harness.queryRunnerControls.connect.mockRejectedValue(new Error('driver connect details'));

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
      expect(harness.queryRunnerControls.rollbackTransaction).not.toHaveBeenCalled();
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
    });

    it('preserves a known lifecycle error when rollback and release fail', async () => {
      const harness = makeHarness();
      harness.typeOrmRepository.find.mockResolvedValue([makeEntity(TenantRecoveryPackageStatus.PENDING), makeEntity(TenantRecoveryPackageStatus.PENDING)]);
      harness.queryRunnerControls.rollbackTransaction.mockRejectedValue(new Error('rollback driver detail'));
      harness.queryRunnerControls.release.mockRejectedValue(new Error('release driver detail'));

      await expect(harness.service.createPendingPackage(validCreateInput() as never)).rejects.toMatchObject({
        name: 'TenantRecoveryPackagePersistenceInvariantError',
        code: 'TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD',
      });
      expect(harness.queryRunnerControls.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
    });

    it('sanitizes a release failure after a successful commit', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockResolvedValue(entity);
      harness.queryRunnerControls.release.mockRejectedValue(new Error('release SQL detail'));

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
      expect(harness.queryRunnerControls.rollbackTransaction).not.toHaveBeenCalled();
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
    });

    it('rolls back after commit failure and releases once', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockResolvedValue(entity);
      harness.queryRunnerControls.commitTransaction.mockRejectedValue(new Error('commit driver detail'));

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
      expect(harness.queryRunnerControls.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('createPendingPackage', () => {
    it('creates a pending package idempotently and returns a frozen minimal DTO', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockResolvedValue(entity);
      const input = validCreateInput();

      const view = await harness.service.createPendingPackage(input as never);

      expect(view).toMatchObject({
        id: PACKAGE_ID,
        sourceTenantId: TENANT_ID,
        status: TenantRecoveryPackageStatus.PENDING,
        trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      });
      expect(Object.isFrozen(view)).toBe(true);
      expect(view).not.toHaveProperty('tenantSnapshot');
      expect(view).not.toHaveProperty('manifestObjectKey');
      expect(view).not.toHaveProperty('packageObjectPrefix');
      expect(view).not.toHaveProperty('createdById');
      expect(harness.typeOrmRepository.create).toHaveBeenCalledWith(expect.objectContaining({
        sourceTenantId: TENANT_ID,
        idempotencyKeyHash: expect.any(String),
        createdById: CREATOR_ID,
      }));
      expect(input).toMatchObject({ sourceTenantId: TENANT_ID.toUpperCase(), idempotencyKey: '  request-1  ' });
    });

    it('returns an existing matching idempotent package without checking active state or creating', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([entity]);

      const view = await harness.service.createPendingPackage(validCreateInput() as never);

      expect(view.id).toBe(PACKAGE_ID);
      expect(harness.typeOrmRepository.find).toHaveBeenCalledTimes(1);
      expect(harness.typeOrmRepository.create).not.toHaveBeenCalled();
      expect(harness.typeOrmRepository.save).not.toHaveBeenCalled();
      expect(harness.queryRunnerControls.commitTransaction).toHaveBeenCalledTimes(1);
    });

    it('blocks an active package after no idempotent match', async () => {
      const harness = makeHarness();
      harness.typeOrmRepository.find.mockResolvedValueOnce([]).mockResolvedValueOnce([makeEntity(TenantRecoveryPackageStatus.RUNNING)]);

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS,
      );
      expect(harness.typeOrmRepository.create).not.toHaveBeenCalled();
    });

    it('fails closed for an exact active-package unique violation and not for another unique violation', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([]);
      harness.typeOrmRepository.create.mockReturnValue(entity);
      harness.typeOrmRepository.save.mockRejectedValueOnce({ code: '23505', constraint: 'ux_trp_one_active_per_tenant' });

      await expectLifecycleError(
        () => harness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS,
      );

      const secondHarness = makeHarness();
      secondHarness.typeOrmRepository.find.mockResolvedValue([]);
      secondHarness.typeOrmRepository.create.mockReturnValue(entity);
      secondHarness.typeOrmRepository.save.mockRejectedValue({ code: '23505', constraint: 'other_unique_constraint' });
      await expectLifecycleError(
        () => secondHarness.service.createPendingPackage(validCreateInput() as never),
        TENANT_RECOVERY_PERSISTENCE_FAILED,
      );
    });

    it('rejects invalid creator before creating a QueryRunner', async () => {
      const harness = makeHarness();

      await expectLifecycleError(
        () => harness.service.createPendingPackage({ ...validCreateInput(), createdById: 'not-a-uuid' } as never),
        TENANT_RECOVERY_INVALID_CREATED_BY_ID,
      );
      expect(harness.dataSourceCreateQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('claimPackage', () => {
    it('claims PENDING with one clock read, rereads and returns a DTO', async () => {
      const clock = jest.fn().mockReturnValue(new Date(NOW.getTime()));
      const harness = makeHarness(clock);
      harness.typeOrmRepository.findOne
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.PENDING))
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.RUNNING));
      harness.typeOrmRepository.update.mockResolvedValue(updateResult(1));

      const view = await harness.service.claimPackage({ sourceTenantId: TENANT_ID.toUpperCase(), packageId: PACKAGE_ID.toUpperCase() });

      expect(view.status).toBe(TenantRecoveryPackageStatus.RUNNING);
      expect(harness.typeOrmRepository.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.PENDING },
        expect.objectContaining({ status: TenantRecoveryPackageStatus.RUNNING, startedAt: NOW, completedAt: null }),
      );
      expect(harness.typeOrmRepository.findOne).toHaveBeenCalledTimes(2);
      expect(clock).toHaveBeenCalledTimes(1);
      expect(harness.queryRunnerControls.query).toHaveBeenCalledTimes(2);
    });

    it('returns package unavailable for a missing or other-tenant package', async () => {
      const harness = makeHarness();
      harness.typeOrmRepository.findOne.mockResolvedValue(null);

      await expectLifecycleError(
        () => harness.service.claimPackage({ sourceTenantId: OTHER_TENANT_ID, packageId: PACKAGE_ID }),
        TENANT_RECOVERY_PACKAGE_UNAVAILABLE,
      );
    });

    it('returns state changed when the conditional claim affects no row', async () => {
      const harness = makeHarness();
      harness.typeOrmRepository.findOne.mockResolvedValue(makeEntity(TenantRecoveryPackageStatus.PENDING));
      harness.typeOrmRepository.update.mockResolvedValue(updateResult(0));

      await expectLifecycleError(
        () => harness.service.claimPackage({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID }),
        TENANT_RECOVERY_PACKAGE_STATE_CHANGED,
      );
      expect(harness.typeOrmRepository.findOne).toHaveBeenCalledTimes(1);
    });
  });

  describe('markCompleted', () => {
    it.each([
      { checksumSha256: 'A'.repeat(64) },
      { checksumSha256: 'a'.repeat(63) },
      { manifestObjectKey: '' },
      { manifestObjectKey: 'manifest\nkey' },
      { packageObjectPrefix: '' },
      { databaseRowCount: -1 },
      { databaseRowCount: 1.5 },
      { databaseRowCount: Number.MAX_SAFE_INTEGER + 1 },
      { databaseStatus: TenantRecoveryComponentStatus.NOT_STARTED },
      { packageArtifactStorageStatus: TenantRecoveryComponentStatus.NOT_STARTED },
      { tenantBusinessFilesStatus: TenantRecoveryComponentStatus.FAILED },
    ])('rejects invalid completion metadata %#', async (override) => {
      const harness = makeHarness();

      await expectLifecycleError(
        () => harness.service.markCompleted({ ...validCompletionInput(), ...override } as never),
        TENANT_RECOVERY_INVALID_COMPLETION_METADATA,
      );
      expect(harness.dataSourceCreateQueryRunner).not.toHaveBeenCalled();
    });

    it('completes RUNNING, rereads and excludes artifact paths from the DTO', async () => {
      const harness = makeHarness(() => new Date(COMPLETED_AT.getTime()));
      harness.typeOrmRepository.findOne
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.RUNNING))
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.COMPLETED));
      harness.typeOrmRepository.update.mockResolvedValue(updateResult(1));

      const view = await harness.service.markCompleted(validCompletionInput() as never);

      expect(view.status).toBe(TenantRecoveryPackageStatus.COMPLETED);
      expect(view).not.toHaveProperty('manifestObjectKey');
      expect(view).not.toHaveProperty('packageObjectPrefix');
      expect(Object.isFrozen(view)).toBe(true);
      expect(harness.typeOrmRepository.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.RUNNING },
        expect.objectContaining({ status: TenantRecoveryPackageStatus.COMPLETED, completedAt: COMPLETED_AT, errorCode: null }),
      );
      expect(harness.typeOrmRepository.findOne).toHaveBeenCalledTimes(2);
      expect(harness.queryRunnerControls.query).toHaveBeenCalledTimes(2);
    });
  });

  describe('markFailed', () => {
    it('sanitizes unknown errors and persists only the fixed message', async () => {
      const harness = makeHarness(() => new Date(COMPLETED_AT.getTime()));
      const failedEntity = makeEntity(TenantRecoveryPackageStatus.FAILED);
      failedEntity.errorCode = TENANT_RECOVERY_OPERATION_FAILED;
      failedEntity.sanitizedError = 'Tenant recovery package operation failed';
      harness.typeOrmRepository.findOne
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.RUNNING))
        .mockResolvedValueOnce(failedEntity);
      harness.typeOrmRepository.update.mockResolvedValue(updateResult(1));
      const externalError = Object.assign(new Error('SELECT secret path and tenant'), {
        stack: 'secret stack',
        cause: 'secret cause',
      });

      const view = await harness.service.markFailed({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, error: externalError });

      expect(view.status).toBe(TenantRecoveryPackageStatus.FAILED);
      expect(view.errorCode).toBe(TENANT_RECOVERY_OPERATION_FAILED);
      expect(view.sanitizedError).toBe('Tenant recovery package operation failed');
      expect(harness.typeOrmRepository.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.RUNNING },
        {
          status: TenantRecoveryPackageStatus.FAILED,
          completedAt: COMPLETED_AT,
          errorCode: TENANT_RECOVERY_OPERATION_FAILED,
          sanitizedError: 'Tenant recovery package operation failed',
        },
      );
      expect(JSON.stringify(harness.typeOrmRepository.update.mock.calls[0])).not.toContain('SELECT secret');
      expect(JSON.stringify(harness.typeOrmRepository.update.mock.calls[0])).not.toContain('secret stack');
      expect(harness.queryRunnerControls.query).toHaveBeenCalledTimes(2);
    });

    it('preserves a safe uppercase error code but rejects unsafe code to the fallback', async () => {
      const harness = makeHarness();
      harness.typeOrmRepository.findOne
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.RUNNING))
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.FAILED));
      harness.typeOrmRepository.update.mockResolvedValue(updateResult(1));

      await harness.service.markFailed({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, error: { code: 'CAPTURE_TIMEOUT', message: 'driver' } });
      expect(harness.typeOrmRepository.update).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({ errorCode: 'CAPTURE_TIMEOUT', sanitizedError: 'Tenant recovery package operation failed' }),
      );

      harness.typeOrmRepository.findOne
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.RUNNING))
        .mockResolvedValueOnce(makeEntity(TenantRecoveryPackageStatus.FAILED));
      await harness.service.markFailed({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, error: { code: 'lowercase' } });
      expect(harness.typeOrmRepository.update).toHaveBeenLastCalledWith(
        expect.any(Object),
        expect.objectContaining({ errorCode: TENANT_RECOVERY_OPERATION_FAILED }),
      );
    });

    it('rejects missing packages and conditional failures without reopening terminal states', async () => {
      const missing = makeHarness();
      missing.typeOrmRepository.findOne.mockResolvedValue(null);
      await expectLifecycleError(
        () => missing.service.markFailed({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, error: new Error('hidden') }),
        TENANT_RECOVERY_PACKAGE_UNAVAILABLE,
      );

      const changed = makeHarness();
      changed.typeOrmRepository.findOne.mockResolvedValue(makeEntity(TenantRecoveryPackageStatus.RUNNING));
      changed.typeOrmRepository.update.mockResolvedValue(updateResult(0));
      await expectLifecycleError(
        () => changed.service.markFailed({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, error: new Error('hidden') }),
        TENANT_RECOVERY_PACKAGE_STATE_CHANGED,
      );
    });
  });

  describe('DTO isolation and validation', () => {
    it('rejects malformed package ids before opening a transaction', async () => {
      const harness = makeHarness();

      await expectLifecycleError(
        () => harness.service.claimPackage({ sourceTenantId: TENANT_ID, packageId: 'not-a-uuid' }),
        TENANT_RECOVERY_INVALID_PACKAGE_ID,
      );
      expect(harness.dataSourceCreateQueryRunner).not.toHaveBeenCalled();
    });

    it('clones DTO dates and does not mutate the entity', async () => {
      const harness = makeHarness();
      const entity = makeEntity(TenantRecoveryPackageStatus.PENDING);
      harness.typeOrmRepository.find.mockResolvedValue([entity]);

      const view = await harness.service.createPendingPackage(validCreateInput() as never);
      const originalCreatedAt = entity.createdAt.getTime();
      view.createdAt.setTime(0);

      expect(entity.createdAt.getTime()).toBe(originalCreatedAt);
      expect(Object.keys(view).sort()).toEqual([
        'checksumSha256', 'completedAt', 'createdAt', 'databaseRowCount', 'errorCode', 'id',
        'idempotencyKeyHash', 'sanitizedError', 'sizeBytes', 'sourceTenantId', 'startedAt',
        'status', 'storageObjectCount', 'trigger', 'updatedAt',
      ].sort());
    });
  });
});
