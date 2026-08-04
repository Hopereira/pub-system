import type { Repository, UpdateResult } from 'typeorm';

import {
  TenantRecoveryComponentStatus,
  TenantRecoveryPackageStatus,
  TenantRecoveryPackageTrigger,
} from '../enums/tenant-recovery-package.enum';
import { TenantRecoveryPackage } from '../entities/tenant-recovery-package.entity';
import { TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES } from '../tenant-recovery-state-machine';
import {
  TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD,
  TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES,
  TenantRecoveryPackageRepository,
  TenantRecoveryPackagePersistenceInvariantError,
} from '../tenant-recovery-package.repository';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
const PACKAGE_ID = '660e8400-e29b-41d4-a716-446655440000';
const HASH = 'a'.repeat(64);
const STARTED_AT = new Date('2026-08-02T10:00:00.000Z');
const COMPLETED_AT = new Date('2026-08-02T10:05:00.000Z');

type RepositoryMock = Pick<jest.Mocked<Repository<TenantRecoveryPackage>>, 'find' | 'findOne' | 'create' | 'save' | 'update'>;

function createRepositoryMock(): RepositoryMock {
  return {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
}

function createPackage(overrides: Partial<TenantRecoveryPackage> = {}): TenantRecoveryPackage {
  return {
    id: PACKAGE_ID,
    sourceTenantId: TENANT_ID,
    tenantRelationId: TENANT_ID,
    tenantRelation: null,
    tenantSnapshot: null,
    status: TenantRecoveryPackageStatus.PENDING,
    trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
    formatVersion: '1',
    schemaVersion: null,
    applicationVersion: null,
    migrationVersion: null,
    databaseStatus: TenantRecoveryComponentStatus.NOT_STARTED,
    packageArtifactStorageStatus: TenantRecoveryComponentStatus.NOT_STARTED,
    tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    verificationStatus: TenantRecoveryComponentStatus.NOT_STARTED,
    restoreTestStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
    manifestObjectKey: null,
    packageObjectPrefix: null,
    checksumSha256: null,
    databaseRowCount: 0,
    storageObjectCount: 0,
    sizeBytes: 0,
    idempotencyKeyHash: HASH,
    startedAt: null,
    completedAt: null,
    verifiedAt: null,
    restoreTestedAt: null,
    expiresAt: null,
    createdById: null,
    errorCode: null,
    sanitizedError: null,
    createdAt: new Date('2026-08-02T09:00:00.000Z'),
    updatedAt: new Date('2026-08-02T09:00:00.000Z'),
    ...overrides,
  };
}

function updateResult(affected: number | null | undefined): UpdateResult {
  return { affected, generatedMaps: [], raw: undefined } as UpdateResult;
}

describe('TenantRecoveryPackageRepository', () => {
  let repositoryMock: RepositoryMock;
  let repository: TenantRecoveryPackageRepository;

  beforeEach(() => {
    repositoryMock = createRepositoryMock();
    repository = new TenantRecoveryPackageRepository(repositoryMock as unknown as Repository<TenantRecoveryPackage>);
  });

  describe('tenant-scoped reads', () => {
    it('findByIdForTenant includes package id and source tenant id', async () => {
      const packageEntity = createPackage();
      repositoryMock.findOne.mockResolvedValue(packageEntity);

      await expect(repository.findByIdForTenant(TENANT_ID, PACKAGE_ID)).resolves.toBe(packageEntity);
      expect(repositoryMock.findOne).toHaveBeenCalledWith({ where: { id: PACKAGE_ID, sourceTenantId: TENANT_ID } });
    });

    it('does not query by package id alone', async () => {
      repositoryMock.findOne.mockResolvedValue(null);

      await repository.findByIdForTenant(TENANT_ID, PACKAGE_ID);

      const criteria = repositoryMock.findOne.mock.calls[0][0];
      expect(criteria).toMatchObject({ where: { id: PACKAGE_ID, sourceTenantId: TENANT_ID } });
      expect(criteria).not.toEqual({ where: { id: PACKAGE_ID } });
    });

    it('returns null when the repository returns no package for the tenant', async () => {
      repositoryMock.findOne.mockResolvedValue(null);

      await expect(repository.findByIdForTenant(OTHER_TENANT_ID, PACKAGE_ID)).resolves.toBeNull();
    });

    it('findByIdempotencyHashForTenant applies tenant, hash, descending order and take two', async () => {
      const packageEntity = createPackage();
      repositoryMock.find.mockResolvedValue([packageEntity]);

      await expect(repository.findByIdempotencyHashForTenant(TENANT_ID, HASH)).resolves.toBe(packageEntity);
      expect(repositoryMock.find).toHaveBeenCalledWith({
        where: { sourceTenantId: TENANT_ID, idempotencyKeyHash: HASH },
        order: { createdAt: 'DESC' },
        take: 2,
      });
    });

    it('returns null for no idempotency records and the record for one result', async () => {
      repositoryMock.find.mockResolvedValueOnce([]).mockResolvedValueOnce([createPackage()]);

      await expect(repository.findByIdempotencyHashForTenant(TENANT_ID, HASH)).resolves.toBeNull();
      await expect(repository.findByIdempotencyHashForTenant(TENANT_ID, HASH)).resolves.toBeDefined();
    });

    it('fails closed when idempotency cardinality is greater than one', async () => {
      repositoryMock.find.mockResolvedValue([createPackage(), createPackage({ id: 'different' })]);

      await expect(repository.findByIdempotencyHashForTenant(TENANT_ID, HASH)).rejects.toMatchObject({
        name: 'TenantRecoveryPackagePersistenceInvariantError',
        code: TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD,
      });
      await expect(repository.findByIdempotencyHashForTenant(TENANT_ID, HASH)).rejects.toThrow(
        'Tenant recovery package persistence invariant was violated',
      );
      try {
        await repository.findByIdempotencyHashForTenant(TENANT_ID, HASH);
      } catch (error) {
        expect(error).toBeInstanceOf(TenantRecoveryPackagePersistenceInvariantError);
        expect((error as Error).message).not.toContain(TENANT_ID);
        expect((error as Error).message).not.toContain(HASH);
        expect((error as Error).message).not.toContain(PACKAGE_ID);
        expect((error as Error).message).not.toMatch(/select|sql/i);
      }
    });

    it('findActiveForTenant uses the C1 active status constant and tenant filter', async () => {
      repositoryMock.find.mockResolvedValue([createPackage({ status: TenantRecoveryPackageStatus.RUNNING })]);

      await expect(repository.findActiveForTenant(TENANT_ID)).resolves.toBeDefined();
      const criteria = repositoryMock.find.mock.calls[0][0];
      expect(criteria).toMatchObject({ where: { sourceTenantId: TENANT_ID }, order: { createdAt: 'DESC' }, take: 2 });
      const where = criteria.where as unknown as { status: unknown };
      expect(where.status).toEqual(expect.objectContaining({ _value: [...TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES] }));
    });

    it('returns null or the single active package', async () => {
      repositoryMock.find.mockResolvedValueOnce([]).mockResolvedValueOnce([createPackage()]);

      await expect(repository.findActiveForTenant(TENANT_ID)).resolves.toBeNull();
      await expect(repository.findActiveForTenant(TENANT_ID)).resolves.toBeDefined();
    });

    it('fails closed when more than one active package is persisted', async () => {
      repositoryMock.find.mockResolvedValue([createPackage(), createPackage({ id: 'different' })]);

      await expect(repository.findActiveForTenant(TENANT_ID)).rejects.toMatchObject({
        code: TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES,
      });
      await expect(repository.findActiveForTenant(TENANT_ID)).rejects.toThrow(
        'Tenant recovery package persistence invariant was violated',
      );
    });

    it('hasActivePackageForTenant delegates to findActiveForTenant', async () => {
      repositoryMock.find.mockResolvedValueOnce([]).mockResolvedValueOnce([createPackage()]);

      await expect(repository.hasActivePackageForTenant(TENANT_ID)).resolves.toBe(false);
      await expect(repository.hasActivePackageForTenant(TENANT_ID)).resolves.toBe(true);
      expect(repositoryMock.find).toHaveBeenCalledTimes(2);
    });
  });

  describe('createPending', () => {
    it('creates and saves only the allowed pending fields', async () => {
      const created = createPackage();
      const saved = createPackage({ status: TenantRecoveryPackageStatus.PENDING });
      repositoryMock.create.mockReturnValue(created);
      repositoryMock.save.mockResolvedValue(saved);
      const input = Object.freeze({
        sourceTenantId: TENANT_ID,
        idempotencyKeyHash: HASH,
        createdById: '770e8400-e29b-41d4-a716-446655440000',
        tenantSnapshot: Object.freeze({ name: 'Tenant' }),
        schemaVersion: 'schema-1',
        applicationVersion: 'app-1',
        migrationVersion: 'migration-1',
      });

      await expect(repository.createPending(input)).resolves.toBe(saved);
      expect(repositoryMock.create).toHaveBeenCalledWith({
        sourceTenantId: TENANT_ID,
        tenantRelationId: TENANT_ID,
        tenantSnapshot: { name: 'Tenant' },
        status: TenantRecoveryPackageStatus.PENDING,
        trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
        schemaVersion: 'schema-1',
        applicationVersion: 'app-1',
        migrationVersion: 'migration-1',
        idempotencyKeyHash: HASH,
        createdById: '770e8400-e29b-41d4-a716-446655440000',
      });
      expect(repositoryMock.save).toHaveBeenCalledWith(created);
      expect(repositoryMock.find).not.toHaveBeenCalled();
      expect(repositoryMock.findOne).not.toHaveBeenCalled();
      expect(repositoryMock.update).not.toHaveBeenCalled();
      expect(input).toMatchObject({ sourceTenantId: TENANT_ID, idempotencyKeyHash: HASH });
    });

    it('stores a null snapshot when it is absent', async () => {
      const created = createPackage();
      repositoryMock.create.mockReturnValue(created);
      repositoryMock.save.mockResolvedValue(created);

      await repository.createPending({
        sourceTenantId: TENANT_ID,
        idempotencyKeyHash: HASH,
        createdById: null,
        tenantSnapshot: null,
        schemaVersion: null,
        applicationVersion: null,
        migrationVersion: null,
      });

      expect(repositoryMock.create).toHaveBeenCalledWith(expect.objectContaining({ tenantSnapshot: null }));
    });
  });

  describe('claimPending', () => {
    it('updates only a pending package for the same tenant', async () => {
      repositoryMock.update.mockResolvedValue(updateResult(1));

      await expect(repository.claimPending({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, startedAt: STARTED_AT })).resolves.toBe(true);
      expect(repositoryMock.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.PENDING },
        {
          status: TenantRecoveryPackageStatus.RUNNING,
          startedAt: STARTED_AT,
          completedAt: null,
          errorCode: null,
          sanitizedError: null,
        },
      );
      expect(repositoryMock.find).not.toHaveBeenCalled();
      expect(repositoryMock.findOne).not.toHaveBeenCalled();
    });

    it.each([0, null, undefined])('returns false when affected is %p', async (affected) => {
      repositoryMock.update.mockResolvedValue(updateResult(affected));

      await expect(repository.claimPending({ sourceTenantId: TENANT_ID, packageId: PACKAGE_ID, startedAt: STARTED_AT })).resolves.toBe(false);
    });
  });

  describe('markCompleted', () => {
    it('updates only a running package for the same tenant and clears errors', async () => {
      repositoryMock.update.mockResolvedValue(updateResult(1));
      const input = {
        sourceTenantId: TENANT_ID,
        packageId: PACKAGE_ID,
        completedAt: COMPLETED_AT,
        checksumSha256: HASH,
        manifestObjectKey: 'manifest.jsonl',
        packageObjectPrefix: 'tenant/package',
        databaseRowCount: 10,
        storageObjectCount: 2,
        sizeBytes: 100,
        databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
        packageArtifactStorageStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
        tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
      } as const;

      await expect(repository.markCompleted(input)).resolves.toBe(true);
      expect(repositoryMock.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.RUNNING },
        {
          status: TenantRecoveryPackageStatus.COMPLETED,
          completedAt: COMPLETED_AT,
          checksumSha256: HASH,
          manifestObjectKey: 'manifest.jsonl',
          packageObjectPrefix: 'tenant/package',
          databaseRowCount: 10,
          storageObjectCount: 2,
          sizeBytes: 100,
          databaseStatus: TenantRecoveryComponentStatus.COMPLETED,
          packageArtifactStorageStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
          tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
          errorCode: null,
          sanitizedError: null,
        },
      );
      const patch = repositoryMock.update.mock.calls[0][1];
      expect(patch).not.toHaveProperty('sourceTenantId');
      expect(patch).not.toHaveProperty('tenantRelationId');
      expect(patch).not.toHaveProperty('tenantSnapshot');
      expect(patch).not.toHaveProperty('trigger');
      expect(patch).not.toHaveProperty('idempotencyKeyHash');
      expect(patch).not.toHaveProperty('createdById');
      expect(patch).not.toHaveProperty('startedAt');
      expect(patch).not.toHaveProperty('verificationStatus');
      expect(patch).not.toHaveProperty('restoreTestStatus');
      expect(patch).not.toHaveProperty('verifiedAt');
      expect(patch).not.toHaveProperty('restoreTestedAt');
      expect(patch).not.toHaveProperty('expiresAt');
    });

    it.each([0, null, undefined])('returns false when affected is %p', async (affected) => {
      repositoryMock.update.mockResolvedValue(updateResult(affected));

      await expect(repository.markCompleted({
        sourceTenantId: TENANT_ID,
        packageId: PACKAGE_ID,
        completedAt: COMPLETED_AT,
        checksumSha256: null,
        manifestObjectKey: null,
        packageObjectPrefix: null,
        databaseRowCount: 0,
        storageObjectCount: 0,
        sizeBytes: 0,
        databaseStatus: TenantRecoveryComponentStatus.NOT_STARTED,
        packageArtifactStorageStatus: TenantRecoveryComponentStatus.NOT_STARTED,
        tenantBusinessFilesStatus: TenantRecoveryComponentStatus.NOT_APPLICABLE,
      })).resolves.toBe(false);
    });
  });

  describe('markFailed', () => {
    it('updates only a running package for the same tenant without accepting an Error object', async () => {
      repositoryMock.update.mockResolvedValue(updateResult(1));
      const input = {
        sourceTenantId: TENANT_ID,
        packageId: PACKAGE_ID,
        completedAt: COMPLETED_AT,
        errorCode: 'CAPTURE_FAILED',
        sanitizedError: 'Capture failed',
      } as const;

      await expect(repository.markFailed(input)).resolves.toBe(true);
      expect(repositoryMock.update).toHaveBeenCalledWith(
        { id: PACKAGE_ID, sourceTenantId: TENANT_ID, status: TenantRecoveryPackageStatus.RUNNING },
        {
          status: TenantRecoveryPackageStatus.FAILED,
          completedAt: COMPLETED_AT,
          errorCode: 'CAPTURE_FAILED',
          sanitizedError: 'Capture failed',
        },
      );
      const patch = repositoryMock.update.mock.calls[0][1];
      expect(patch).not.toHaveProperty('stack');
      expect(patch).not.toHaveProperty('cause');
      expect(patch).not.toHaveProperty('sourceTenantId');
      expect(patch).not.toHaveProperty('tenantRelationId');
    });

    it.each([0, null, undefined])('returns false when affected is %p', async (affected) => {
      repositoryMock.update.mockResolvedValue(updateResult(affected));

      await expect(repository.markFailed({
        sourceTenantId: TENANT_ID,
        packageId: PACKAGE_ID,
        completedAt: COMPLETED_AT,
        errorCode: 'CAPTURE_FAILED',
        sanitizedError: 'Capture failed',
      })).resolves.toBe(false);
    });
  });
});
