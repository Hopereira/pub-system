import { createHash, randomUUID } from 'crypto';
import { createWriteStream, promises as fs } from 'fs';
import { dirname } from 'path';
import { pipeline } from 'stream/promises';
import { Readable, Transform } from 'stream';
import { createGzip } from 'zlib';
import { DataSource, QueryRunner } from 'typeorm';
import { RecoveryPackageHandle, RecoveryWorkspace, TenantRecoveryArtifactStore } from './tenant-recovery-artifact-store';
import { getTenantRecoveryColumnPolicies, TENANT_RECOVERY_ENTITY_REGISTRY, TenantRecoveryRegistryEntry } from './tenant-recovery-entity.registry';
import { TenantRecoveryManifest, TenantRecoveryManifestEntityDescriptor, TENANT_RECOVERY_MANIFEST_FORMAT_VERSION, TENANT_RECOVERY_REDACTION_POLICY_VERSION, TENANT_RECOVERY_REGISTRY_VERSION } from './tenant-recovery-manifest.contract';
import { redactRecoveryRecord, Sha256Passthrough, stableStringify } from './tenant-recovery-serialization';

export const TENANT_RECOVERY_CAPTURE_BATCH_MIN = 1;
export const TENANT_RECOVERY_CAPTURE_BATCH_DEFAULT = 250;
export const TENANT_RECOVERY_CAPTURE_BATCH_MAX = 1000;
export const TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE = 'TENANT_RECOVERY_CAPTURE_TIMEOUT';

export class TenantRecoveryCaptureTimeoutError extends Error {
  readonly code = TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE;
  constructor(cause?: unknown) {
    super('Tenant recovery capture timed out.');
    Object.defineProperty(this, 'name', { value: 'TenantRecoveryCaptureTimeoutError', enumerable: false });
    Object.defineProperty(this, 'cause', { value: cause, enumerable: false });
  }
}

export interface TenantRecoveryCaptureOptions {
  sourceTenantId: string;
  packageId?: string;
  batchSize?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  schemaVersion?: string | null;
  applicationVersion?: string | null;
  migrationVersion?: string | null;
  observer?: TenantRecoveryCaptureExecutionObserver;
}
export interface TenantRecoveryCaptureExecutionObserver {
  onTransactionStarted?(queryRunner: QueryRunner): Promise<void> | void;
  onEntityStarted?(entityName: string): Promise<void> | void;
  onBatchCompleted?(entityName: string, count: number): Promise<void> | void;
  onArtifactWritten?(path: string): Promise<void> | void;
  onPipelineChunk?(path: string, chunkCount: number): Promise<void> | void;
  beforeManifestWrite?(): Promise<void> | void;
}
export interface TenantRecoveryCaptureResult {
  packageId: string;
  manifestChecksumSha256: string;
  manifest: TenantRecoveryManifest & { artifactMaterializedLocally: true };
  handle: RecoveryPackageHandle;
}

