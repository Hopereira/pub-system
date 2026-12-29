import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'node:crypto';
import type { DataSource, QueryRunner } from 'typeorm';
import type { RecoveryPackageHandle } from './tenant-recovery-artifact-store';
import { TenantRecoveryPackageStatus } from './enums/tenant-recovery-package.enum';
import { TenantRecoveryIntegrityVerifier } from './tenant-recovery-integrity-verifier';
import { TENANT_RECOVERY_REGISTRY_VERSION } from './tenant-recovery-manifest.contract';
import { planTenantRecoveryRotation } from './tenant-recovery-retention-policy';
import {
  TENANT_RECOVERY_POINT_OBJECT_STORAGE,
  TenantRecoveryPointObjectStorage,
} from './tenant-recovery-point-storage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TenantRecoveryPointReceipt = Readonly<{
  id: string;
  tenantId: string;
  operationId: string;
  objectPrefix: string;
  manifestSha256: string;
  metadataSha256: string;
  schemaVersion: string;
  registryVersion: string;
  objectCount: number;
  sizeBytes: number;
  immutableEntityNames: readonly string[];
}>;

export type OpenTenantRecoveryPoint = Readonly<{
  receipt: TenantRecoveryPointReceipt;
  handle: RecoveryPackageHandle;
}>;

export type CreateTenantRecoveryPointInput = Readonly<{
  tenantId: string;
  operationId: string;
  handle: RecoveryPackageHandle;
  expectedManifestSha256: string;
  expectedSchemaVersion: string;
}>;

export type TenantRecoveryRetentionResult = Readonly<{ quotaExceeded: boolean; cleanupFailed: boolean; rotatedPointIds: readonly string[] }>;

export class TenantRecoveryPointError extends Error {
  constructor(readonly code:
    | 'INVALID_TENANT_OR_OPERATION'
    | 'PACKAGE_INTEGRITY_FAILED'
    | 'PACKAGE_TENANT_MISMATCH'
    | 'SCHEMA_VERSION_MISMATCH'
    | 'REGISTRY_VERSION_MISMATCH'
    | 'STORAGE_PROTECTION_UNAVAILABLE'
    | 'POINT_ALREADY_EXISTS'
    | 'POINT_PERSISTENCE_FAILED'
    | 'POINT_STORAGE_FAILED'
    | 'POINT_CLEANUP_FAILED'
    | 'RETENTION_POLICY_INVALID'
    | 'POINT_RETENTION_FAILED'
    | 'POINT_NOT_FOUND'
    | 'POINT_NOT_READY'
    | 'POINT_INTEGRITY_FAILED') {
    super('Tenant recovery point operation failed');
    this.name = 'TenantRecoveryPointError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizeUuid(value: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new TenantRecoveryPointError('INVALID_TENANT_OR_OPERATION');
  }
  return value.toLowerCase();
}

function parseRecoveryPointDate(value: unknown): Date {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value === 'string' || typeof value === 'number') return new Date(value);
  return new Date(Number.NaN);
}

function returnedRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  const rows = value.length === 2 && Array.isArray(value[0]) ? value[0] : value;
  return rows as Array<Record<string, unknown>>;
}

