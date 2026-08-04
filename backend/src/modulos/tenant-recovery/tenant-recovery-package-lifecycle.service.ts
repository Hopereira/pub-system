import type { DataSource } from 'typeorm';

import {
  TenantRecoveryComponentStatus,
  TenantRecoveryPackageStatus,
  TenantRecoveryPackageTrigger,
} from './enums/tenant-recovery-package.enum';
import { TenantRecoveryPackage } from './entities/tenant-recovery-package.entity';
import {
  buildTenantRecoveryIdempotencyHash,
  normalizeTenantRecoveryIdempotencyKey,
  normalizeTenantRecoverySourceTenantId,
  TenantRecoveryIdempotencyValidationError,
} from './tenant-recovery-idempotency';
import {
  TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD,
  TenantRecoveryPackagePersistenceInvariantError,
  TenantRecoveryPackageRepository,
  TenantRecoveryCreatePendingRecord,
} from './tenant-recovery-package.repository';
import {
  assertTenantRecoveryPackageTransition,
  TenantRecoveryInvalidStatusTransitionError,
} from './tenant-recovery-state-machine';
import {
  acquireTenantRecoveryAdvisoryLock,
  TenantRecoveryAdvisoryLockError,
} from './tenant-recovery-advisory-lock';

export type TenantRecoveryPackageLifecycleView = Readonly<{
  id: string;
  sourceTenantId: string;
  status: TenantRecoveryPackageStatus;
  trigger: TenantRecoveryPackageTrigger;
  idempotencyKeyHash: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  checksumSha256: string | null;
  databaseRowCount: number;
  storageObjectCount: number;
  sizeBytes: number;
  errorCode: string | null;
  sanitizedError: string | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type TenantRecoveryCreatePendingPackageInput = Readonly<{
  sourceTenantId: string;
  idempotencyKey: string;
  createdById?: string | null;
  tenantSnapshot?: Readonly<Record<string, unknown>> | null;
  schemaVersion?: string | null;
  applicationVersion?: string | null;
  migrationVersion?: string | null;
}>;

export type TenantRecoveryClaimPackageInput = Readonly<{
  sourceTenantId: string;
  packageId: string;
}>;

export type TenantRecoveryCompletePackageInput = Readonly<{
  sourceTenantId: string;
  packageId: string;
  checksumSha256: string;
  manifestObjectKey: string;
  packageObjectPrefix: string;
  databaseRowCount: number;
  storageObjectCount: number;
  sizeBytes: number;
  databaseStatus: TenantRecoveryComponentStatus;
  packageArtifactStorageStatus: TenantRecoveryComponentStatus;
  tenantBusinessFilesStatus: TenantRecoveryComponentStatus;
}>;

export type TenantRecoveryFailPackageInput = Readonly<{
  sourceTenantId: string;
  packageId: string;
  error: unknown;
}>;

export const TENANT_RECOVERY_INVALID_PACKAGE_ID = 'TENANT_RECOVERY_INVALID_PACKAGE_ID' as const;
export const TENANT_RECOVERY_INVALID_CREATED_BY_ID = 'TENANT_RECOVERY_INVALID_CREATED_BY_ID' as const;
export const TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS = 'TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS' as const;
export const TENANT_RECOVERY_PACKAGE_UNAVAILABLE = 'TENANT_RECOVERY_PACKAGE_UNAVAILABLE' as const;
export const TENANT_RECOVERY_PACKAGE_STATE_CHANGED = 'TENANT_RECOVERY_PACKAGE_STATE_CHANGED' as const;
export const TENANT_RECOVERY_INVALID_COMPLETION_METADATA = 'TENANT_RECOVERY_INVALID_COMPLETION_METADATA' as const;
export const TENANT_RECOVERY_PERSISTENCE_FAILED = 'TENANT_RECOVERY_PERSISTENCE_FAILED' as const;
export const TENANT_RECOVERY_OPERATION_FAILED = 'TENANT_RECOVERY_OPERATION_FAILED' as const;
export const TENANT_RECOVERY_LOCK_TIMEOUT = 'TENANT_RECOVERY_LOCK_TIMEOUT' as const;

type TenantRecoveryPackageLifecycleErrorCode =
  | typeof TENANT_RECOVERY_INVALID_PACKAGE_ID
  | typeof TENANT_RECOVERY_INVALID_CREATED_BY_ID
  | typeof TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS
  | typeof TENANT_RECOVERY_PACKAGE_UNAVAILABLE
  | typeof TENANT_RECOVERY_PACKAGE_STATE_CHANGED
  | typeof TENANT_RECOVERY_INVALID_COMPLETION_METADATA
  | typeof TENANT_RECOVERY_PERSISTENCE_FAILED
  | typeof TENANT_RECOVERY_LOCK_TIMEOUT;

const LIFECYCLE_ERROR_MESSAGES: Readonly<Record<TenantRecoveryPackageLifecycleErrorCode, string>> = Object.freeze({
  [TENANT_RECOVERY_INVALID_PACKAGE_ID]: 'Invalid tenant recovery package identifier',
  [TENANT_RECOVERY_INVALID_CREATED_BY_ID]: 'Invalid tenant recovery creator identifier',
  [TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS]: 'Tenant recovery package already has an active package',
  [TENANT_RECOVERY_PACKAGE_UNAVAILABLE]: 'Tenant recovery package is unavailable',
  [TENANT_RECOVERY_PACKAGE_STATE_CHANGED]: 'Tenant recovery package state changed',
  [TENANT_RECOVERY_INVALID_COMPLETION_METADATA]: 'Invalid tenant recovery completion metadata',
  [TENANT_RECOVERY_PERSISTENCE_FAILED]: 'Tenant recovery package persistence failed',
  [TENANT_RECOVERY_LOCK_TIMEOUT]: 'Tenant recovery package lock could not be acquired in time',
});

export class TenantRecoveryPackageLifecycleError extends Error {
  readonly name = 'TenantRecoveryPackageLifecycleError';

  constructor(readonly code: TenantRecoveryPackageLifecycleErrorCode) {
    super(LIFECYCLE_ERROR_MESSAGES[code]);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,95}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function normalizeLifecycleUuid(value: string, code: typeof TENANT_RECOVERY_INVALID_PACKAGE_ID | typeof TENANT_RECOVERY_INVALID_CREATED_BY_ID): string {
  if (typeof value !== 'string' || value !== value.trim() || !UUID_PATTERN.test(value)) {
    throw new TenantRecoveryPackageLifecycleError(code);
  }

  return value.toLowerCase();
}

function cloneDate(value: Date | null): Date | null {
  return value === null ? null : new Date(value.getTime());
}

function toLifecycleView(entity: TenantRecoveryPackage): TenantRecoveryPackageLifecycleView {
  return Object.freeze({
    id: entity.id,
    sourceTenantId: entity.sourceTenantId,
    status: entity.status,
    trigger: entity.trigger,
    idempotencyKeyHash: entity.idempotencyKeyHash,
    startedAt: cloneDate(entity.startedAt),
    completedAt: cloneDate(entity.completedAt),
    checksumSha256: entity.checksumSha256,
    databaseRowCount: entity.databaseRowCount,
    storageObjectCount: entity.storageObjectCount,
    sizeBytes: entity.sizeBytes,
    errorCode: entity.errorCode,
    sanitizedError: entity.sanitizedError,
    createdAt: new Date(entity.createdAt.getTime()),
    updatedAt: new Date(entity.updatedAt.getTime()),
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isActivePackageUniqueViolation(error: unknown): boolean {
  if (!isObject(error)) return false;

  return error.code === '23505' && error.constraint === 'ux_trp_one_active_per_tenant';
}

function sanitizeFailure(error: unknown): { errorCode: string; sanitizedError: string } {
  const errorCode = isObject(error) && typeof error.code === 'string' && SAFE_ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : TENANT_RECOVERY_OPERATION_FAILED;

  return {
    errorCode,
    sanitizedError: 'Tenant recovery package operation failed',
  };
}

export class TenantRecoveryPackageLifecycleService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async createPendingPackage(input: TenantRecoveryCreatePendingPackageInput): Promise<TenantRecoveryPackageLifecycleView> {
    const sourceTenantId = normalizeTenantRecoverySourceTenantId(input.sourceTenantId);
    const idempotencyKey = normalizeTenantRecoveryIdempotencyKey(input.idempotencyKey);
    const idempotencyKeyHash = buildTenantRecoveryIdempotencyHash(sourceTenantId, idempotencyKey);
    const createdById = input.createdById === undefined || input.createdById === null
      ? null
      : normalizeLifecycleUuid(input.createdById, TENANT_RECOVERY_INVALID_CREATED_BY_ID);
    const tenantSnapshot = input.tenantSnapshot === undefined || input.tenantSnapshot === null
      ? null
      : Object.freeze({ ...input.tenantSnapshot });

    return this.runInTenantTransaction(
      sourceTenantId,
      async (repository) => {
        const existing = await repository.findByIdempotencyHashForTenant(sourceTenantId, idempotencyKeyHash);
        if (existing !== null) {
          if (
            existing.sourceTenantId !== sourceTenantId ||
            existing.idempotencyKeyHash !== idempotencyKeyHash ||
            existing.trigger !== TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL
          ) {
            throw new TenantRecoveryPackagePersistenceInvariantError(TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD);
          }

          return toLifecycleView(existing);
        }

        if (await repository.findActiveForTenant(sourceTenantId)) {
          throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS);
        }

        const created = await repository.createPending({
          sourceTenantId,
          idempotencyKeyHash,
          createdById,
          tenantSnapshot,
          schemaVersion: input.schemaVersion ?? null,
          applicationVersion: input.applicationVersion ?? null,
          migrationVersion: input.migrationVersion ?? null,
        } satisfies TenantRecoveryCreatePendingRecord);

        return toLifecycleView(created);
      },
      (error) => isActivePackageUniqueViolation(error)
        ? new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_ACTIVE_PACKAGE_EXISTS)
        : undefined,
    );
  }

  async claimPackage(input: TenantRecoveryClaimPackageInput): Promise<TenantRecoveryPackageLifecycleView> {
    const sourceTenantId = normalizeTenantRecoverySourceTenantId(input.sourceTenantId);
    const packageId = normalizeLifecycleUuid(input.packageId, TENANT_RECOVERY_INVALID_PACKAGE_ID);

    return this.runInTenantTransaction(sourceTenantId, async (repository) => {
      const entity = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (entity === null) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_UNAVAILABLE);
      }

      assertTenantRecoveryPackageTransition(entity.status, TenantRecoveryPackageStatus.RUNNING);
      const startedAt = this.now();
      const claimed = await repository.claimPending({ sourceTenantId, packageId, startedAt });
      if (!claimed) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      const updated = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (updated === null || updated.status !== TenantRecoveryPackageStatus.RUNNING) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      return toLifecycleView(updated);
    });
  }

  async markCompleted(input: TenantRecoveryCompletePackageInput): Promise<TenantRecoveryPackageLifecycleView> {
    const sourceTenantId = normalizeTenantRecoverySourceTenantId(input.sourceTenantId);
    const packageId = normalizeLifecycleUuid(input.packageId, TENANT_RECOVERY_INVALID_PACKAGE_ID);
    this.validateCompletionMetadata(input);

    return this.runInTenantTransaction(sourceTenantId, async (repository) => {
      const entity = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (entity === null) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_UNAVAILABLE);
      }

      assertTenantRecoveryPackageTransition(entity.status, TenantRecoveryPackageStatus.COMPLETED);
      const completedAt = this.now();
      const completed = await repository.markCompleted({ ...input, sourceTenantId, packageId, completedAt });
      if (!completed) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      const updated = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (updated === null || updated.status !== TenantRecoveryPackageStatus.COMPLETED) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      return toLifecycleView(updated);
    });
  }

  async markFailed(input: TenantRecoveryFailPackageInput): Promise<TenantRecoveryPackageLifecycleView> {
    const sourceTenantId = normalizeTenantRecoverySourceTenantId(input.sourceTenantId);
    const packageId = normalizeLifecycleUuid(input.packageId, TENANT_RECOVERY_INVALID_PACKAGE_ID);
    const failure = sanitizeFailure(input.error);

    return this.runInTenantTransaction(sourceTenantId, async (repository) => {
      const entity = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (entity === null) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_UNAVAILABLE);
      }

      assertTenantRecoveryPackageTransition(entity.status, TenantRecoveryPackageStatus.FAILED);
      const completedAt = this.now();
      const failed = await repository.markFailed({ ...input, sourceTenantId, packageId, completedAt, ...failure });
      if (!failed) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      const updated = await repository.findByIdForTenant(sourceTenantId, packageId);
      if (updated === null || updated.status !== TenantRecoveryPackageStatus.FAILED) {
        throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PACKAGE_STATE_CHANGED);
      }

      return toLifecycleView(updated);
    });
  }

  private validateCompletionMetadata(input: TenantRecoveryCompletePackageInput): void {
    const validChecksum = typeof input.checksumSha256 === 'string' && SHA256_PATTERN.test(input.checksumSha256);
    const validManifest = this.isSafeTextField(input.manifestObjectKey);
    const validPrefix = this.isSafeTextField(input.packageObjectPrefix);
    const validCounters = [input.databaseRowCount, input.storageObjectCount, input.sizeBytes].every(
      (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
    );
    const validStatuses =
      input.databaseStatus === TenantRecoveryComponentStatus.COMPLETED &&
      input.packageArtifactStorageStatus === TenantRecoveryComponentStatus.COMPLETED &&
      (input.tenantBusinessFilesStatus === TenantRecoveryComponentStatus.COMPLETED ||
        input.tenantBusinessFilesStatus === TenantRecoveryComponentStatus.NOT_APPLICABLE);

    if (!validChecksum || !validManifest || !validPrefix || !validCounters || !validStatuses) {
      throw new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_INVALID_COMPLETION_METADATA);
    }
  }

  private isSafeTextField(value: string): boolean {
    return typeof value === 'string' && value.length > 0 && !/[\u0000\r\n]/.test(value);
  }

  private async runInTenantTransaction<T>(
    sourceTenantId: string,
    operation: (repository: TenantRecoveryPackageRepository) => Promise<T>,
    mapInfrastructureError?: (error: unknown) => Error | undefined,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    let transactionStarted = false;
    let released = false;

    try {
      await queryRunner.connect();
      await queryRunner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await acquireTenantRecoveryAdvisoryLock(queryRunner, sourceTenantId);
      const repository = new TenantRecoveryPackageRepository(
        queryRunner.manager.getRepository(TenantRecoveryPackage),
      );
      const result = await operation(repository);
      await queryRunner.commitTransaction();
      released = true;
      await queryRunner.release();
      return result;
    } catch (error) {
      if (transactionStarted && queryRunner.isTransactionActive) {
        try {
          await queryRunner.rollbackTransaction();
        } catch {
          // Preserve the primary failure and keep cleanup details out of the contract.
        }
      }

      if (!released) {
        released = true;
        try {
          await queryRunner.release();
        } catch {
          // Preserve the primary failure.
        }
      }

      if (this.isKnownError(error)) {
        throw error;
      }

      throw mapInfrastructureError?.(error) ?? new TenantRecoveryPackageLifecycleError(TENANT_RECOVERY_PERSISTENCE_FAILED);
    }
  }

  private isKnownError(error: unknown): error is Error {
    return (
      error instanceof TenantRecoveryPackageLifecycleError ||
      error instanceof TenantRecoveryIdempotencyValidationError ||
      error instanceof TenantRecoveryInvalidStatusTransitionError ||
      error instanceof TenantRecoveryPackagePersistenceInvariantError ||
      error instanceof TenantRecoveryAdvisoryLockError
    );
  }
}