const quoteIdentifier = (identifier: string): string => `"${identifier.replace(/"/g, '""')}"`;
const rawColumnAlias = (propertyName: string): string => `recovery_${propertyName.replace(/[^a-zA-Z0-9_]/g, '_')}`;
const buildRecordFromRaw = (raw: Record<string, unknown>, columns: Array<{ propertyName: string; alias: string }>): Record<string, unknown> => Object.fromEntries(columns.map((column) => [column.propertyName, raw[column.alias]]));
const validateBatchSize = (value: number | undefined): number => {
  const result = value ?? TENANT_RECOVERY_CAPTURE_BATCH_DEFAULT;
  if (!Number.isInteger(result) || result < TENANT_RECOVERY_CAPTURE_BATCH_MIN || result > TENANT_RECOVERY_CAPTURE_BATCH_MAX) throw new Error('Invalid tenant recovery capture batch size');
  return result;
};
const validateTimeout = (value: number | undefined): number => {
  const result = value ?? 60_000;
  if (!Number.isInteger(result) || result < 250 || result > 300_000) throw new Error('Invalid tenant recovery capture timeout');
  return result;
};
const throwIfAborted = (signal?: AbortSignal): void => { if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Tenant recovery capture aborted'); };

export class TenantRecoveryCaptureService {
  constructor(private readonly dataSource: DataSource, private readonly artifactStore: TenantRecoveryArtifactStore) {}

  async capture(options: TenantRecoveryCaptureOptions): Promise<TenantRecoveryCaptureResult> {
    const packageId = options.packageId ?? randomUUID(); const batchSize = validateBatchSize(options.batchSize); const timeoutMs = validateTimeout(options.timeoutMs);
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(new Error('Tenant recovery capture timed out')), timeoutMs);
    const onAbort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onAbort, { once: true });
    let workspace: RecoveryWorkspace | undefined; let primaryError: unknown; const queryRunner = this.dataSource.createQueryRunner();
    try {
      throwIfAborted(controller.signal); workspace = await this.artifactStore.createWorkspace(packageId);
      await queryRunner.connect(); await queryRunner.startTransaction('REPEATABLE READ');
      // PostgreSQL requires this to be the first command after BEGIN.
      await queryRunner.query('SET TRANSACTION READ ONLY');
      await queryRunner.query(`SELECT set_config('statement_timeout', $1, true)`, [`${timeoutMs}ms`]);
      await options.observer?.onTransactionStarted?.(queryRunner);
      const descriptors: TenantRecoveryManifestEntityDescriptor[] = [];
      for (const entry of TENANT_RECOVERY_ENTITY_REGISTRY.filter((item) => item.includePolicy !== 'EXCLUDE').sort((a, b) => a.futureCaptureOrder - b.futureCaptureOrder)) {
        throwIfAborted(controller.signal);
        descriptors.push(await this.captureEntity(queryRunner, workspace, entry, options.sourceTenantId, batchSize, controller.signal, options.observer));
      }
      await queryRunner.commitTransaction();
      const checksums = descriptors.map((item) => `${item.checksumSha256}  ${item.path}`).sort().join('\n') + '\n';
      await this.writeText(workspace, 'checksums.sha256', checksums, controller.signal);
      throwIfAborted(controller.signal);
      const manifest: TenantRecoveryManifest & { artifactMaterializedLocally: true } = {
        formatVersion: TENANT_RECOVERY_MANIFEST_FORMAT_VERSION, packageId, sourceTenantId: options.sourceTenantId, createdAt: new Date().toISOString(), registryVersion: TENANT_RECOVERY_REGISTRY_VERSION, redactionPolicyVersion: TENANT_RECOVERY_REDACTION_POLICY_VERSION,
        schemaVersion: options.schemaVersion ?? null, applicationVersion: options.applicationVersion ?? null, migrationVersion: options.migrationVersion ?? null,
        packageArtifactStorage: { stored: false }, tenantBusinessFiles: { included: false }, capabilities: { productionRestore: false, isolatedRestoreTest: false }, checksums: { algorithm: 'sha256' }, artifactMaterializedLocally: true,
        dataClassifications: [...new Set(descriptors.flatMap((item) => item.dataClassification))].sort(), exclusions: [], entities: descriptors,
      };
      await options.observer?.beforeManifestWrite?.();
      const manifestText = `${stableStringify(manifest)}\n`; await this.writeText(workspace, 'manifest.json', manifestText, controller.signal); await options.observer?.onArtifactWritten?.('manifest.json');
      const manifestChecksumSha256 = createHash('sha256').update(manifestText, 'utf8').digest('hex');
      return { packageId, manifestChecksumSha256, manifest, handle: workspace };
    } catch (error) {
      const isPostgresTimeout = (error as { code?: unknown })?.code === '57014';
      primaryError = isPostgresTimeout ? new TenantRecoveryCaptureTimeoutError(error) : error;
      if (queryRunner.isTransactionActive) { try { await queryRunner.rollbackTransaction(); } catch { /* primary capture error remains authoritative */ } }
      try { await workspace?.dispose(); } catch { /* cleanup is best effort after primary failure */ }
      throw primaryError;
    } finally {
      clearTimeout(timeout); options.signal?.removeEventListener('abort', onAbort);
      if (!queryRunner.isReleased) {
        try { await queryRunner.release(); } catch {
          if (!primaryError) {
            try { await workspace?.dispose(); } catch { /* Preserve the sanitized release failure. */ }
            throw new Error('Tenant recovery query runner cleanup failed');
          }
        }
      }
    }
  }

  private async captureEntity(queryRunner: QueryRunner, workspace: RecoveryWorkspace, entry: TenantRecoveryRegistryEntry, sourceTenantId: string, batchSize: number, signal: AbortSignal, observer?: TenantRecoveryCaptureExecutionObserver): Promise<TenantRecoveryManifestEntityDescriptor> {
    const metadata = queryRunner.connection.getMetadata(entry.entityClass);
    if (metadata.primaryColumns.length !== 1) throw new Error(`Tenant recovery requires one stable primary key: ${entry.entityName}`);
    if (entry.scopeStrategy !== 'ROOT_ID' && entry.scopeStrategy !== 'TENANT_COLUMN') throw new Error(`Tenant recovery scope strategy is not implemented: ${entry.entityName}`);
    const primary = metadata.primaryColumns[0]; const policies = entry.columnPolicies ?? getTenantRecoveryColumnPolicies(entry.entityName); await observer?.onEntityStarted?.(entry.entityName);
    if (!policies.length) throw new Error(`Missing column policy for ${entry.entityName}`);
    const policyByProperty = new Map(policies.map((policy) => [policy.propertyName, policy]));
    const persistedByProperty = new Map(metadata.columns.map((column) => [column.propertyName, column]));
    for (const column of metadata.columns) if (!policyByProperty.has(column.propertyName)) throw new Error(`Unclassified persisted recovery column: ${entry.entityName}.${column.propertyName}`);
    for (const policy of policies) if (!persistedByProperty.has(policy.propertyName)) throw new Error(`Recovery column policy does not match a persisted column: ${entry.entityName}.${policy.propertyName}`);
    const projectedColumns = metadata.columns
      .filter((column) => policyByProperty.get(column.propertyName)?.policy !== 'EXCLUDE')
      .map((column) => ({ propertyName: column.propertyName, databaseName: column.databaseName, alias: rawColumnAlias(column.propertyName) }));
    const path = `database/${entry.tableName}.jsonl.gz`; const temporaryPath = workspace.createTempPath(path);
    await fs.mkdir(dirname(temporaryPath), { recursive: true });
    let count = 0; let cursor: unknown = undefined;
    const rows = async function* (): AsyncGenerator<Record<string, unknown>> {
      while (true) {
        throwIfAborted(signal);
        const alias = 'recovery'; const query = queryRunner.manager.createQueryBuilder(entry.entityClass, alias);
        const key = `${alias}.${quoteIdentifier(primary.databaseName)}`;
        if (entry.scopeStrategy === 'ROOT_ID') query.where(`${key} = :tenantId`, { tenantId: sourceTenantId });
        else {
          const tenantColumn = metadata.findColumnWithPropertyName(entry.tenantColumn!);
          if (!tenantColumn) throw new Error(`Missing tenant scope column: ${entry.entityName}`);
          query.where(`${alias}.${quoteIdentifier(tenantColumn.databaseName)} = :tenantId`, { tenantId: sourceTenantId });
        }
        if (cursor !== undefined) query.andWhere(`${key} > :afterId`, { afterId: cursor });
        query.select([]);
        for (const column of projectedColumns) query.addSelect(`${alias}.${quoteIdentifier(column.databaseName)}`, column.alias);
        const page = await query.orderBy(key, 'ASC').take(batchSize).getRawMany<Record<string, unknown>>();
        if (!page.length) return;
        for (const raw of page) {
          throwIfAborted(signal);
          const projected = buildRecordFromRaw(raw, projectedColumns);
          const record = redactRecoveryRecord(projected, policies);
          yield record; count += 1; cursor = projected[primary.propertyName];
        }
        await observer?.onBatchCompleted?.(entry.entityName, count);
      }
    };
    let pipelineChunks = 0;
    const jsonl = new Transform({ transform(chunk: Record<string, unknown>, _encoding, callback) { Promise.resolve().then(async () => { pipelineChunks += 1; await observer?.onPipelineChunk?.(path, pipelineChunks); return Buffer.from(`${stableStringify(chunk)}\n`, 'utf8'); }).then((value) => callback(null, value), (error) => callback(error as Error)); }, objectMode: true });
    const hash = new Sha256Passthrough();
    await pipeline(Readable.from(rows(), { objectMode: true }), jsonl, createGzip({ mtime: 0 } as never), hash, createWriteStream(temporaryPath, { flags: 'wx' }), { signal });
    await workspace.finalize(path, temporaryPath); await observer?.onArtifactWritten?.(path);
    const stat = await fs.stat(workspace.filePath(path));
    return { entityName: entry.entityName, tableName: entry.tableName, classification: entry.classification, path, count, sizeBytes: stat.size, checksumSha256: hash.digest(), futureCaptureOrder: entry.futureCaptureOrder, excludedFields: entry.excludedFields, scopeStrategy: entry.scopeStrategy, dependencies: entry.dependencies, dataClassification: entry.dataClassification, columnPolicies: policies.map((policy) => ({ propertyName: policy.propertyName, policy: policy.policy, dataClassification: policy.dataClassification })) };
  }
  private async writeText(workspace: RecoveryWorkspace, path: string, value: string, signal: AbortSignal): Promise<void> { throwIfAborted(signal); const temporary = workspace.createTempPath(path); await fs.mkdir(dirname(temporary), { recursive: true }); await fs.writeFile(temporary, value, 'utf8'); throwIfAborted(signal); await workspace.finalize(path, temporary); }
}
