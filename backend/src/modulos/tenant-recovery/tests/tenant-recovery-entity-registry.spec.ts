import * as fs from 'fs';
import * as path from 'path';
import { DataSource, DataSourceOptions, EntityMetadata, getMetadataArgsStorage } from 'typeorm';
import { TenantRecoveryPackage } from '../entities/tenant-recovery-package.entity';
import {
  getTenantRecoveryColumnPolicies,
  TENANT_RECOVERY_ENTITY_CLASSES,
  TENANT_RECOVERY_ENTITY_REGISTRY,
  TENANT_RECOVERY_INCLUDED_REFERENCES,
  TenantRecoveryColumnPolicy,
  TenantRecoveryRegistryEntry,
  auditTenantRecoveryRegistryAgainstMetadata,
  auditTenantRecoverySensitivePolicies,
  resolveTenantRecoveryColumnMappings,
} from '../tenant-recovery-entity.registry';

const sourceRoot = path.resolve(__dirname, '../../..');
const entityFiles = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true })
  .flatMap((item) => item.isDirectory() ? entityFiles(path.join(directory, item.name)) : item.name.endsWith('.entity.ts') ? [path.join(directory, item.name)] : [])
  .sort();

for (const file of entityFiles(sourceRoot)) require(file);

type EntityConstructor = abstract new (...args: never[]) => unknown;

class MetadataOnlyDataSource extends DataSource {
  async buildMetadataOnly(): Promise<void> {
    await this.buildMetadatas();
  }
}

const metadataDataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: 'metadata-only.invalid',
  port: 5432,
  username: 'metadata',
  password: 'metadata',
  database: 'metadata',
  entities: TENANT_RECOVERY_ENTITY_CLASSES,
};

let metadataDataSource: MetadataOnlyDataSource;

const metadataFor = (entry: TenantRecoveryRegistryEntry): EntityMetadata => metadataDataSource.getMetadata(entry.entityClass);