@Injectable()
export class TenantRecoveryPointService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(TENANT_RECOVERY_POINT_OBJECT_STORAGE) private readonly storage: TenantRecoveryPointObjectStorage,
    private readonly integrityVerifier: TenantRecoveryIntegrityVerifier,
  ) {}

  private queryForTenant(
    tenantId: string,
    query: string,
    parameters: unknown[] = [],
  ): Promise<unknown> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      return manager.query(query, parameters);
    });
  }

  /**
   * Derives the restore compatibility token from the live TypeORM migration
   * history. Caller-supplied labels cannot establish the database schema.
   * Missing, partial, duplicate, unknown, or out-of-order history fails closed.
   */
  async getCurrentSchemaVersion(queryRunner?: QueryRunner): Promise<string> {
    const configured = this.dataSource.migrations
      .map((migration, originalOrder) => {
        const name = migration.name || migration.constructor.name;
        const timestampText = name.match(/(\d{13})$/)?.[1];
        const timestamp = Number(timestampText);
        if (!timestampText || !Number.isSafeInteger(timestamp)) {
          throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
        }
        return { name, timestamp, originalOrder };
      })
      .sort((left, right) => left.timestamp - right.timestamp || left.originalOrder - right.originalOrder);
    if (configured.length === 0) throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');

    let rows: Array<Record<string, unknown>>;
    try {
      rows = returnedRows(await (queryRunner ?? this.dataSource).query(
        'SELECT id, timestamp, name FROM public."migrations" ORDER BY id',
      ));
    } catch {
      throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    }
    if (rows.length !== configured.length) throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');

    const ids = new Set<number>();
    const applied = rows.map((row, index) => {
      const id = Number(row.id);
      const timestamp = Number(row.timestamp);
      const name = row.name;
      const expected = configured[index];
      if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)
        || !Number.isSafeInteger(timestamp) || typeof name !== 'string'
        || name !== expected.name || timestamp !== expected.timestamp) {
        throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
      }
      ids.add(id);
      return `${timestamp}:${name}`;
    });

    const fingerprint = sha256(Buffer.from(
      `registry:${TENANT_RECOVERY_REGISTRY_VERSION}\n${applied.join('\n')}`,
      'utf8',
    ));
    return `typeorm:${TENANT_RECOVERY_REGISTRY_VERSION}:${fingerprint}`;
  }

  /** Re-check a committed point from durable metadata and objects after process restart. */
  async verifyReadyPoint(tenantIdInput: string, pointIdInput: string, expectedSchemaVersion: string): Promise<TenantRecoveryPointReceipt> {
    const tenantId = normalizeUuid(tenantIdInput);
    const pointId = normalizeUuid(pointIdInput);
    if (!expectedSchemaVersion) throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    const currentSchemaVersion = await this.getCurrentSchemaVersion();
    if (expectedSchemaVersion !== currentSchemaVersion) throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    try {
      await this.storage.prepare();
    } catch {
      throw new TenantRecoveryPointError('STORAGE_PROTECTION_UNAVAILABLE');
    }

    const rows = returnedRows(await this.queryForTenant(tenantId,
      `SELECT id::text, tenant_id::text, operation_id::text, state, object_prefix, manifest_sha256,
              metadata_sha256, schema_version, registry_version, object_count, size_bytes
         FROM tenant_recovery_points WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [pointId, tenantId],
    ));
    if (rows.length !== 1) throw new TenantRecoveryPointError('POINT_NOT_FOUND');
    const row = rows[0];
    if (row.state !== 'READY') throw new TenantRecoveryPointError('POINT_NOT_READY');
    if (row.schema_version !== expectedSchemaVersion) throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    if (row.registry_version !== TENANT_RECOVERY_REGISTRY_VERSION) throw new TenantRecoveryPointError('REGISTRY_VERSION_MISMATCH');

    try {
      const prefix = `tenant-recovery/tenants/${tenantId}/recovery-points/${pointId}/`;
      if (row.object_prefix !== prefix || typeof row.metadata_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.metadata_sha256)) {
        throw new Error('Invalid point metadata reference');
      }
      const metadataBytes = await this.storage.readObject(`${prefix}recovery-point.json`);
      if (sha256(metadataBytes) !== row.metadata_sha256) throw new Error('Recovery metadata checksum mismatch');
      const metadata = JSON.parse(metadataBytes.toString('utf8')) as Record<string, unknown>;
      if (metadata.id !== pointId || metadata.tenantId !== tenantId || metadata.operationId !== row.operation_id
        || metadata.schemaVersion !== row.schema_version || metadata.registryVersion !== row.registry_version
        || metadata.manifestSha256 !== row.manifest_sha256 || !Array.isArray(metadata.artifacts)) {
        throw new Error('Recovery metadata does not match its row');
      }

      const artifacts = metadata.artifacts as Array<{ path?: unknown; sha256?: unknown; sizeBytes?: unknown }>;
      const paths = new Set<string>();
      let totalBytes = 0;
      for (const artifact of artifacts) {
        if (typeof artifact.path !== 'string' || paths.has(artifact.path)
          || !/^(?:manifest\.json|checksums\.sha256|database\/.+)$/.test(artifact.path)
          || artifact.path.split('/').some((part) => !part || part === '.' || part === '..')
          || typeof artifact.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(artifact.sha256)
          || !Number.isSafeInteger(artifact.sizeBytes) || (artifact.sizeBytes as number) < 0) {
          throw new Error('Invalid recovery artifact descriptor');
        }
        paths.add(artifact.path);
        totalBytes += artifact.sizeBytes as number;
      }

      const expectedObjectKeys = new Set([
        ...[...paths].map((path) => `${prefix}${path}`),
        `${prefix}recovery-point.json`,
      ]);
      const storedObjectKeys = await this.storage.listPrefix(prefix);
      if (storedObjectKeys.length !== expectedObjectKeys.size
        || new Set(storedObjectKeys).size !== expectedObjectKeys.size
        || storedObjectKeys.some((key) => !expectedObjectKeys.has(key))) {
        throw new Error('Recovery point object inventory mismatch');
      }

      const verification = await this.integrityVerifier.verifyHandle({
        read: (path) => this.storage.readObject(`${prefix}${path}`),
        list: async () => [...paths].sort(),
      }, String(row.manifest_sha256));
      if (!verification.valid
        || verification.manifest.sourceTenantId.toLowerCase() !== tenantId
        || verification.manifest.schemaVersion !== row.schema_version
        || verification.manifest.registryVersion !== row.registry_version
        || !paths.has('manifest.json') || !paths.has('checksums.sha256')
        || artifacts.length + 1 !== Number(row.object_count) || totalBytes + metadataBytes.length !== Number(row.size_bytes)) {
        throw new Error('Recovery point manifest or inventory mismatch');
      }
      const immutableEntityNames = Array.isArray(metadata.immutableEntityNames)
        ? metadata.immutableEntityNames.filter((name): name is string => typeof name === 'string').sort()
        : [];
      const expectedImmutableEntityNames = verification.manifest.entities
        .filter((entity) => entity.dataClassification.some((classification) =>
          ['FINANCIAL', 'ACCOUNTING', 'COMMERCIAL', 'CONTRACTUAL'].includes(classification),
        ))
        .map((entity) => entity.entityName)
        .sort();
      if (immutableEntityNames.length !== expectedImmutableEntityNames.length
        || immutableEntityNames.some((name, index) => name !== expectedImmutableEntityNames[index])) {
        throw new Error('Recovery point immutable entity inventory mismatch');
      }
      return Object.freeze({
        id: pointId,
        tenantId,
        operationId: String(row.operation_id),
        objectPrefix: prefix,
        manifestSha256: String(row.manifest_sha256).trim(),
        metadataSha256: String(row.metadata_sha256).trim(),
        schemaVersion: String(row.schema_version),
        registryVersion: String(row.registry_version),
        objectCount: Number(row.object_count),
        sizeBytes: Number(row.size_bytes),
        immutableEntityNames,
      });
    } catch (error) {
      if (error instanceof TenantRecoveryPointError) throw error;
      throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    }
  }

  /** Opens a verified point as a package handle; every later read rechecks its stored digest. */
  async openReadyPoint(
    tenantIdInput: string,
    pointIdInput: string,
    expectedSchemaVersion: string,
  ): Promise<OpenTenantRecoveryPoint> {
    const receipt = await this.verifyReadyPoint(tenantIdInput, pointIdInput, expectedSchemaVersion);
    const metadataBytes = await this.storage.readObject(`${receipt.objectPrefix}recovery-point.json`);
    if (sha256(metadataBytes) !== receipt.metadataSha256) throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');

    let metadata: { artifacts?: Array<{ path?: unknown; sha256?: unknown; sizeBytes?: unknown }> };
    try {
      metadata = JSON.parse(metadataBytes.toString('utf8')) as typeof metadata;
    } catch {
      throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    }
    if (!Array.isArray(metadata.artifacts)) throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    const artifacts = new Map<string, { sha256: string; sizeBytes: number }>();
    for (const artifact of metadata.artifacts) {
      if (typeof artifact.path !== 'string' || typeof artifact.sha256 !== 'string'
        || !/^[a-f0-9]{64}$/.test(artifact.sha256) || !Number.isSafeInteger(artifact.sizeBytes)
        || (artifact.sizeBytes as number) < 0 || artifacts.has(artifact.path)) {
        throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
      }
      artifacts.set(artifact.path, { sha256: artifact.sha256, sizeBytes: artifact.sizeBytes as number });
    }

    const manifestBytes = await this.storage.readObject(`${receipt.objectPrefix}manifest.json`);
    if (sha256(manifestBytes) !== receipt.manifestSha256) throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    let packageId: unknown;
    try {
      const manifest = JSON.parse(manifestBytes.toString('utf8')) as { packageId?: unknown; sourceTenantId?: unknown };
      if (typeof manifest.sourceTenantId !== 'string' || manifest.sourceTenantId.toLowerCase() !== receipt.tenantId) {
        throw new Error('Point tenant mismatch');
      }
      packageId = manifest.packageId;
    } catch {
      throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    }
    if (typeof packageId !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(packageId)) {
      throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    }

    const handle: RecoveryPackageHandle = Object.freeze({
      packageId,
      read: async (path: string): Promise<Buffer> => {
        const expected = artifacts.get(path);
        if (!expected) throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
        const bytes = await this.storage.readObject(`${receipt.objectPrefix}${path}`);
        if (bytes.length !== expected.sizeBytes || sha256(bytes) !== expected.sha256) {
          throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
        }
        return bytes;
      },
      list: async (): Promise<string[]> => [...artifacts.keys()].sort(),
      dispose: async (): Promise<void> => undefined,
    });
    return Object.freeze({ receipt, handle });
  }

  async createPreRestorePoint(input: CreateTenantRecoveryPointInput): Promise<TenantRecoveryPointReceipt> {
    const tenantId = normalizeUuid(input.tenantId);
    const operationId = normalizeUuid(input.operationId);
    if (!/^[a-f0-9]{64}$/.test(input.expectedManifestSha256)) {
      throw new TenantRecoveryPointError('PACKAGE_INTEGRITY_FAILED');
    }

    let declaredManifest: Record<string, unknown>;
    try {
      declaredManifest = JSON.parse((await input.handle.read('manifest.json')).toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new TenantRecoveryPointError('PACKAGE_INTEGRITY_FAILED');
    }
    if (typeof declaredManifest.sourceTenantId !== 'string' || declaredManifest.sourceTenantId.toLowerCase() !== tenantId) {
      throw new TenantRecoveryPointError('PACKAGE_TENANT_MISMATCH');
    }
    if (!input.expectedSchemaVersion || declaredManifest.schemaVersion !== input.expectedSchemaVersion) {
      throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    }
    if (declaredManifest.registryVersion !== TENANT_RECOVERY_REGISTRY_VERSION) {
      throw new TenantRecoveryPointError('REGISTRY_VERSION_MISMATCH');
    }

    const verification = await this.integrityVerifier.verifyHandle(input.handle, input.expectedManifestSha256);
    if (!verification.valid) throw new TenantRecoveryPointError('PACKAGE_INTEGRITY_FAILED');
    const manifest = verification.manifest;
    if (manifest.packageId !== input.handle.packageId || manifest.sourceTenantId.toLowerCase() !== tenantId) {
      throw new TenantRecoveryPointError('PACKAGE_TENANT_MISMATCH');
    }
    if (!input.expectedSchemaVersion || manifest.schemaVersion !== input.expectedSchemaVersion) {
      throw new TenantRecoveryPointError('SCHEMA_VERSION_MISMATCH');
    }
    if (manifest.registryVersion !== TENANT_RECOVERY_REGISTRY_VERSION) {
      throw new TenantRecoveryPointError('REGISTRY_VERSION_MISMATCH');
    }

    try {
      await this.storage.prepare();
    } catch {
      throw new TenantRecoveryPointError('STORAGE_PROTECTION_UNAVAILABLE');
    }

    const pointId = randomUUID();
    const objectPrefix = `tenant-recovery/tenants/${tenantId}/recovery-points/${pointId}/`;
    let inserted = false;
    try {
      const result = await this.queryForTenant(tenantId,
        `INSERT INTO tenant_recovery_points
           (id, tenant_id, operation_id, state, object_prefix, manifest_sha256, schema_version, registry_version,
            application_version, migration_version)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'WRITING', $4, $5, $6, $7, $8, $9)
         RETURNING id::text`,
        [pointId, tenantId, operationId, objectPrefix, verification.manifestSha256, manifest.schemaVersion,
          manifest.registryVersion, manifest.applicationVersion, manifest.migrationVersion],
      );
      inserted = returnedRows(result).length === 1;
      if (!inserted) throw new TenantRecoveryPointError('POINT_PERSISTENCE_FAILED');
    } catch (error) {
      if (error instanceof TenantRecoveryPointError) throw error;
      const detail = (error as { code?: string })?.code;
      throw new TenantRecoveryPointError(detail === '23505' ? 'POINT_ALREADY_EXISTS' : 'POINT_PERSISTENCE_FAILED');
    }

    try {
      const paths = (await input.handle.list()).sort();
      const storedArtifacts: Array<{ path: string; sha256: string; sizeBytes: number }> = [];
      let sizeBytes = 0;

      for (const path of paths) {
        const contents = await input.handle.read(path);
        const checksum = sha256(contents);
        const objectKey = `${objectPrefix}${path}`;
        await this.storage.writeObject(objectKey, contents, checksum);
        const persisted = await this.storage.readObject(objectKey);
        if (persisted.length !== contents.length || sha256(persisted) !== checksum) {
          throw new TenantRecoveryPointError('POINT_STORAGE_FAILED');
        }
        sizeBytes += contents.length;
        storedArtifacts.push({ path, sha256: checksum, sizeBytes: contents.length });
      }

      const immutableEntityNames = manifest.entities
        .filter((entity) => entity.dataClassification.some((classification) =>
          ['FINANCIAL', 'ACCOUNTING', 'COMMERCIAL', 'CONTRACTUAL'].includes(classification),
        ))
        .map((entity) => entity.entityName)
        .sort();
      const metadataBytes = Buffer.from(JSON.stringify({
        formatVersion: '1',
        id: pointId,
        tenantId,
        operationId,
        schemaVersion: manifest.schemaVersion,
        registryVersion: manifest.registryVersion,
        applicationVersion: manifest.applicationVersion,
        migrationVersion: manifest.migrationVersion,
        manifestSha256: verification.manifestSha256,
        immutableEntityNames,
        artifacts: storedArtifacts,
      }));
      const metadataSha256 = sha256(metadataBytes);
      const metadataKey = `${objectPrefix}recovery-point.json`;
      await this.storage.writeObject(metadataKey, metadataBytes, metadataSha256);
      const persistedMetadata = await this.storage.readObject(metadataKey);
      if (sha256(persistedMetadata) !== metadataSha256) {
        throw new TenantRecoveryPointError('POINT_STORAGE_FAILED');
      }

      const objectCount = storedArtifacts.length + 1;
      const updated = await this.queryForTenant(tenantId,
        `UPDATE tenant_recovery_points
            SET state = 'READY', metadata_sha256 = $4, object_count = $5, size_bytes = $6,
                completed_at = CURRENT_TIMESTAMP
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND operation_id = $3::uuid AND state = 'WRITING'
          RETURNING id::text`,
        [pointId, tenantId, operationId, metadataSha256, objectCount, sizeBytes + metadataBytes.length],
      );
      if (returnedRows(updated).length !== 1) throw new TenantRecoveryPointError('POINT_PERSISTENCE_FAILED');

      return Object.freeze({
        id: pointId,
        tenantId,
        operationId,
        objectPrefix,
        manifestSha256: verification.manifestSha256,
        metadataSha256,
        schemaVersion: manifest.schemaVersion!,
        registryVersion: manifest.registryVersion,
        objectCount,
        sizeBytes: sizeBytes + metadataBytes.length,
        immutableEntityNames,
      });
    } catch (error) {
      let cleanupFailed = false;
      try {
        await this.storage.deletePrefix(objectPrefix);
      } catch {
        cleanupFailed = true;
      }
      if (cleanupFailed) {
        try {
          await this.queryForTenant(tenantId,
            `UPDATE tenant_recovery_points SET state = 'FAILED', error_code = 'POINT_CLEANUP_FAILED'
              WHERE id = $1::uuid AND tenant_id = $2::uuid AND state = 'WRITING'`,
            [pointId, tenantId],
          );
        } catch {
          // The storage cleanup and metadata repair both failed; no point is returned as usable.
        }
        throw new TenantRecoveryPointError('POINT_CLEANUP_FAILED');
      }
      try {
        await this.queryForTenant(tenantId,
          `DELETE FROM tenant_recovery_points WHERE id = $1::uuid AND tenant_id = $2::uuid AND state = 'WRITING'`,
          [pointId, tenantId],
        );
      } catch {
        throw new TenantRecoveryPointError('POINT_PERSISTENCE_FAILED');
      }
      if (error instanceof TenantRecoveryPointError) throw error;
      throw new TenantRecoveryPointError('POINT_STORAGE_FAILED');
    }
  }

  /** Apply plan retention only after the newly published point is READY. */
  async applyPlanRetention(
    tenantIdInput: string,
    candidateIdInput: string,
    policy: Readonly<{ storageLimitGB: number | null; recoveryPointLimit: number | null; retentionDays: number | null }>,
  ): Promise<TenantRecoveryRetentionResult> {
    const tenantId = normalizeUuid(tenantIdInput);
    const candidateId = normalizeUuid(candidateIdInput);
    const maxBytes = (policy.storageLimitGB ?? 0) * 1024 * 1024 * 1024;
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0
      || !Number.isSafeInteger(policy.recoveryPointLimit) || (policy.recoveryPointLimit ?? 0) <= 0
      || !Number.isSafeInteger(policy.retentionDays) || (policy.retentionDays ?? 0) <= 0) {
      throw new TenantRecoveryPointError('RETENTION_POLICY_INVALID');
    }
    const rows = returnedRows(await this.queryForTenant(tenantId,
      `SELECT id::text, object_prefix, manifest_sha256, size_bytes, created_at
         FROM tenant_recovery_points
        WHERE tenant_id = $1::uuid AND state = 'READY'
        ORDER BY created_at DESC, id`, [tenantId])) as Array<Record<string, unknown>>;
    const candidateRow = rows.find((row) => String(row.id).toLowerCase() === candidateId);
    if (!candidateRow) throw new TenantRecoveryPointError('POINT_NOT_READY');
    const candidate = {
      id: candidateId,
      status: TenantRecoveryPackageStatus.COMPLETED,
      createdAt: parseRecoveryPointDate(candidateRow.created_at),
      sizeBytes: Number(candidateRow.size_bytes),
      checksumSha256: String(candidateRow.manifest_sha256),
    };
    const existing = rows.filter((row) => String(row.id).toLowerCase() !== candidateId).map((row) => ({
      id: String(row.id).toLowerCase(),
      status: TenantRecoveryPackageStatus.COMPLETED,
      createdAt: parseRecoveryPointDate(row.created_at),
      sizeBytes: Number(row.size_bytes),
      checksumSha256: String(row.manifest_sha256),
    }));
    const decision = planTenantRecoveryRotation(existing, candidate, {
      maxBytes,
      maxRecoveryPoints: policy.recoveryPointLimit!,
      maxAgeDays: policy.retentionDays!,
    });
    if (decision.reason === 'invalid-candidate') throw new TenantRecoveryPointError('POINT_INTEGRITY_FAILED');
    const rotatedPointIds: string[] = [];
    let cleanupFailed = false;
    for (const id of decision.rotationCandidates) {
      const row = rows.find((item) => String(item.id).toLowerCase() === id);
      if (!row || typeof row.object_prefix !== 'string') continue;
      const expired = returnedRows(await this.queryForTenant(tenantId,
        `UPDATE tenant_recovery_points SET state = 'EXPIRED', error_code = NULL
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND state = 'READY'
          RETURNING id::text`, [id, tenantId]));
      if (!expired.length) continue;
      rotatedPointIds.push(id);
      try {
        await this.storage.deletePrefix(String(row.object_prefix));
      } catch {
        cleanupFailed = true;
        await this.queryForTenant(tenantId,
          `UPDATE tenant_recovery_points SET error_code = 'RETENTION_CLEANUP_FAILED'
            WHERE id = $1::uuid AND tenant_id = $2::uuid AND state = 'EXPIRED'`, [id, tenantId]);
      }
    }
    return { quotaExceeded: decision.reason === 'quota-exceeded', cleanupFailed, rotatedPointIds };
  }
}
