import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { DataSource, In, QueryRunner } from 'typeorm';
import { AuditAction, AuditLog } from '../audit/entities/audit-log.entity';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { Cliente } from '../cliente/entities/cliente.entity';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { LocalTenantRecoveryArtifactStore } from './tenant-recovery-artifact-store';
import { TenantRecoveryCaptureService } from './tenant-recovery-capture.service';
import {
  getTenantRecoveryColumnPolicies,
  TenantRecoveryRegistryEntry,
  TENANT_RECOVERY_ENTITY_REGISTRY,
  TENANT_RECOVERY_INCLUDED_REFERENCES,
} from './tenant-recovery-entity.registry';
import { TENANT_RECOVERY_REGISTRY_VERSION } from './tenant-recovery-manifest.contract';
import { TenantRecoveryIntegrityVerifier } from './tenant-recovery-integrity-verifier';
import { TenantRecoveryMaintenanceCoordinator, TenantRecoveryMaintenanceFence, TenantRecoveryRestartInspection } from './tenant-recovery-maintenance-coordinator';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { getTenantRecoveryRestoreCoverage, TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES, TenantRecoveryRestoreCoverageEntry } from './tenant-recovery-restore-coverage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RESTORE_ARTIFACT_BYTES = 16 * 1024 * 1024;
const MAX_RESTORE_ROWS_PER_ENTITY = 10_000;
const SUPPORTED_RESTORE_ENTITIES = new Set<string>(TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES);
const RESTORABLE_REGISTRY_ENTRIES = orderedRestoreEntries(TENANT_RECOVERY_ENTITY_REGISTRY
  .filter((entry) => entry.includePolicy === 'INCLUDE' && SUPPORTED_RESTORE_ENTITIES.has(entry.entityName) && entry.entityName !== 'Tenant'));
const IMMUTABLE_CLASSIFICATIONS = new Set(['FINANCIAL', 'ACCOUNTING', 'COMMERCIAL', 'CONTRACTUAL']);
const IMMUTABLE_ENTITY_NAMES = new Set([
  'AberturaCaixa', 'MovimentacaoCaixa', 'Sangria', 'FechamentoCaixa',
  'Pedido', 'ItemPedido', 'Subscription', 'PaymentTransaction',
]);
const PRESERVED_TENANT_ACCESS_FIELDS = [
  'plano',
  'billingEnabled',
  'status',
  'onboardingStep',
  'emailStatus',
  'emailSentAt',
  'trialEndsAt',
  'suspendedAt',
  'suspensionReason',
  'deletionNoticeSentAt',
  'scheduledDeletionAt',
  'deletedAt',
  'autoSuspendEnabled',
  'autoDeleteEnabled',
  'lifecycleType',
] as const;

export type TenantRecoveryRestoreActor = Readonly<{ id: string; email: string; cargo: string }>;

export type TenantRecoveryRestoreInput = Readonly<{
  tenantId: string;
  recoveryPointId: string;
  expectedSchemaVersion: string;
  confirmation: string;
  reason: string;
  actor: TenantRecoveryRestoreActor;
  applicationVersion?: string | null;
  migrationVersion?: string | null;
}>;

export type TenantRecoveryRestoreResult = Readonly<{
  tenantId: string;
  operationId: string;
  recoveryPointId: string;
  preRestorePointId: string;
  restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS';
  restoredEntities: Readonly<Record<string, number>>;
  preservedImmutableEntities: readonly string[];
  preservedTenantFields: readonly string[];
}>;

export type TenantRecoveryRestorePreview = Readonly<{
  tenantId: string;
  recoveryPointId: string;
  schemaVersion: string;
  restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS';
  restoreSemantics: string;
  restorableEntities: Readonly<Record<string, number>>;
  preservedImmutableEntities: readonly string[];
  entityCoverage: readonly Readonly<TenantRecoveryRestoreCoverageEntry & {
    snapshotRows: number;
    currentRows: number;
    minimumUnmatchedRowsPreserved: number;
  }>[];
  confirmation: string;
}>;