const propertyNames = (target: EntityConstructor): Set<string> => {
  const result = new Set<string>();
  let current: any = target;
  const storage = getMetadataArgsStorage();
  while (current && current !== Function.prototype) {
    storage.columns.filter((column) => column.target === current).forEach((column) => result.add(column.propertyName));
    storage.relations.filter((relation) => relation.target === current).forEach((relation) => result.add(relation.propertyName));
    current = Object.getPrototypeOf(current);
  }
  return result;
};
describe('TenantRecoveryEntityRegistry', () => {
  const storage = getMetadataArgsStorage();
  const concreteTables = storage.tables.filter((table) => table.type === 'regular');

  beforeAll(async () => {
    metadataDataSource = new MetadataOnlyDataSource(metadataDataSourceOptions);
    await metadataDataSource.buildMetadataOnly();
  });

  it('classifies every concrete TypeORM entity exactly once', () => {
    const registered = TENANT_RECOVERY_ENTITY_REGISTRY.map((item) => item.entityClass);
    expect(new Set(registered).size).toBe(registered.length);
    expect(new Set(registered)).toEqual(new Set(concreteTables.map((table) => table.target)));
  });

  it('keeps table names, dependencies, scopes and excluded fields valid', () => {
    const byName = new Map(TENANT_RECOVERY_ENTITY_REGISTRY.map((item) => [item.entityName, item]));
    for (const item of TENANT_RECOVERY_ENTITY_REGISTRY) {
      const table = concreteTables.find((candidate) => candidate.target === item.entityClass);
      expect(table?.name).toBe(item.tableName);
      expect(item.justification).not.toEqual('');
      expect(['INCLUDE', 'REFERENCE_SNAPSHOT', 'EXCLUDE']).toContain(item.includePolicy);
      item.dependencies.forEach((dependency) => expect(byName.has(dependency)).toBe(true));
      item.excludedFields.forEach((field) => expect(propertyNames(item.entityClass).has(field)).toBe(true));
      if (item.classification === 'TENANT_DIRECT') expect(propertyNames(item.entityClass).has(item.tenantColumn!)).toBe(true);
      if (item.classification === 'TENANT_INDIRECT') expect(propertyNames(item.entityClass).has(item.relationPath!.split('.')[0])).toBe(true);
    }
  });

  it('all included recovery entities have an unambiguous persisted-column policy mapping', () => {
    const included = TENANT_RECOVERY_ENTITY_REGISTRY.filter((entry) => entry.includePolicy !== 'EXCLUDE');
    const audit = auditTenantRecoveryRegistryAgainstMetadata(included, metadataFor, getTenantRecoveryColumnPolicies, TENANT_RECOVERY_INCLUDED_REFERENCES);
    expect(metadataDataSource.isInitialized).toBe(false);
    expect(audit.auditedEntities).toHaveLength(27);
    expect(audit.issues).toEqual([]);
    for (const item of included) {
      const policies = getTenantRecoveryColumnPolicies(item.entityName);
      for (const policy of policies) {
        expect(['CAPTURE', 'REDACT', 'EXCLUDE', 'SNAPSHOT']).toContain(policy.policy);
        expect(policy.dataClassification).not.toEqual('');
        expect(policy.normalizedType).not.toEqual('');
        if (['REDACT', 'EXCLUDE', 'SNAPSHOT'].includes(policy.policy)) expect(policy.justification).toBeTruthy();
      }
    }
  });

  it('reports all registry and metadata mismatches deterministically', () => {
    const capture = { policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'uuid' as const };
    const policies: TenantRecoveryColumnPolicy[] = [
      { propertyName: 'id', ...capture },
      { propertyName: 'ambiguous', ...capture },
      { propertyName: 'ambiguousId', ...capture },
      { propertyName: 'alias-a', ...capture },
      { propertyName: 'alias_a', ...capture },
      { propertyName: 'missingPolicyColumn', ...capture },
      { propertyName: 'shared', ...capture },
    ];
    const result = resolveTenantRecoveryColumnMappings('FixtureEntity', 'fixture_entities', [
      { propertyName: 'id', propertyPath: 'id', databaseName: 'id' },
      { propertyName: 'unclassifiedColumn', propertyPath: 'unclassifiedColumn', databaseName: 'unclassified_column' },
      { propertyName: 'ambiguous', propertyPath: 'ambiguous', databaseName: 'ambiguousId', relationMetadata: { propertyName: 'ambiguous' } },
      { propertyName: 'alias-a', propertyPath: 'alias-a', databaseName: 'alias_a' },
      { propertyName: 'alias_a', propertyPath: 'alias_a', databaseName: 'alias_a_2' },
      { propertyName: 'shared', propertyPath: 'shared', databaseName: 'shared' },
      { propertyName: 'sharedRelation', propertyPath: 'sharedRelation', databaseName: 'shared', relationMetadata: { propertyName: 'sharedRelation' } },
    ], policies);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'AMBIGUOUS_COLUMN_POLICY',
      'DUPLICATE_CANONICAL_KEY',
      'DUPLICATE_RAW_ALIAS',
      'MULTIPLE_COLUMNS_ONE_POLICY',
      'PERSISTED_COLUMN_UNCLASSIFIED',
      'POLICY_WITHOUT_PERSISTED_COLUMN',
      'POLICY_WITHOUT_PERSISTED_COLUMN',
      'POLICY_WITHOUT_PERSISTED_COLUMN',
    ]);
    expect(result.issues.map((issue) => issue.message).join('\n')).not.toMatch(/tenant-|postgres:\/\/|password/i);
  });

  it('audits every sensitive recovery policy with the runtime predicate', () => {
    const included = TENANT_RECOVERY_ENTITY_REGISTRY.filter((entry) => entry.includePolicy !== 'EXCLUDE');
    const violations = included.flatMap((entry) => auditTenantRecoverySensitivePolicies(entry.entityName, entry.tableName, getTenantRecoveryColumnPolicies(entry.entityName)));
    expect(included).toHaveLength(27);
    expect(violations).toEqual([]);
    const paymentPolicies = new Map(getTenantRecoveryColumnPolicies('PaymentTransaction').map((policy) => [policy.propertyName, policy]));
    expect(paymentPolicies.get('checkoutCreationStartedAt')).toMatchObject({ policy: 'EXCLUDE', justification: expect.stringContaining('transitória') });
    expect(paymentPolicies.get('checkoutCreationState')).toMatchObject({ policy: 'EXCLUDE', justification: expect.stringContaining('não deve ser restaurada') });
    expect(paymentPolicies.get('externalPaymentId')).toMatchObject({ policy: 'CAPTURE' });
    expect(paymentPolicies.get('externalTransactionId')).toMatchObject({ policy: 'CAPTURE' });
  });

  it('reports all sensitive policy violations deterministically', () => {
    const base = { dataClassification: 'SENSITIVE', nullBehavior: 'OMIT_IF_NULL' as const, normalizedType: 'string' as const };
    const issues = auditTenantRecoverySensitivePolicies('FixtureEntity', 'fixture_entities', [
      { propertyName: 'checkoutCreationState', policy: 'CAPTURE', ...base },
      { propertyName: 'checkoutCreationStartedAt', policy: 'CAPTURE', justification: '   ', ...base },
      { propertyName: 'metadata', policy: 'REDACT', ...base },
      { propertyName: 'checkoutCreationToken', policy: 'EXCLUDE', ...base },
    ]);
    expect(issues.map((issue) => issue.code)).toEqual([
      'EXCLUDE_WITHOUT_JUSTIFICATION',
      'REDACT_WITHOUT_JUSTIFICATION',
      'SENSITIVE_CAPTURE_WITHOUT_JUSTIFICATION',
      'SENSITIVE_POLICY_WITH_EMPTY_JUSTIFICATION',
    ]);
    expect(issues.every((issue) => !issue.message.includes('fixture'))).toBe(true);
  });

  it('declares the financial internal reference and excludes non-restorable sessions', () => {
    expect(TENANT_RECOVERY_INCLUDED_REFERENCES).toContainEqual(expect.objectContaining({ originEntity: 'Subscription', field: 'tenantId', targetEntity: 'Tenant', policy: 'PRESERVAR_REFERÊNCIA' }));
    expect(TENANT_RECOVERY_INCLUDED_REFERENCES).toContainEqual(expect.objectContaining({ originEntity: 'PaymentTransaction', targetEntity: 'Subscription', policy: 'PRESERVAR_REFERÊNCIA' }));
    expect(TENANT_RECOVERY_ENTITY_REGISTRY.find((item) => item.entityName === 'RefreshToken')?.includePolicy).toBe('EXCLUDE');
    expect(TENANT_RECOVERY_ENTITY_REGISTRY.find((item) => item.entityName === 'PasswordReset')?.includePolicy).toBe('EXCLUDE');
  });

  it('keeps recovery evidence independent from tenant deletion', () => {
    const relation = storage.relations.find((candidate) => candidate.target === TenantRecoveryPackage && candidate.propertyName === 'tenantRelation');
    expect(relation?.options.onDelete).toBe('SET NULL');
    expect(propertyNames(TenantRecoveryPackage).has('sourceTenantId')).toBe(true);
    expect(propertyNames(TenantRecoveryPackage).has('createdById')).toBe(true);
  });

  it('does not encode plan names or alter the existing export contract', () => {
    expect(JSON.stringify(TENANT_RECOVERY_ENTITY_REGISTRY)).not.toMatch(/PRO|ENTERPRISE/);
    const controller = fs.readFileSync(path.resolve(sourceRoot, 'modulos/tenant-settings/tenant-settings.controller.ts'), 'utf8');
    expect(controller).toContain("@Get('export')");
    expect(controller).toContain('Feature.BACKUP_EXPORT');
  });
});
