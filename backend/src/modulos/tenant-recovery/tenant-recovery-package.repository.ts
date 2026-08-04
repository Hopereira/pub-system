import { In } from 'typeorm';
import type { Repository, UpdateResult } from 'typeorm';

import { TenantRecoveryPackage } from './entities/tenant-recovery-package.entity';
import {
  TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES,
} from './tenant-recovery-state-machine';
import {
  TenantRecoveryComponentStatus,
  TenantRecoveryPackageStatus,
  TenantRecoveryPackageTrigger,
} from './enums/tenant-recovery-package.enum';

export type TenantRecoveryCreatePendingRecord = Readonly<{
  sourceTenantId: string;
  idempotencyKeyHash: string;
  createdById: string | null;
  tenantSnapshot: Readonly<Record<string, unknown>> | null;
  schemaVersion: string | null;
  applicationVersion: string | null;
  migrationVersion: string | null;
}>;

export type TenantRecoveryClaimPendingRecord = Readonly<{
  sourceTenantId: string;
  packageId: string;
  startedAt: Date;
}>;

export type TenantRecoveryCompleteRunningRecord = Readonly<{
  sourceTenantId: string;
  packageId: string;
  completedAt: Date;
  checksumSha256: string | null;
  manifestObjectKey: string | null;
  packageObjectPrefix: string | null;
  databaseRowCount: number;
  storageObjectCount: number;
  sizeBytes: number;
  databaseStatus: TenantRecoveryComponentStatus;
  packageArtifactStorageStatus: TenantRecoveryComponentStatus;
  tenantBusinessFilesStatus: TenantRecoveryComponentStatus;
}>;

export type TenantRecoveryFailRunningRecord = Readonly<{
  sourceTenantId: string;
  packageId: string;
  completedAt: Date;
  errorCode: string;
  sanitizedError: string;
}>;

export const TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD =
  'TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD' as const;
export const TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES =
  'TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES' as const;

export class TenantRecoveryPackagePersistenceInvariantError extends Error {
  readonly name = 'TenantRecoveryPackagePersistenceInvariantError';

  constructor(
    readonly code:
      | typeof TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD
      | typeof TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES,
  ) {
    super('Tenant recovery package persistence invariant was violated');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function affectedExactlyOne(result: UpdateResult): boolean {
  return result.affected === 1;
}

export class TenantRecoveryPackageRepository {
  constructor(private readonly repository: Repository<TenantRecoveryPackage>) {}

  async findByIdForTenant(sourceTenantId: string, packageId: string): Promise<TenantRecoveryPackage | null> {
    return this.repository.findOne({ where: { id: packageId, sourceTenantId } });
  }

  async findByIdempotencyHashForTenant(
    sourceTenantId: string,
    idempotencyKeyHash: string,
  ): Promise<TenantRecoveryPackage | null> {
    const packages = await this.repository.find({
      where: { sourceTenantId, idempotencyKeyHash },
      order: { createdAt: 'DESC' },
      take: 2,
    });

    if (packages.length > 1) {
      throw new TenantRecoveryPackagePersistenceInvariantError(TENANT_RECOVERY_DUPLICATE_IDEMPOTENCY_RECORD);
    }

    return packages[0] ?? null;
  }

  async findActiveForTenant(sourceTenantId: string): Promise<TenantRecoveryPackage | null> {
    const packages = await this.repository.find({
      where: { sourceTenantId, status: In(TENANT_RECOVERY_ACTIVE_PACKAGE_STATUSES) },
      order: { createdAt: 'DESC' },
      take: 2,
    });

    if (packages.length > 1) {
      throw new TenantRecoveryPackagePersistenceInvariantError(TENANT_RECOVERY_MULTIPLE_ACTIVE_PACKAGES);
    }

    return packages[0] ?? null;
  }

  async hasActivePackageForTenant(sourceTenantId: string): Promise<boolean> {
    return (await this.findActiveForTenant(sourceTenantId)) !== null;
  }

  async createPending(input: TenantRecoveryCreatePendingRecord): Promise<TenantRecoveryPackage> {
    const packageEntity = this.repository.create({
      sourceTenantId: input.sourceTenantId,
      tenantRelationId: input.sourceTenantId,
      tenantSnapshot: input.tenantSnapshot === null ? null : { ...input.tenantSnapshot },
      status: TenantRecoveryPackageStatus.PENDING,
      trigger: TenantRecoveryPackageTrigger.SUPER_ADMIN_MANUAL,
      schemaVersion: input.schemaVersion,
      applicationVersion: input.applicationVersion,
      migrationVersion: input.migrationVersion,
      idempotencyKeyHash: input.idempotencyKeyHash,
      createdById: input.createdById,
    });

    return this.repository.save(packageEntity);
  }

  async claimPending(input: TenantRecoveryClaimPendingRecord): Promise<boolean> {
    const result = await this.repository.update(
      {
        id: input.packageId,
        sourceTenantId: input.sourceTenantId,
        status: TenantRecoveryPackageStatus.PENDING,
      },
      {
        status: TenantRecoveryPackageStatus.RUNNING,
        startedAt: input.startedAt,
        completedAt: null,
        errorCode: null,
        sanitizedError: null,
      },
    );

    return affectedExactlyOne(result);
  }

  async markCompleted(input: TenantRecoveryCompleteRunningRecord): Promise<boolean> {
    const result = await this.repository.update(
      {
        id: input.packageId,
        sourceTenantId: input.sourceTenantId,
        status: TenantRecoveryPackageStatus.RUNNING,
      },
      {
        status: TenantRecoveryPackageStatus.COMPLETED,
        completedAt: input.completedAt,
        checksumSha256: input.checksumSha256,
        manifestObjectKey: input.manifestObjectKey,
        packageObjectPrefix: input.packageObjectPrefix,
        databaseRowCount: input.databaseRowCount,
        storageObjectCount: input.storageObjectCount,
        sizeBytes: input.sizeBytes,
        databaseStatus: input.databaseStatus,
        packageArtifactStorageStatus: input.packageArtifactStorageStatus,
        tenantBusinessFilesStatus: input.tenantBusinessFilesStatus,
        errorCode: null,
        sanitizedError: null,
      },
    );

    return affectedExactlyOne(result);
  }

  async markFailed(input: TenantRecoveryFailRunningRecord): Promise<boolean> {
    const result = await this.repository.update(
      {
        id: input.packageId,
        sourceTenantId: input.sourceTenantId,
        status: TenantRecoveryPackageStatus.RUNNING,
      },
      {
        status: TenantRecoveryPackageStatus.FAILED,
        completedAt: input.completedAt,
        errorCode: input.errorCode,
        sanitizedError: input.sanitizedError,
      },
    );

    return affectedExactlyOne(result);
  }
}