export class TenantRecoveryRestoreError extends Error {
  constructor(readonly code:
    | 'INVALID_REQUEST'
    | 'SUPER_ADMIN_REQUIRED'
    | 'CONFIRMATION_MISMATCH'
    | 'PACKAGE_INVALID'
    | 'TENANT_MISMATCH'
    | 'UNSUPPORTED_RESTORE_COVERAGE'
    | 'UNSUPPORTED_REFERENCE'
    | 'TENANT_NOT_FOUND'
    | 'SCHEMA_VERSION_MISMATCH'
    | 'RESTORE_TRANSACTION_FAILED'
    | 'RESTORE_OUTCOME_UNKNOWN') {
    super('Tenant recovery restore operation failed');
    this.name = 'TenantRecoveryRestoreError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

type RestorePlan = {
  root: Record<string, unknown>;
  rowsByEntity: Map<string, Array<Record<string, unknown>>>;
  preservedImmutableEntities: string[];
  snapshotRowsByEntity: Map<string, number>;
};

function orderedRestoreEntries(entries: readonly TenantRecoveryRegistryEntry[]): TenantRecoveryRegistryEntry[] {
  const remaining = new Map(entries.map((entry) => [entry.entityName, entry]));
  const ordered: TenantRecoveryRegistryEntry[] = [];
  while (remaining.size) {
    const next = [...remaining.values()]
      .filter((entry) => entry.dependencies.every((dependency) => !remaining.has(dependency)))
      .sort((left, right) => left.futureCaptureOrder - right.futureCaptureOrder)[0];
    if (!next) throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
    ordered.push(next);
    remaining.delete(next.entityName);
  }
  return ordered;
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function parseLines(contents: Buffer): Array<Record<string, unknown>> {
  const text = gunzipSync(contents, { maxOutputLength: MAX_RESTORE_ARTIFACT_BYTES }).toString('utf8');
  return text.split('\n').filter(Boolean).map((line) => {
    const value = JSON.parse(line) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid recovery record');
    return value as Record<string, unknown>;
  });
}

function materializeRestoreRelations(
  dataSource: DataSource,
  entry: TenantRecoveryRegistryEntry,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const metadata = dataSource.getMetadata(entry.entityClass);
  const entity = { ...row };
  for (const reference of TENANT_RECOVERY_INCLUDED_REFERENCES.filter((candidate) => candidate.originEntity === entry.entityName)) {
    const value = row[reference.field];
    if (value === null || value === undefined) continue;
    const relation = metadata.relations.find((candidate) => candidate.isOwning
      && candidate.joinColumns.some((column) => column.propertyName === reference.field
        || column.databaseName === reference.field
        || column.databaseNameWithoutPrefixes === reference.field));
    if (!relation) continue;
    const targetPrimary = relation.inverseEntityMetadata.primaryColumns[0];
    if (!targetPrimary) throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
    entity[relation.propertyName] = { [targetPrimary.propertyName]: value };
    if (!metadata.columns.some((column) => column.propertyName === reference.field)) delete entity[reference.field];
  }
  return entity;
}

@Injectable()
export class TenantRecoveryRestoreExecutor {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly maintenanceCoordinator: TenantRecoveryMaintenanceCoordinator,
    private readonly pointService: TenantRecoveryPointService,
    private readonly integrityVerifier: TenantRecoveryIntegrityVerifier,
  ) {}

  /** Read-only plan inspection. Execution revalidates the package and schema. */
  async preview(tenantIdInput: string, pointIdInput: string, expectedSchemaVersion: string): Promise<TenantRecoveryRestorePreview> {
    if (!uuid(tenantIdInput) || !uuid(pointIdInput) || !expectedSchemaVersion?.trim()) {
      throw new TenantRecoveryRestoreError('INVALID_REQUEST');
    }
    const tenantId = tenantIdInput.toLowerCase();
    const pointId = pointIdInput.toLowerCase();
    let currentSchemaVersion: string;
    try {
      currentSchemaVersion = await this.pointService.getCurrentSchemaVersion();
    } catch {
      throw new TenantRecoveryRestoreError('SCHEMA_VERSION_MISMATCH');
    }
    if (expectedSchemaVersion !== currentSchemaVersion) {
      throw new TenantRecoveryRestoreError('SCHEMA_VERSION_MISMATCH');
    }
    let opened: Awaited<ReturnType<TenantRecoveryPointService['openReadyPoint']>>;
    try {
      opened = await this.pointService.openReadyPoint(tenantId, pointId, currentSchemaVersion);
    } catch {
      throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
    }
    try {
      const plan = await this.validatePackage(opened.handle, opened.receipt.manifestSha256, tenantId, true);
      const currentCounts = await this.readTenantEntityCounts(tenantId);
      const targetExists = currentCounts.tenantExists;
      if (!targetExists) throw new TenantRecoveryRestoreError('TENANT_NOT_FOUND');
      const restorableEntities: Record<string, number> = { Tenant: 1 };
      for (const entry of RESTORABLE_REGISTRY_ENTRIES) {
        restorableEntities[entry.entityName] = plan.rowsByEntity.get(entry.entityName)?.length ?? 0;
      }
      return Object.freeze({
        tenantId,
        recoveryPointId: pointId,
        schemaVersion: currentSchemaVersion,
        restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS',
        restoreSemantics: 'Snapshot IDs are inserted or updated; existing tenant rows whose IDs are absent from the snapshot are preserved. Matching IDs receive only captured, policy-approved fields.',
        restorableEntities: Object.freeze(restorableEntities),
        preservedImmutableEntities: Object.freeze([...plan.preservedImmutableEntities]),
        entityCoverage: Object.freeze(getTenantRecoveryRestoreCoverage().map((entry) => Object.freeze({
          ...entry,
          snapshotRows: plan.snapshotRowsByEntity.get(entry.entityName) ?? 0,
          currentRows: currentCounts.entityRows[entry.entityName] ?? 0,
          minimumUnmatchedRowsPreserved: Math.max(
            (currentCounts.entityRows[entry.entityName] ?? 0) - (plan.snapshotRowsByEntity.get(entry.entityName) ?? 0),
            0,
          ),
        }))),
        confirmation: `RESTORE ${tenantId} ${pointId}`,
      });
    } catch (error) {
      if (error instanceof TenantRecoveryRestoreError) throw error;
      throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
    } finally {
      try { await opened.handle.dispose(); } catch { /* Read-only preview has no mutation to compensate. */ }
    }
  }

  /** Read-only restart reconciliation. It never retries or releases a fence. */
  async reconcileRestartedRestore(tenantIdInput: string, operationIdInput: string): Promise<TenantRecoveryRestartInspection> {
    if (!uuid(tenantIdInput) || !uuid(operationIdInput)) throw new TenantRecoveryRestoreError('INVALID_REQUEST');
    try {
      return await this.maintenanceCoordinator.inspectRestartedRestore(tenantIdInput, operationIdInput);
    } catch {
      throw new TenantRecoveryRestoreError('RESTORE_OUTCOME_UNKNOWN');
    }
  }

  /**
   * Executes only when the complete package has no non-empty operational entity
   * outside the currently supported whole-tenant subset. Unsupported coverage
   * is rejected before admission, recovery-point creation, or domain writes.
   */
  async execute(input: TenantRecoveryRestoreInput): Promise<TenantRecoveryRestoreResult> {
    if (!uuid(input.tenantId) || !uuid(input.recoveryPointId) || !input.expectedSchemaVersion
      || !input.reason?.trim() || input.reason.trim().length > 500
      || !uuid(input.actor?.id) || !input.actor.email?.trim()) {
      throw new TenantRecoveryRestoreError('INVALID_REQUEST');
    }
    if (input.actor.cargo !== 'SUPER_ADMIN') throw new TenantRecoveryRestoreError('SUPER_ADMIN_REQUIRED');
    const tenantId = input.tenantId.toLowerCase();
    const pointId = input.recoveryPointId.toLowerCase();
    const confirmation = `RESTORE ${tenantId} ${pointId}`;
    if (input.confirmation !== confirmation) throw new TenantRecoveryRestoreError('CONFIRMATION_MISMATCH');

    let currentSchemaVersion: string;
    try {
      currentSchemaVersion = await this.pointService.getCurrentSchemaVersion();
    } catch {
      throw new TenantRecoveryRestoreError('SCHEMA_VERSION_MISMATCH');
    }
    if (input.expectedSchemaVersion !== currentSchemaVersion) {
      throw new TenantRecoveryRestoreError('SCHEMA_VERSION_MISMATCH');
    }

    const operationId = randomUUID();
    let restorePoint;
    try {
      restorePoint = await this.pointService.openReadyPoint(tenantId, pointId, currentSchemaVersion);
    } catch {
      throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
    }
    const plan = await this.validatePackage(restorePoint.handle, restorePoint.receipt.manifestSha256, tenantId);
    const targetExists = (await this.readTenantEntityCounts(tenantId)).tenantExists;
    if (!targetExists) throw new TenantRecoveryRestoreError('TENANT_NOT_FOUND');

    let fence: TenantRecoveryMaintenanceFence | undefined;
    let runner: QueryRunner | undefined;
    let retainMaintenance = false;
    let preRestoreHandle: Awaited<ReturnType<TenantRecoveryCaptureService['capture']>>['handle'] | undefined;
    let preRestorePointId = '';
    try {
      fence = await this.maintenanceCoordinator.acquire(tenantId, operationId);
      await this.maintenanceCoordinator.assertCurrent(fence);

      const captureService = new TenantRecoveryCaptureService(this.dataSource, new LocalTenantRecoveryArtifactStore());
      const captured = await captureService.capture({
        sourceTenantId: tenantId,
        packageId: `pre-restore-${operationId}`,
        schemaVersion: currentSchemaVersion,
        applicationVersion: input.applicationVersion ?? null,
        migrationVersion: input.migrationVersion ?? null,
      });
      preRestoreHandle = captured.handle;
      const preRestorePoint = await this.pointService.createPreRestorePoint({
        tenantId,
        operationId,
        handle: captured.handle,
        expectedManifestSha256: captured.manifestChecksumSha256,
        expectedSchemaVersion: currentSchemaVersion,
      });
      preRestorePointId = preRestorePoint.id;

      runner = this.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction('READ COMMITTED');
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      await this.maintenanceCoordinator.assertCurrentWithinTransaction(runner, fence);

      const currentRoot = await runner.manager.getRepository(Tenant).findOne({ where: { id: tenantId } });
      if (!currentRoot) throw new TenantRecoveryRestoreError('TENANT_NOT_FOUND');
      const entityCountsBefore = Object.fromEntries(await Promise.all(RESTORABLE_REGISTRY_ENTRIES.map(async (entry) => {
        const repository = runner!.manager.getRepository(entry.entityClass);
        return [entry.entityName, await repository.count({ where: { [entry.tenantColumn ?? 'tenantId']: tenantId } as never })];
      })));
      const employeeRows = plan.rowsByEntity.get('Funcionario') ?? [];
      const employeeRepository = runner.manager.getRepository(Funcionario);
      const currentEmployees = new Map<string, Funcionario>();
      if (SUPPORTED_RESTORE_ENTITIES.has('Funcionario')) {
        const employees = await employeeRepository.find({
          select: {
            id: true,
            tenantId: true,
            email: true,
            cargo: true,
            status: true,
            senha: true,
            terminalOnline: true,
            ultimoLoginAt: true,
            ultimoTerminal: true,
          } as never,
          where: { tenantId },
          lock: { mode: 'pessimistic_write' },
        });
        for (const employee of employees) currentEmployees.set(employee.id, employee);
        const packageEmployeeIds = new Set(employeeRows.map((row) => String(row.id)));
        if (currentEmployees.size !== packageEmployeeIds.size
          || [...currentEmployees.keys()].some((id) => !packageEmployeeIds.has(id))) {
          throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
        }
      }
      const rootWithoutAccessFields = Object.fromEntries(Object.entries(plan.root)
        .filter(([property]) => !PRESERVED_TENANT_ACCESS_FIELDS.includes(property as typeof PRESERVED_TENANT_ACCESS_FIELDS[number])));
      await runner.manager.getRepository(Tenant).save(rootWithoutAccessFields as unknown as Tenant);
      const restoredEntities: Record<string, number> = { Tenant: 1 };
      for (const entry of RESTORABLE_REGISTRY_ENTRIES) {
        const rows = plan.rowsByEntity.get(entry.entityName) ?? [];
        const repository = runner.manager.getRepository(entry.entityClass);
        if (rows.length) {
          const entities = rows.map((row) => {
            if (entry.entityName !== 'Funcionario') {
              return materializeRestoreRelations(this.dataSource, entry, row);
            }
            const current = currentEmployees.get(String(row.id));
            if (!current) throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
            return materializeRestoreRelations(this.dataSource, entry, {
              ...row,
              email: current.email,
              cargo: current.cargo,
              status: current.status,
              senha: current.senha,
              terminalOnline: current.terminalOnline,
              ultimoLoginAt: current.ultimoLoginAt,
              ultimoTerminal: current.ultimoTerminal,
            });
          });
          await repository.save(entities as never);
        }
        const restoredCount = rows.length
          ? await repository.count({ where: { [entry.tenantColumn ?? 'tenantId']: tenantId, id: In(rows.map((row) => String(row.id))) } as never })
          : 0;
        if (restoredCount !== rows.length) throw new TenantRecoveryRestoreError('RESTORE_TRANSACTION_FAILED');
        restoredEntities[entry.entityName] = restoredCount;
      }
      await this.maintenanceCoordinator.assertCurrentWithinTransaction(runner, fence);
      await runner.manager.getRepository(AuditLog).save(runner.manager.getRepository(AuditLog).create({
        tenantId,
        action: AuditAction.IMPORT,
        entityName: 'TenantRecoveryRestore',
        entityId: pointId,
        actorId: input.actor.id,
        funcionarioEmail: input.actor.email,
        reason: input.reason.trim(),
        description: `Restore aditivo upsert-only; rows ausentes do snapshot preservados; operation=${operationId}; preRestorePoint=${preRestorePointId}`,
        oldData: { entityCountsBefore },
        newData: {
          operationId,
          preRestorePointId,
          restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS',
          restoredEntities,
          preservedImmutableEntities: plan.preservedImmutableEntities,
          preservedTenantFields: PRESERVED_TENANT_ACCESS_FIELDS,
        },
        severity: 'warning',
        source: 'TENANT_RECOVERY',
      }));
      await this.maintenanceCoordinator.assertCurrentWithinTransaction(runner, fence);
      await runner.commitTransaction();
      runner = undefined;

      try {
        await this.maintenanceCoordinator.release(fence);
        fence = undefined;
      } catch {
        retainMaintenance = true;
        throw new TenantRecoveryRestoreError('RESTORE_OUTCOME_UNKNOWN');
      }
      return Object.freeze({
        tenantId,
        operationId,
        recoveryPointId: pointId,
        preRestorePointId,
        restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS',
        restoredEntities: Object.freeze(restoredEntities),
        preservedImmutableEntities: Object.freeze([...plan.preservedImmutableEntities]),
        preservedTenantFields: Object.freeze([...PRESERVED_TENANT_ACCESS_FIELDS]),
      });
    } catch (error) {
      if (runner?.isTransactionActive) {
        try {
          await runner.rollbackTransaction();
        } catch {
          retainMaintenance = true;
        }
      } else if (runner) {
        // A commit failure after the driver reports an inactive transaction has
        // an ambiguous outcome. Keep the tenant fenced for operator recovery.
        retainMaintenance = true;
      }
      if (error instanceof TenantRecoveryRestoreError) throw error;
      if (retainMaintenance) throw new TenantRecoveryRestoreError('RESTORE_OUTCOME_UNKNOWN');
      throw new TenantRecoveryRestoreError('RESTORE_TRANSACTION_FAILED');
    } finally {
      if (runner && !runner.isReleased) {
        try {
          await runner.release();
        } catch {
          retainMaintenance = true;
        }
      }
      try {
        await preRestoreHandle?.dispose();
      } catch {
        // Preserve the primary result; the committed recovery point is independent.
      }
      if (fence && !retainMaintenance) {
        try {
          await this.maintenanceCoordinator.release(fence);
        } catch {
          // Persisted MAINTENANCE state remains fail-closed for operator recovery.
        }
      }
    }
  }

  private async validatePackage(
    handle: Awaited<ReturnType<TenantRecoveryPointService['openReadyPoint']>>['handle'],
    expectedManifestSha256: string,
    tenantId: string,
    reportUnsupportedRows = false,
  ): Promise<RestorePlan> {
    const result = await this.integrityVerifier.verifyHandle(handle, expectedManifestSha256);
    if (!result.valid) throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
    const manifest = result.manifest;
    if (manifest.sourceTenantId.toLowerCase() !== tenantId || manifest.registryVersion !== TENANT_RECOVERY_REGISTRY_VERSION) {
      throw new TenantRecoveryRestoreError('TENANT_MISMATCH');
    }
    const descriptors = new Map(manifest.entities.map((descriptor) => [descriptor.entityName, descriptor]));
    const rootRows: Array<Record<string, unknown>> = [];
    const rowsByEntity = new Map<string, Array<Record<string, unknown>>>();
    const preservedImmutableEntities: string[] = [];
    const snapshotRowsByEntity = new Map<string, number>();

    for (const descriptor of manifest.entities) {
      const entry = TENANT_RECOVERY_ENTITY_REGISTRY.find((candidate) => candidate.entityName === descriptor.entityName);
      if (!entry || descriptor.tableName !== entry.tableName || descriptor.scopeStrategy !== entry.scopeStrategy
        || descriptor.classification !== entry.classification
        || descriptor.futureCaptureOrder !== entry.futureCaptureOrder
        || JSON.stringify(descriptor.dependencies) !== JSON.stringify(entry.dependencies)
        || JSON.stringify(descriptor.excludedFields) !== JSON.stringify(entry.excludedFields)
        || JSON.stringify(descriptor.dataClassification) !== JSON.stringify(entry.dataClassification)) {
        throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
      }
      if (entry.includePolicy === 'EXCLUDE') throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
      snapshotRowsByEntity.set(entry.entityName, descriptor.count);
      const expectedColumnPolicies = getTenantRecoveryColumnPolicies(entry.entityName).map(({ propertyName, policy, dataClassification }) => ({ propertyName, policy, dataClassification }));
      const normalizePolicies = (policies: readonly { propertyName: string; policy: string; dataClassification: string }[]) => policies
        .map((policy) => `${policy.propertyName}\0${policy.policy}\0${policy.dataClassification}`)
        .sort();
      if (JSON.stringify(normalizePolicies(descriptor.columnPolicies)) !== JSON.stringify(normalizePolicies(expectedColumnPolicies))) {
        throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
      }
      if (IMMUTABLE_ENTITY_NAMES.has(entry.entityName)
        || descriptor.dataClassification.some((classification) => IMMUTABLE_CLASSIFICATIONS.has(classification))) {
        preservedImmutableEntities.push(entry.entityName);
        continue;
      }
      if (descriptor.count === 0) continue;
      if (entry.includePolicy === 'REFERENCE_SNAPSHOT') {
        if (!reportUnsupportedRows) throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
        continue;
      }
      if (!SUPPORTED_RESTORE_ENTITIES.has(entry.entityName)) {
        if (reportUnsupportedRows) continue;
        throw new TenantRecoveryRestoreError('UNSUPPORTED_RESTORE_COVERAGE');
      }
      if (descriptor.count > MAX_RESTORE_ROWS_PER_ENTITY || descriptor.sizeBytes > MAX_RESTORE_ARTIFACT_BYTES) {
        if (reportUnsupportedRows) continue;
        throw new TenantRecoveryRestoreError('UNSUPPORTED_RESTORE_COVERAGE');
      }

      const allowedProperties = new Set(expectedColumnPolicies.filter((column) => column.policy === 'CAPTURE').map((column) => column.propertyName));
      const rows = parseLines(await handle.read(descriptor.path));
      if (rows.length !== descriptor.count || rows.some((row) => Object.keys(row).some((key) => !allowedProperties.has(key)))) {
        throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
      }
      if (entry.entityName === 'Tenant') {
        if (entry.scopeStrategy !== 'ROOT_ID' || rows.length !== 1 || rows[0].id !== tenantId) {
          throw new TenantRecoveryRestoreError('TENANT_MISMATCH');
        }
        rootRows.push(...rows);
      } else if (SUPPORTED_RESTORE_ENTITIES.has(entry.entityName)) {
        if (entry.scopeStrategy !== 'TENANT_COLUMN' || rows.some((row) => row.tenantId !== tenantId)) {
          throw new TenantRecoveryRestoreError('TENANT_MISMATCH');
        }
        rowsByEntity.set(entry.entityName, rows);
      }
    }

    if (descriptors.size !== manifest.entities.length || rootRows.length !== 1 || !descriptors.has('Tenant')
      || [...SUPPORTED_RESTORE_ENTITIES].some((entityName) => !descriptors.has(entityName))) {
      throw new TenantRecoveryRestoreError('PACKAGE_INVALID');
    }

    const allRowsByEntity = new Map(rowsByEntity);
    allRowsByEntity.set('Tenant', rootRows);
    const unresolvedReferences = TENANT_RECOVERY_INCLUDED_REFERENCES.flatMap((reference) => {
      const sourceRows = rowsByEntity.get(reference.originEntity) ?? [];
      const packageTargets = allRowsByEntity.get(reference.targetEntity) ?? [];
      return sourceRows.flatMap((row) => {
        const id = row[reference.field];
        return id !== null && id !== undefined && !packageTargets.some((target) => target.id === id)
          ? [{ reference, row, id: String(id) }]
          : [];
      });
    });
    const existingReferences = new Set<string>();
    const employeeRows = rowsByEntity.get('Funcionario') ?? [];
    if (unresolvedReferences.length || descriptors.has('Funcionario')) {
      // Check dependencies using the same tenant RLS context as restore. This
      // permits valid existing identities while never restoring credentials or
      // accepting a cross-tenant/global ID as an FK dependency.
      const referenceRunner = this.dataSource.createQueryRunner();
      try {
        await referenceRunner.connect();
        await referenceRunner.startTransaction('READ COMMITTED');
        await referenceRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
        const idsByEntity = new Map<string, Set<string>>();
        for (const { reference, id } of unresolvedReferences) {
          const ids = idsByEntity.get(reference.targetEntity) ?? new Set<string>();
          ids.add(id);
          idsByEntity.set(reference.targetEntity, ids);
        }
        for (const [entityName, ids] of idsByEntity) {
          const target = TENANT_RECOVERY_ENTITY_REGISTRY.find((candidate) => candidate.entityName === entityName);
          if (!target || target.scopeStrategy !== 'TENANT_COLUMN' || !target.tenantColumn) continue;
          const rows = await referenceRunner.manager.getRepository(target.entityClass).find({
            select: { id: true } as never,
            where: { [target.tenantColumn]: tenantId, id: In([...ids]) } as never,
          });
          for (const row of rows as Array<{ id: string }>) existingReferences.add(`${entityName}:${row.id}`);
        }
        if (descriptors.has('Funcionario')) {
          const employees = await referenceRunner.manager.getRepository(Funcionario).find({
            select: { id: true } as never,
            where: { tenantId } as never,
          });
          const packageEmployeeIds = new Set(employeeRows.map((row) => String(row.id)));
          const currentEmployeeIds = new Set(employees.map((employee) => employee.id));
          if (packageEmployeeIds.size !== currentEmployeeIds.size
            || [...currentEmployeeIds].some((id) => !packageEmployeeIds.has(id))) {
            throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
          }
        }
        await referenceRunner.commitTransaction();
      } catch {
        if (referenceRunner.isTransactionActive) {
          try { await referenceRunner.rollbackTransaction(); } catch { /* preserve the validation failure */ }
        }
        throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
      } finally {
        if (!referenceRunner.isReleased) {
          try { await referenceRunner.release(); } catch { throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE'); }
        }
      }
    }
    for (const { reference, row, id } of unresolvedReferences) {
      if (existingReferences.has(`${reference.targetEntity}:${id}`)) continue;
      if (reference.policy === 'NULLABLE_NO_RESTORE') {
        row[reference.field] = null;
        continue;
      }
      throw new TenantRecoveryRestoreError('UNSUPPORTED_REFERENCE');
    }
    return { root: rootRows[0], rowsByEntity, preservedImmutableEntities: [...new Set(preservedImmutableEntities)].sort(), snapshotRowsByEntity };
  }

  private async readTenantEntityCounts(tenantId: string): Promise<{
    tenantExists: boolean;
    entityRows: Readonly<Record<string, number>>;
  }> {
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction('READ COMMITTED');
      await runner.query('SET TRANSACTION READ ONLY');
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const tenantExists = await runner.manager.getRepository(Tenant).exist({ where: { id: tenantId } });
      const entityRows = Object.fromEntries(await Promise.all(RESTORABLE_REGISTRY_ENTRIES.map(async (entry) => {
        const count = await runner.manager.getRepository(entry.entityClass).count({
          where: { [entry.tenantColumn ?? 'tenantId']: tenantId } as never,
        });
        return [entry.entityName, count];
      })));
      await runner.commitTransaction();
      return Object.freeze({ tenantExists, entityRows: Object.freeze(entityRows) });
    } catch {
      if (runner.isTransactionActive) {
        try { await runner.rollbackTransaction(); } catch { /* Read-only transaction failure remains fail-closed. */ }
      }
      throw new TenantRecoveryRestoreError('RESTORE_TRANSACTION_FAILED');
    } finally {
      if (!runner.isReleased) await runner.release();
    }
  }
}
